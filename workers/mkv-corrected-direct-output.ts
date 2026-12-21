import { CORRECTED_DIRECT_MKV_WRITE_BYTES } from "../lib/mkv-corrected-direct-qualification";
import { asynchronousFileStreamDestination } from "./random-access-destination";
import type { DestinationWrite, RandomAccessDestination } from "./random-access-destination";
import type { MkvOutputTransfer } from "../lib/conversion-protocol";
import type { SlotCommand, SlotReply } from "./mkv-transfer.worker";

// Private pipelined MKV only. The control transfers ownership each time.
// In snapshot mode only the file worker owns an output slot. An early
// response releases AVIO, but the next write still waits for completion.
export async function openTransferredMkvOutput(
  handle: FileSystemFileHandle, transfer: MkvOutputTransfer,
  factory: () => Worker = () => new Worker(new URL("./mkv-transfer.worker.ts", import.meta.url),
    { type: "module", name: "within-mkv-file" }),
  snapshot = false,
): Promise<RandomAccessDestination> {
  if (!transfer.pipeline || transfer.strategy !== "copy" || transfer.slotWorker)
    throw new Error("MKV file-worker transfer requires a fresh owned-slot pipeline.");
  const capacity = CORRECTED_DIRECT_MKV_WRITE_BYTES;
  const stats = transfer.slotWorker = { sent: 0, returned: 0, stopped: false as boolean, slotBytes: capacity };
  let slot: ArrayBuffer | undefined = snapshot ? undefined : new ArrayBuffer(capacity);
  const capture = snapshot ? (transfer.snapshot = { heapBindings: 0, acknowledged: 0, slotAllocations: 0 }) : undefined;
  let boundHeap: SharedArrayBuffer | undefined;
  let barrier: { bytes: number; done: Promise<void>; release: () => void } | undefined;
  const releaseView = () => {
    barrier?.release();
    barrier = undefined;
  };
  let sequence = 0, position = 0;
  const worker = factory();
  let pending: { resolve: () => void; reject: (error: Error) => void;
    kind: SlotCommand["kind"]; timer: ReturnType<typeof setTimeout> } | undefined;
  const stop = (error?: Error) => {
    if (stats.stopped) return;
    stats.stopped = true;
    const active = pending;
    pending = undefined;
    slot = undefined;
    boundHeap = undefined;
    worker.onmessage = null;
    worker.onerror = null;
    worker.onmessageerror = null;
    worker.terminate();
    releaseView();
    if (active) {
      clearTimeout(active.timer);
      active.reject(error ?? new Error("MKV file worker ended before acknowledgement."));
    }
  };
  worker.onerror = event => { event.preventDefault(); stop(new Error("MKV file worker failed.")); };
  worker.onmessageerror = () => stop(new Error("Unreadable MKV file acknowledgement."));
  worker.onmessage = ({ data }: MessageEvent<SlotReply>) => {
    const active = pending;
    if (!active || data?.id !== sequence) return stop(new Error("Invalid MKV file acknowledgement."));
    if (data.failure) return stop(new Error(data.failure));
    if (data.allocated !== undefined) {
      if (!capture || active.kind !== "open" || data.allocated !== true)
        return stop(new Error("Unexpected MKV slot allocation."));
      capture.slotAllocations++;
    } else if (capture && active.kind === "open") return stop(new Error("Missing MKV worker slot."));
    if (data.copied !== undefined) {
      if (!capture || active.kind !== "snapshot" || !barrier ||
          data.copied !== barrier.bytes || data.buffer !== undefined)
        return stop(new Error("Invalid MKV snapshot acknowledgement."));
      transfer.copiedBytes += data.copied;
      capture.acknowledged++;
      releaseView();
      return; // Do not settle the pending disk write or clear its deadline.
    }
    if (active.kind === "snapshot") {
      if (!capture || barrier || data.buffer !== undefined)
        return stop(new Error("MKV write completed without a matching snapshot."));
      stats.returned++;
    }
    if (active.kind === "write") {
      if (!(data.buffer instanceof ArrayBuffer) || data.buffer.byteLength !== capacity || slot)
        return stop(new Error("The MKV file worker did not return its slot."));
      slot = data.buffer;
      stats.returned++;
    } else if (data.buffer !== undefined) return stop(new Error("Unexpected MKV slot."));
    clearTimeout(active.timer);
    pending = undefined;
    if (active.kind === "close" || active.kind === "abort") stop();
    active.resolve();
  };
  const send = (command: SlotCommand) => new Promise<void>((resolve, reject) => {
    if (stats.stopped || pending) throw new Error("MKV file worker is not ready.");
    const timer = setTimeout(() => stop(new Error("MKV file operation timed out.")), 120_000);
    pending = { resolve, reject, timer, kind: command.kind };
    try {
      if (command.kind === "write") {
        const buffer = command.data.buffer;
        worker.postMessage(command, [buffer]);
        if (buffer.byteLength !== 0) throw new Error("MKV file slot was not transferred.");
        stats.sent++;
      } else {
        worker.postMessage(command);
        if (command.kind === "snapshot") stats.sent++;
      }
    } catch (error) { stop(error instanceof Error ? error : new Error("MKV file command failed.")); }
  });
  await send({ kind: "open", id: ++sequence, handle, ...(capture ? { snapshot: true } : {}) });
  const ready = () => {
    if (stats.stopped || pending || barrier || (!capture && !slot))
      throw new Error("MKV file worker requires one operation at a time.");
  };
  return {
    requiresOwnedWriteBuffer: false, maximumWriteBytes: capacity, additionalWorkerCount: 1,
    waitForMkvSnapshot: capture ? () => barrier?.done ?? Promise.resolve() : undefined,
    async write(op) {
      const source = op instanceof Uint8Array ? op : op.data;
      const offset = op instanceof Uint8Array ? position : op.position ?? position;
      if (!source.byteLength || source.byteLength > capacity || !Number.isSafeInteger(offset) ||
          offset < 0 || !Number.isSafeInteger(offset + source.byteLength)) throw new RangeError("Invalid MKV file extent.");
      ready();
      if (capture) {
        const heap = source.buffer as ArrayBufferLike;
        if (!(heap instanceof SharedArrayBuffer) || heap.byteLength > 64 * 1048576)
          throw new Error("The MKV snapshot requires a bounded shared native heap.");
        const binding = heap !== boundHeap;
        if (binding && boundHeap && heap.byteLength <= boundHeap.byteLength)
          throw new Error("Unexpected MKV heap replacement.");
        const { promise, resolve } = Promise.withResolvers<void>();
        barrier = { bytes: source.byteLength, done: promise, release: resolve };
        if (binding) { boundHeap = heap; capture.heapBindings++; }
        const next = offset + source.byteLength;
        await send({ kind: "snapshot", id: ++sequence, offset, start: source.byteOffset,
          length: source.byteLength, ...(binding ? { heap } : {}) });
        position = next;
        return;
      }
      const data = new Uint8Array(slot!, 0, source.byteLength);
      data.set(source);
      slot = undefined;
      transfer.copiedBytes += data.byteLength;
      const next = offset + data.byteLength;
      await send({ kind: "write", id: ++sequence, data, offset });
      position = next;
    },
    async truncate(size) {
      ready();
      if (!Number.isSafeInteger(size) || size < 0) throw new RangeError("Invalid MKV truncate.");
      await send({ kind: "truncate", id: ++sequence, size });
      position = Math.min(position, size);
    },
    async close() {
      ready();
      await send({ kind: "close", id: ++sequence });
    },
    async abort() {
      if (stats.stopped) return;
      ready(); // The AVIO pipeline drains the pending write on every exit.
      await send({ kind: "abort", id: ++sequence });
    },
  };
}

