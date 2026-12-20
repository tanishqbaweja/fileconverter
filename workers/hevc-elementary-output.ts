import type { ConversionMetrics } from "../lib/conversion-protocol";
import type { RandomAccessDestination } from "./random-access-destination";

// Native output_write suspends on -4096 and retries the *same* AVIO call
// after rotate(). The retry never retains a Wasm view. Only raw Annex B
// is append-only; a seekable container must not use this adapter.
const ROTATE_REQUIRED = -4096;
const capacity = 256 * 1024;
export function hevcElementaryOutput(
  writer: RandomAccessDestination,
  metrics: ConversionMetrics,
  checkActive: () => void,
) {
  const counts = metrics.hevcExtraction;
  if (!counts || writer.writeSync || !writer.requiresOwnedWriteBuffer ||
      (writer.maximumWriteBytes ?? capacity) !== capacity)
    throw new Error("HEVC extraction needs the asynchronous selected-file writer.");
  const slot = new Uint8Array(capacity);
  counts.coalescingBytes = slot.byteLength;
  let size = 0, buffered = 0, rotating = false;
  let phase: "open" | "truncate" | "flush" | "closed" | "error" = "open";
  const requirePhase = (expected: typeof phase) => {
    checkActive();
    if (phase !== expected || rotating) throw new Error("Out-of-order HEVC writer operation.");
  };
  const drain = async () => {
    if (!buffered) return;
    rotating = true;
    metrics.pendingOperations = metrics.peakPendingOperations = 1;
    metrics.maxWriteChunkBytes = Math.max(metrics.maxWriteChunkBytes, buffered);
    try {
      await writer.write({ type: "write", position: size - buffered, data: slot.subarray(0, buffered) });
      counts.destinationWrites++;
      counts.acknowledgedBytes += buffered;
      checkActive();
    } catch (error) {
      phase = "error";
      throw error;
    } finally {
      buffered = metrics.queuedBytes = metrics.pendingOperations = 0;
      rotating = false;
    }
  };
  return {
    writeSync(offset: number, bytes: Uint8Array) {
      requirePhase("open");
      if (offset !== size || !bytes.length || bytes.length > capacity || !Number.isSafeInteger(size + bytes.length))
        throw new RangeError("Invalid raw HEVC write extent.");
      if (buffered + bytes.length > capacity) return ROTATE_REQUIRED;
      slot.set(bytes, buffered);
      counts.nativeWrites++;
      size += bytes.length;
      buffered += bytes.length;
      metrics.queuedBytes = buffered;
      metrics.peakQueuedBytes = Math.max(metrics.peakQueuedBytes, buffered);
      metrics.outputBytes = size;
      return bytes.length;
    },
    async rotate() {
      requirePhase("open");
      await drain();
    },
    // The raw muxer terminates with truncate(exact EOF), flush. Reject
    // any other sequence. The actual asynchronous operations are joined
    // by finish() before the conversion worker can commit the destination.
    truncateSync(end: number) {
      requirePhase("open");
      if (!size || size !== end) throw new Error("Unexpected raw HEVC truncation.");
      phase = "truncate";
    },
    flushSync() {
      requirePhase("truncate");
      phase = "flush";
    },
    async finish() {
      requirePhase("flush");
      phase = "closed";
      await drain();
      checkActive();
      await writer.truncate(size);
      checkActive();
      await writer.flush?.();
      checkActive();
    },
  };
}
