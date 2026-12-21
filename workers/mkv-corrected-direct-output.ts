import { CORRECTED_DIRECT_MKV_WRITE_BYTES } from "../lib/mkv-corrected-direct-qualification";
import { AVC_SLOT_BYTES } from "../lib/mkv-iso-clock-qualification";
import { asynchronousFileStreamDestination } from "./random-access-destination";
import type { DestinationWrite, RandomAccessDestination } from "./random-access-destination";
import type { MkvOutputTransfer } from "../lib/conversion-protocol";
import type { SlotCommand, SlotReply } from "./mkv-transfer.worker";

// Private pipelined MKV only. One transfer, no second app-owned buffer
// or posted command until the file worker returns the exact slot.
export async function openTransferredMkvOutput(
  handle: FileSystemFileHandle, transfer: MkvOutputTransfer,
  factory: () => Worker = () => new Worker(new URL("./mkv-transfer.worker.ts", import.meta.url),
    { type: "module", name: "within-mkv-file" }),
): Promise<RandomAccessDestination> {
  if (!transfer.pipeline || transfer.strategy !== "copy" || transfer.slotWorker)
    throw new Error("MKV file-worker transfer requires a fresh owned-slot pipeline.");
  const capacity = CORRECTED_DIRECT_MKV_WRITE_BYTES;
  const stats = transfer.slotWorker = { sent: 0, returned: 0, stopped: false as boolean, slotBytes: capacity };
  let slot: ArrayBuffer | undefined = new ArrayBuffer(capacity);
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
    worker.onmessage = null;
    worker.onerror = null;
    worker.onmessageerror = null;
    worker.terminate();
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
      } else worker.postMessage(command);
    } catch (error) { stop(error instanceof Error ? error : new Error("MKV file command failed.")); }
  });
  await send({ kind: "open", id: ++sequence, handle });
  const ready = () => {
    if (stats.stopped || pending || !slot) throw new Error("MKV file worker requires one operation at a time.");
    return slot;
  };
  return {
    requiresOwnedWriteBuffer: false, maximumWriteBytes: capacity, additionalWorkerCount: 1,
    mkvSlot: () => new Uint8Array(ready()),
    async write(op) {
      const source = op instanceof Uint8Array ? op : op.data;
      const offset = op instanceof Uint8Array ? position : op.position ?? position;
      if (!source.byteLength || source.byteLength > capacity || !Number.isSafeInteger(offset) ||
          offset < 0 || !Number.isSafeInteger(offset + source.byteLength)) throw new RangeError("Invalid MKV file extent.");
      const data = new Uint8Array(ready(), 0, source.byteLength);
      // In the packed pipeline the source is already the occupied prefix
      // of this slot. Ordinary calls must still snapshot before suspension.
      if (data.buffer !== source.buffer || source.byteOffset !== 0) data.set(source);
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
    const capacity = transfer?.avcSlot ? AVC_SLOT_BYTES : CORRECTED_DIRECT_MKV_WRITE_BYTES;
    return reuseCorrectedDirectMkvOutput(asynchronousFileStreamDestination(writable, undefined, capacity), transfer);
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
  const packed = transfer?.localPackedSlot;
  const banks = transfer?.banks;
  if (banks && (!packed || banks.bytesDuringWrite !== 0 || banks.waits !== 0))
    throw new Error("Banked packing requires a fresh local MP4 slot.");
  const slot = transfer?.avcSlot ?? packed;
  const capacity = transfer?.avcSlot ? AVC_SLOT_BYTES : CORRECTED_DIRECT_MKV_WRITE_BYTES;
  if (packed && (transfer?.avcSlot || target.additionalWorkerCount || target.mkvSlot))
    throw new Error("Packed MP4 requires one local slot and no extra worker.");
  if (slot && (slot.capacityBytes !== capacity || slot.released || slot.allocations !== 0 ||
      transfer?.strategy !== "copy" || !transfer.pipeline || transfer.slotWorker))
    throw new Error("MP4 requires a fresh copy slot and one local writer.");
  if (!target.requiresOwnedWriteBuffer || target.writeSync || target.maximumWriteBytes !== capacity)
    throw new Error("Corrected direct MKV requires the asynchronous " + (transfer?.avcSlot ? "256 KiB" : "1 MiB") + " file writer.");
  let owned: Uint8Array<ArrayBuffer> | undefined;
  let lockedBank: number | undefined;
  let pending = false, closed = false;
  const borrow = transfer?.strategy === "borrow";
  const buffer = () => {
    if (!owned) {
      owned = new Uint8Array(capacity);
      if (slot) slot.allocations++;
    }
    return owned;
  };
  return {
    requiresOwnedWriteBuffer: false,
    maximumWriteBytes: capacity,
    ...(packed && { mkvSlot(bank?: 0 | 1) {
      if (closed || (pending && (!banks || lockedBank === undefined || lockedBank === bank)))
        throw new Error("The local MP4 slot is not available.");
      if (banks) {
        if (bank !== 0 && bank !== 1) throw new RangeError("Select a valid MP4 bank.");
        return buffer().subarray(bank * (capacity / 2), (bank + 1) * (capacity / 2));
      }
      if (bank !== undefined) throw new RangeError("Not a banked MP4 writer.");
      return buffer();
    } }),
    async write(operation: DestinationWrite) {
      if (closed || pending) throw new Error("Corrected direct MKV output requires one write at a time.");
      const source = operation instanceof Uint8Array ? operation : operation.data;
      const position = operation instanceof Uint8Array ? undefined : operation.position;
      if (source.byteLength < 1 || source.byteLength > capacity ||
          (position !== undefined && (!Number.isSafeInteger(position) || position < 0 || !Number.isSafeInteger(position + source.byteLength))))
        throw new RangeError("Corrected direct MKV write exceeds its bounded size or address.");
      pending = true;
      try {
        let data = source;
        if (borrow) {
          if (!(source.buffer instanceof ArrayBuffer)) throw new TypeError("Borrowed MKV output requires an unshared native buffer.");
          transfer.borrowedBytes += source.byteLength;
        } else {
          const storage = buffer();
          // Packing already copied the AVIO bytes into this exact prefix.
          // Never borrow an arbitrary view across an asynchronous write.
          if (banks) {
            const half = capacity / 2;
            if (source.buffer !== storage.buffer || source.byteLength > half ||
                (source.byteOffset !== 0 && source.byteOffset !== half))
              throw new Error("Packed MP4 writes must use a single bank prefix.");
            lockedBank = source.byteOffset / half;
          } else if (packed) {
            if (source.buffer !== storage.buffer || source.byteOffset !== 0)
              throw new Error("Packed MP4 writes must use the local slot prefix.");
          } else storage.set(source);
          data = banks ? source : storage.subarray(0, source.byteLength);
          if (transfer) transfer.copiedBytes += source.byteLength;
        }
        await target.write({ type: "write", position, data });
      } finally { lockedBank = undefined; pending = false; }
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
      try { await target.close(); closed = true; owned = undefined; if (slot) slot.released = true; }
      finally { pending = false; }
    },
    async abort(error) {
      if (closed) return;
      closed = true;
      // Native writes are awaited; normal cancellation reaches here only
      // after a write settles. Release references even if the sink rejects.
      try { await target.abort(error); }
      finally { owned = undefined; if (slot) slot.released = true; }
    },
  };
}
