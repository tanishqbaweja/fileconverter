import type { ConversionMetrics } from "./conversion-protocol";

type MediaClock = Pick<ConversionMetrics, "mediaProcessedUs" | "mediaDurationUs">;

/** No clock samples are retained. Demuxers may seek or interleave timestamps. */
export function createMediaTimelineObserver(metrics: MediaClock): (timeUs: number, durationUs: number) => void {
  let originUs: number | undefined;
  let inconsistent = false;
  return (timeUs, durationUs) => {
    if (inconsistent || !Number.isSafeInteger(timeUs) || !Number.isSafeInteger(durationUs) || durationUs <= 0) return;
    if (metrics.mediaDurationUs !== undefined && metrics.mediaDurationUs !== durationUs) {
      // A changing denominator cannot give a stable fraction or ETA.
      inconsistent = true;
      delete metrics.mediaProcessedUs;
      delete metrics.mediaDurationUs;
      return;
    }
    originUs ??= timeUs;
    const observed = timeUs - originUs;
    if (!Number.isSafeInteger(observed) || observed < 0) return;
    metrics.mediaDurationUs = durationUs;
    metrics.mediaProcessedUs = Math.min(durationUs, Math.max(metrics.mediaProcessedUs ?? 0, observed));
  };
}

export function describeMediaProgress(
  metrics: (MediaClock & Pick<ConversionMetrics, "elapsedMs">) | null, completed: boolean,
): { percent: number | null; estimatedRemainingMs: number | null } {
  if (completed) return { percent: 100, estimatedRemainingMs: 0 };
  const processed = metrics?.mediaProcessedUs, duration = metrics?.mediaDurationUs;
  if (processed === undefined || duration === undefined || !Number.isSafeInteger(processed) || !Number.isSafeInteger(duration) || duration <= 0 || processed <= 0) {
    return { percent: null, estimatedRemainingMs: null };
  }
  const ratio = Math.min(1, processed / duration);
  // Reading/processing the end of the timeline is not a committed save.
  const percent = Math.min(99, ratio * 100);
  const elapsed = metrics?.elapsedMs ?? 0;
  const estimate = elapsed * ((duration - processed) / processed);
  return { percent, estimatedRemainingMs: elapsed > 0 && Number.isFinite(estimate) && estimate > 0 ? estimate : null };
}
