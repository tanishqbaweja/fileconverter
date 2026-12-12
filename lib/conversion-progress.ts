import type { ConversionMetrics } from "./conversion-protocol.ts";
import { describeMediaProgress } from "./media-progress.ts";

type ProgressMetrics = Pick<ConversionMetrics, "inputBytes" | "mediaProcessedUs" | "mediaDurationUs" | "elapsedMs" | "stagedSave">;
type JobProgress = { percent: number | null; estimatedRemainingMs: number | null; saving: boolean; committing: boolean; saveBytesPerSecond: number | null };

/** Describe only the current measured phase; never treat read EOF as a save. */
export function describeJobProgress({ metrics, state, kind, sourceBytes, savedFiles, totalFiles }: {
  metrics: ProgressMetrics | null;
  state: "idle" | "running" | "complete" | "cancelled" | "error";
  kind: "media" | "bytes" | "unknown";
  sourceBytes: number | undefined;
  savedFiles: number;
  totalFiles: number;
}): JobProgress {
  const stage = metrics?.stagedSave;
  const saving = Boolean(stage);
  const empty = { percent: null, estimatedRemainingMs: null, saving, committing: false, saveBytesPerSecond: null };
  if (state === "complete") return { ...empty, percent: 100, estimatedRemainingMs: 0 };
  if (!metrics || state === "idle") return empty;
  const boundedPercent = (ratio: number) => Math.min(99, Math.max(0, ratio * 100));
  const estimate = (elapsedMs: number, done: number, total: number) => {
    const remaining = elapsedMs * ((total - done) / done);
    return state === "running" && elapsedMs > 0 && remaining > 0 && Number.isFinite(remaining) ? remaining : null;
  };
  if (stage) {
    const { copiedBytes, totalBytes, elapsedMs, phase } = stage;
    if (!Number.isSafeInteger(copiedBytes) || !Number.isSafeInteger(totalBytes) || copiedBytes < 0 || totalBytes <= 0 || copiedBytes > totalBytes)
      return empty;
    const rate = elapsedMs > 0 ? 1000 * copiedBytes / elapsedMs : 0;
    const committing = phase === "committing" || copiedBytes === totalBytes;
    return { saving: true, committing, percent: boundedPercent(copiedBytes / totalBytes),
      estimatedRemainingMs: committing ? null : estimate(elapsedMs, copiedBytes, totalBytes),
      saveBytesPerSecond: rate > 0 && Number.isFinite(rate) ? rate : null };
  }
  let percent: number | null = null, estimatedRemainingMs: number | null = null;
  if (kind === "media") {
    const media = describeMediaProgress(metrics, false);
    percent = media.percent;
    if (state === "running") estimatedRemainingMs = media.estimatedRemainingMs;
  } else if (kind === "bytes" && sourceBytes !== undefined && Number.isSafeInteger(sourceBytes) && sourceBytes > 0 &&
    Number.isSafeInteger(metrics.inputBytes) && metrics.inputBytes >= 0) {
    percent = boundedPercent(metrics.inputBytes / sourceBytes);
    estimatedRemainingMs = estimate(metrics.elapsedMs, metrics.inputBytes, sourceBytes);
  }
  if (percent !== null && totalFiles > 1)
    percent = boundedPercent((savedFiles + percent / 100) / totalFiles);
  return { ...empty, percent, estimatedRemainingMs };
}