export async function openCorrectedDirectMkvOutput(handle: FileSystemFileHandle, transfer?: MkvOutputTransfer): Promise<RandomAccessDestination> {
  const writable = await handle.createWritable({ keepExistingData: false });
  try {
    await writable.truncate(0);
    return reuseCorrectedDirectMkvOutput(asynchronousFileStreamDestination(writable, undefined, CORRECTED_DIRECT_MKV_WRITE_BYTES), transfer);
  } catch (error) {
    // No outer destination exists yet. Abort here if initialization fails.
    await writable.abort(error).catch(() => {});
    throw error;
  }
}

// Default: copy shared Wasm into an owned slot. The experimental unshared
// core may instead lend the exact view while its JSPI callback is suspended
// awaiting the sink. This removes an app copy, not an internal browser copy.
export function reuseCorrectedDirectMkvOutput(target: RandomAccessDestination, transfer?: MkvOutputTransfer): RandomAccessDestination {
  if (!target.requiresOwnedWriteBuffer || target.writeSync || target.maximumWriteBytes !== CORRECTED_DIRECT_MKV_WRITE_BYTES)
    throw new Error("Corrected direct MKV requires the asynchronous 1 MiB file writer.");
  let owned: Uint8Array<ArrayBuffer> | undefined;
  let pending = false, closed = false;
  const borrow = transfer?.strategy === "borrow";
  return {
    requiresOwnedWriteBuffer: false,
    maximumWriteBytes: CORRECTED_DIRECT_MKV_WRITE_BYTES,
    async write(operation: DestinationWrite) {
      if (closed || pending) throw new Error("Corrected direct MKV output requires one write at a time.");
      const source = operation instanceof Uint8Array ? operation : operation.data;
      const position = operation instanceof Uint8Array ? undefined : operation.position;
      if (source.byteLength < 1 || source.byteLength > CORRECTED_DIRECT_MKV_WRITE_BYTES ||
          (position !== undefined && (!Number.isSafeInteger(position) || position < 0 || !Number.isSafeInteger(position + source.byteLength))))
        throw new RangeError("Corrected direct MKV write exceeds its bounded size or address.");
      pending = true;
      try {
        let data = source;
        if (borrow) {
          if (!(source.buffer instanceof ArrayBuffer)) throw new TypeError("Borrowed MKV output requires an unshared native buffer.");
          transfer.borrowedBytes += source.byteLength;
        } else {
          owned ??= new Uint8Array(CORRECTED_DIRECT_MKV_WRITE_BYTES);
          owned.set(source);
          data = owned.subarray(0, source.byteLength);
          if (transfer) transfer.copiedBytes += source.byteLength;
        }
        await target.write({ type: "write", position, data });
      } finally { pending = false; }
    },
    async truncate(size) {
      if (closed || pending || !Number.isSafeInteger(size) || size < 0) throw new Error("Invalid corrected direct MKV truncate.");
      pending = true;
      try { await target.truncate(size); }
      finally { pending = false; }
    },
    async close() {
      if (closed || pending) throw new Error("Corrected direct MKV output is not ready to close.");
      pending = true;
      try { await target.close(); closed = true; owned = undefined; }
      finally { pending = false; }
    },
    async abort(error) {
      if (closed) return;
      closed = true;
      // Native writes are awaited; normal cancellation reaches here only
      // after a write settles. Release references even if the sink rejects.
      try { await target.abort(error); }
      finally { owned = undefined; }
    },
  };
}
