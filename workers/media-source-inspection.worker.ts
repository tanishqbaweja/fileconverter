import { inspectMediaSource } from "../lib/media-source-inspection";
import { MAX_BATCH_FILES } from "../lib/resource-limits";
import type { MediaInspectionRequest, MediaInspectionResponse } from "../lib/media-source-inspection-client";

// Only these three scalars cross between requests. The next handler is
// created outside the previous async scope, so it cannot retain that File.
function expectFile(index: number, expectedFormat?: string, expectedSize?: number) {
  self.onmessage = async (event: MessageEvent<MediaInspectionRequest>) => {
    self.onmessage = null; // Never queue another file during this header read.
    const { file, formatId, batchIndex, batchSize } = event.data;
    let reply: MediaInspectionResponse;
    try {
      if (batchSize !== undefined || batchIndex !== undefined || expectedSize !== undefined) {
        if (batchSize === undefined || !Number.isInteger(batchSize) || batchSize < 2 || batchSize > MAX_BATCH_FILES ||
            batchIndex !== index || (expectedSize !== undefined && (expectedFormat !== formatId || expectedSize !== batchSize)))
          throw new Error("Invalid media inspection sequence.");
      }
      reply = { ok: true, inspection: await inspectMediaSource(file, formatId) };
      if (batchSize && index + 1 < batchSize) expectFile(index + 1, formatId, batchSize);
    } catch (error) {
      reply = { ok: false, error: (error instanceof Error ? error.message : "Media header inspection failed.").slice(0, 512) };
    }
    if (batchSize !== undefined) reply.batchIndex = index;
    self.postMessage(reply);
  };
}

expectFile(0);
