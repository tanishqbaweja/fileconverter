import { inspectMediaSource } from "../lib/media-source-inspection";
import type { MediaInspectionRequest, MediaInspectionResponse } from "../lib/media-source-inspection-client";

self.onmessage = async (event: MessageEvent<MediaInspectionRequest>) => {
  self.onmessage = null; // One request and one bounded summary, no queued files.
  let reply: MediaInspectionResponse;
  try {
    const { file, formatId } = event.data;
    reply = { ok: true, inspection: await inspectMediaSource(file, formatId) };
  } catch (error) {
    reply = { ok: false, error: (error instanceof Error ? error.message : "Media header inspection failed.").slice(0, 512) };
  }
  self.postMessage(reply);
};
