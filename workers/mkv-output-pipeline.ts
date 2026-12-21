import type { ConversionMetrics } from "../lib/conversion-protocol";
import { CORRECTED_DIRECT_MKV_WRITE_BYTES } from "../lib/mkv-corrected-direct-qualification";
import { AVC_SLOT_BYTES } from "../lib/mkv-iso-clock-qualification";
import type { RandomAccessDestination } from "./random-access-destination";

// The AVIO view is valid only within the suspended native write callback.
// There is no second slot or queue of promises. Never report native offsets
// as saved bytes, including when the writer holds a partial slot.
export function createMkvOutputPipeline(
  writer: RandomAccessDestination,
  metrics: ConversionMetrics,
  checkActive: () => void,
  nativeHevc = false,
) {
  const transfer = metrics.mkvOutputTransfer;
  const stats = transfer?.pipeline;
  const capacity = transfer?.avcSlot ? AVC_SLOT_BYTES : CORRECTED_DIRECT_MKV_WRITE_BYTES;
  if (transfer?.avcSlot && (writer.mkvSlot || transfer.slotWorker || transfer.avcSlot.capacityBytes !== capacity))
    throw new Error("The AVC output slot must stay inside the converter worker.");
  if (!stats || transfer.strategy !== "copy" || writer.writeSync || writer.requiresOwnedWriteBuffer ||
      writer.maximumWriteBytes !== capacity)
    throw new Error("The MKV pipeline requires a single owned " + (transfer?.avcSlot ? "256 KiB" : "1 MiB") + " slot.");
  let pending: Promise<void> | undefined;
  let failure: { reason: unknown } | undefined;
  let handingOff = false;
  const local = transfer.localPackedSlot;
  if (nativeHevc && !local) throw new Error("Native HEVC AVIO requires the local packed MP4 writer.");
  if (local && (!writer.mkvSlot || writer.additionalWorkerCount || transfer.avcSlot ||
      transfer.slotWorker || local.capacityBytes !== capacity || local.released || local.allocations))
    throw new Error("Invalid local packed MP4 writer.");
  const packing = writer.mkvSlot && (transfer.slotWorker || local)
    ? transfer.packing = { callbacks: 0, split: 0, seeks: 0, full: 0, tails: 0, discardedBytes: 0 }
    : undefined;
  let start = 0, filled = 0;
  const checkError = () => { if (failure) throw failure.reason; };
  const settled = () => {
    metrics.queuedBytes = 0;
    metrics.pendingOperations = 0;
    pending = undefined;
  };
  const submit = (position: number, source: Uint8Array<ArrayBuffer>) => {
    const bytes = source.byteLength;
    const previous = transfer.copiedBytes;
    const write = writer.write({ type: "write", position, data: source });
    stats.submitted++;
    metrics.pendingOperations = metrics.peakPendingOperations = 1;
    metrics.queuedBytes = bytes;
    metrics.peakQueuedBytes = Math.max(metrics.peakQueuedBytes, bytes);
    metrics.maxWriteChunkBytes = Math.max(metrics.maxWriteChunkBytes, bytes);
    pending = write.then(() => {
      stats.completed++;
      stats.completedBytes += bytes;
      metrics.outputBytes = Math.max(metrics.outputBytes, position + bytes);
      settled();
    }, reason => { failure = { reason }; settled(); });
    return transfer.copiedBytes === previous + bytes;
  };
  const wait = async () => {
    if (pending) await pending;
    checkError();
  };
  const sendSlot = () => {
    if (!packing || !writer.mkvSlot || !filled || pending) throw new Error("Invalid MKV slot state.");
    const data = writer.mkvSlot().subarray(0, filled);
    if (filled === capacity) packing.full++;
    else packing.tails++;
    filled = 0;
    return submit(start, data);
  };
  const refused = async () => {
    await wait();
    throw new Error("The MKV writer did not snapshot the entire chunk before suspension.");
  };
  const drain = async (commit = true) => {
    if (handingOff) throw new Error("Cannot drain during an MKV handoff.");
    if (filled) {
      if (!commit) {
        if (packing) packing.discardedBytes += filled;
        filled = metrics.queuedBytes = 0;
      } else {
        checkActive();
        if (!sendSlot()) await refused();
      }
    }
    await wait();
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
      if (bytes === 0 || bytes > (local && !nativeHevc ? AVC_SLOT_BYTES : capacity) || !Number.isSafeInteger(position) ||
          position < 0 || !Number.isSafeInteger(position + bytes)) throw new RangeError("Invalid MKV output extent.");
      if (local) transfer.nativeCallbackPeak = Math.max(transfer.nativeCallbackPeak ?? 0, bytes);
      handingOff = true;
      try {
        if (pending) { stats.blockedHandoffs++; await pending; }
        checkError();
        checkActive();
        if (!packing || !writer.mkvSlot) {
          if (!submit(position, source)) await refused();
          return bytes;
        }
        packing.callbacks++;
        if (filled && position !== start + filled) {
          packing.seeks++;
          if (!sendSlot()) await refused();
          await wait();
          checkActive();
        }
        // FFmpeg cannot reuse this view until the callback resolves. If a
        // chunk straddles a boundary, wait for the *same* slot to return.
        for (let used = 0; used < bytes;) {
          if (!filled) start = position + used;
          const count = Math.min(capacity - filled, bytes - used);
          writer.mkvSlot().set(source.subarray(used, used + count), filled);
          used += count;
          filled += count;
          metrics.queuedBytes = filled;
          metrics.peakQueuedBytes = Math.max(metrics.peakQueuedBytes, filled);
          // Dispatch nearly full fragments immediately so input reads can
          // still overlap their write. Avoid waiting for the slot just to
          // append a short suffix of the next AVIO chunk.
          if (filled >= capacity * 7 / 8) {
            if (!sendSlot()) await refused();
            if (used < bytes) {
              packing.split++;
              stats.blockedHandoffs++;
              await wait();
              checkActive();
            }
          }
        }
        return bytes;
      } finally { handingOff = false; }
    },
  };
}
