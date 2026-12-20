import type { MediaSourceInspection } from "./media-source-inspection";

// Keep the parser out of the page bundle. The pure inspector and this
// allowlist cover the same formats; non-media files launch no worker.
const formats = new Set([
  "wav", "mp3", "flac", "aiff", "aac", "ogg", "opus", "amr", "amr-wb",
  "m4a", "mp4", "mov", "3gp", "mkv", "webm", "flv", "mpeg-ts", "avi",
  "ogv", "wma", "ivf", "h264", "hevc", "m2v", "m4v",
]);
const timeoutMs = 30_000;
export type MediaInspectionRequest = { file: Blob; formatId: string };
export type MediaInspectionResponse =
  | { ok: true; inspection: MediaSourceInspection | null }
  | { ok: false; error: string };

export function inspectMediaSourceInWorker(
  file: Blob,
  formatId: string,
  signal: AbortSignal,
  createWorker = () => new Worker(new URL("../workers/media-source-inspection.worker.ts", import.meta.url), { type: "module", name: "within-media-inspection" }),
): Promise<MediaSourceInspection | null> {
  if (!formats.has(formatId)) return Promise.resolve(null);
  const abortError = () => new DOMException("Media header inspection was cancelled.", "AbortError");
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const worker = createWorker();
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
    const timer = setTimeout(() => {
      if (finish()) reject(new Error("Media header inspection exceeded its 30-second deadline."));
    }, timeoutMs);
    worker.onmessage = (event: MessageEvent<MediaInspectionResponse>) => {
      if (!finish()) return;
      const response = event.data;
      if (response?.ok === true) resolve(response.inspection);
      else reject(new Error(response?.ok === false ? response.error : "Unreadable media inspection result."));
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
    try {
      // Send only the existing File/Blob handle. Do not read bytes on the page.
      worker.postMessage({ file, formatId } satisfies MediaInspectionRequest);
    } catch (error) {
      if (finish()) reject(error);
    }
  });
}
