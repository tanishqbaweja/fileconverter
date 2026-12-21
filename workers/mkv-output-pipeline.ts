import type { ConversionMetrics } from "../lib/conversion-protocol";
import { CORRECTED_DIRECT_MKV_WRITE_BYTES } from "../lib/mkv-corrected-direct-qualification";
import type { RandomAccessDestination } from "./random-access-destination";

// The AVIO source is borrowed only until the writer confirms a snapshot:
// synchronously here, or explicitly from the file worker. There is no second
// slot and no queue of promises. Never report native offsets as saved bytes.
export function createMkvOutputPipeline(
  writer: RandomAccessDestination,
  metrics: ConversionMetrics,
  checkActive: () => void,
) {
  const transfer = metrics.mkvOutputTransfer;
  const stats = transfer?.pipeline;
  if (!stats || transfer.strategy !== "copy" || writer.writeSync || writer.requiresOwnedWriteBuffer ||
      writer.maximumWriteBytes !== CORRECTED_DIRECT_MKV_WRITE_BYTES)
    throw new Error("The MKV pipeline requires a single owned 1 MiB slot.");
  let pending: Promise<void> | undefined;
  let failure: { reason: unknown } | undefined;
  let handingOff = false;
  const checkError = () => { if (failure) throw failure.reason; };
  const drain = async () => {
    if (pending) await pending;
    checkError();
  };
  const settled = () => {
    metrics.queuedBytes = 0;
    metrics.pendingOperations = 0;
    pending = undefined;
  };
  return {
    drain,
    beforeRead() {
      checkError();
      if (pending) stats.readsDuringWrite++;
    },
    async write(position: number, source: Uint8Array<ArrayBuffer>): Promise<number> {
      const bytes = source.byteLength;
      if (handingOff) throw new Error("Overlapping native MKV callbacks are not allowed.");
      if (bytes === 0 || bytes > CORRECTED_DIRECT_MKV_WRITE_BYTES || !Number.isSafeInteger(position) ||
          position < 0 || !Number.isSafeInteger(position + bytes)) throw new RangeError("Invalid MKV output extent.");
      handingOff = true;
      try {
        if (pending) { stats.blockedHandoffs++; await pending; }
        checkError();
        checkActive();
        const previous = transfer.copiedBytes;
        const write = writer.write({ type: "write", position, data: source });
        stats.submitted++;
        metrics.pendingOperations = metrics.peakPendingOperations = 1;
        metrics.queuedBytes = bytes;
        metrics.peakQueuedBytes = Math.max(metrics.peakQueuedBytes, bytes);
        metrics.maxWriteChunkBytes = Math.max(metrics.maxWriteChunkBytes, bytes);
        // Observe rejection immediately, including while FFmpeg is still
        // demuxing. The next I/O barrier or native exit surfaces the error.
        pending = write.then(() => {
          stats.completed++;
          stats.completedBytes += bytes;
          metrics.outputBytes = Math.max(metrics.outputBytes, position + bytes);
          settled();
        }, reason => { failure = { reason }; settled(); });
        if (writer.waitForMkvSnapshot) await writer.waitForMkvSnapshot();
        if (transfer.copiedBytes !== previous + bytes) {
          // A changed writer must never release a borrowed native pointer.
          await drain();
          throw new Error("The MKV writer did not snapshot the entire chunk before resuming.");
        }
        return bytes;
      } finally { handingOff = false; }
    },
  };
}
