import { CORRECTED_DIRECT_MKV_WRITE_BYTES } from "../lib/mkv-corrected-direct-qualification";
import { asynchronousFileStreamDestination } from "./random-access-destination";
import type { DestinationWrite, RandomAccessDestination } from "./random-access-destination";
import type { MkvOutputTransfer } from "../lib/conversion-protocol";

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
