import type { MediaSourceInspection } from "./media-source-inspection";
import { MAX_BATCH_FILES } from "./resource-limits.ts";

// Keep the parser out of the page bundle. The pure inspector and this
// allowlist cover the same formats; non-media files launch no worker.
const formats = new Set([
  "wav", "mp3", "flac", "aiff", "aac", "ogg", "opus", "amr", "amr-wb",
  "m4a", "mp4", "mov", "3gp", "mkv", "webm", "flv", "mpeg-ts", "avi",
  "ogv", "wma", "ivf", "h264", "hevc", "m2v", "m4v",
]);
const timeoutMs = 30_000;
const MAX_BATCH_STREAMS = 2048;
export type MediaInspectionRequest = { file: Blob; formatId: string; batchIndex?: number; batchSize?: number };
export type MediaInspectionResponse =
  | { ok: true; inspection: MediaSourceInspection | null; batchIndex?: number }
  | { ok: false; error: string; batchIndex?: number };

export function supportsMediaInspection(formatId: string) {
  return formats.has(formatId);
}

export function inspectMediaSourceInWorker(
  file: Blob,
  formatId: string,
  signal: AbortSignal,
  createWorker?: () => Worker,
): Promise<MediaSourceInspection | null> {
  return inspectMediaSelectionInWorker([file], formatId, signal, undefined, createWorker)
    .then(results => results?.[0] ?? null);
}

export function inspectMediaSelectionInWorker(
  files: readonly Blob[],
  formatId: string,
  signal: AbortSignal,
  onProgress?: (completed: number) => void,
  createWorker = () => new Worker(new URL("../workers/media-source-inspection.worker.ts", import.meta.url), { type: "module", name: "within-media-inspection" }),
): Promise<readonly MediaSourceInspection[] | null> {
  if (!formats.has(formatId)) return Promise.resolve(null);
  if (!files.length || files.length > MAX_BATCH_FILES) return Promise.reject(new Error("Invalid media selection size."));
  const abortError = () => new DOMException("Media header inspection was cancelled.", "AbortError");
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const worker = createWorker();
    const batch = files.length > 1;
    const results: MediaSourceInspection[] = [];
    let streamCount = 0;
    let timer: ReturnType<typeof setTimeout>;
    let live = true;
    const finish = () => {
      if (!live) return false;
      live = false;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.terminate();
      return true;
    };
    const abort = () => { if (finish()) reject(abortError()); };
    const fail = (message: string) => {
      if (finish()) reject(new Error(batch ? `File ${results.length + 1} of ${files.length}: ${message}` : message));
    };
    const next = () => {
      if (!live) return;
      const index = results.length;
      timer = setTimeout(() => fail("Media header inspection exceeded its 30-second deadline."), timeoutMs);
      try {
        // One handle at a time. The previous read must have replied first.
        worker.postMessage({ file: files[index], formatId,
          ...(batch ? { batchIndex: index, batchSize: files.length } : {}) } satisfies MediaInspectionRequest);
      } catch (error) { if (finish()) reject(error); }
    };
    worker.onmessage = (event: MessageEvent<MediaInspectionResponse>) => {
      if (!live) return;
      clearTimeout(timer);
      const response = event.data;
      if (batch && response?.batchIndex !== results.length) return fail("Out-of-order media header response.");
      if (response?.ok !== true) return fail(response?.ok === false ? response.error : "Unreadable media inspection result.");
      if (response.inspection) {
        streamCount += response.inspection.streams?.length ?? 1;
        if (batch && streamCount > MAX_BATCH_STREAMS) return fail("More than 2,048 streams in this batch. Split it into smaller groups.");
        results.push(response.inspection);
      } else if (batch) return fail("The media header could not be inspected.");
      if (batch) {
        try { onProgress?.(results.length); } catch (error) { if (finish()) reject(error); return; }
        if (results.length < files.length) return next();
      }
      if (!finish()) return;
      resolve(results.length ? results : null);
    };
    worker.onerror = event => {
      event.preventDefault();
      if (finish()) reject(new Error("The media inspection worker failed to load or run."));
    };
    worker.onmessageerror = () => {
      if (finish()) reject(new Error("Unreadable media inspection result."));
    };
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) { abort(); return; }
    next();
  });
}
