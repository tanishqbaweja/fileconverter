"use client";

import { useSyncExternalStore } from "react";
import type { ConverterTelemetry } from "../../lib/converter-telemetry";
import { describeMediaProgress } from "../../lib/media-progress";
import { formatBytes, formatDuration } from "./conversion-display";

type Props = {
  telemetry: ConverterTelemetry;
  jobState: "idle" | "running" | "complete" | "cancelled" | "error";
  inputBytes: number | null;
  batchCount: number;
  batchCompleted: number;
  mediaProfile: boolean;
  isTimedTextJob: boolean;
  engine: string | undefined;
};

export function LiveConversionProgress({ telemetry, jobState, inputBytes, batchCount, batchCompleted, mediaProfile, isTimedTextJob, engine }: Props) {
  const { phase, metrics } = useSyncExternalStore(telemetry.job.subscribe, telemetry.job.getSnapshot, telemetry.job.getServerSnapshot);
  const { peak: peakJsHeap } = useSyncExternalStore(telemetry.heap.subscribe, telemetry.heap.getSnapshot, telemetry.heap.getServerSnapshot);
  if (!metrics) return null;

  const mediaProgress = mediaProfile ? describeMediaProgress(metrics, jobState === "complete") : null;
  const currentFileProgress = mediaProgress ? mediaProgress.percent ?? 0 : isTimedTextJob
    ? jobState === "complete" ? 100 : 0
    : inputBytes !== null ? Math.min(100, (metrics.inputBytes / Math.max(1, inputBytes)) * 100) : 0;
  const progress = batchCount > 1 ? Math.min(100, ((batchCompleted + currentFileProgress / 100) / batchCount) * 100) : currentFileProgress;
  const readBytes = mediaProfile ? metrics.mediaReadBytes ?? 0 : metrics.inputBytes;
  const throughput = metrics.elapsedMs > 0 ? readBytes / (metrics.elapsedMs / 1000) : 0;
  const estimatedRemainingMs = mediaProgress ? mediaProgress.estimatedRemainingMs
    : !isTimedTextJob && inputBytes !== null && throughput > 0 && metrics.inputBytes < inputBytes
      ? ((inputBytes - metrics.inputBytes) / throughput) * 1000 : jobState === "complete" ? 0 : null;

  return (
    <div className="progress-panel" aria-live="polite">
      <div className="progress-topline">
        <strong>{phase}</strong>
        <span>{mediaProgress?.percent === null && batchCompleted === 0
          ? jobState === "running" ? "In progress" : "Unavailable"
          : `${progress.toFixed(progress < 10 ? 1 : 0)}%`}</span>
      </div>
      <div className="progress-track" aria-hidden="true"><span style={{ width: `${progress}%` }} /></div>
      <dl className="live-metrics">
        <div><dt>{mediaProfile ? "Read (includes rereads)" : "Read"}</dt><dd>{formatBytes(readBytes)}</dd></div>
        {mediaProfile && metrics.mediaProcessedUs !== undefined && metrics.mediaDurationUs !== undefined ? (
          <div><dt>Media time</dt><dd>{formatDuration(metrics.mediaProcessedUs / 1000)} / {formatDuration(metrics.mediaDurationUs / 1000)}</dd></div>
        ) : null}
        <div><dt>Written</dt><dd>{formatBytes(metrics.outputBytes)}</dd></div>
        <div><dt>Throughput</dt><dd>{formatBytes(throughput)}/s</dd></div>
        <div><dt>Elapsed</dt><dd>{formatDuration(metrics.elapsedMs)}</dd></div>
        <div>
          <dt>Estimated remaining</dt>
          <dd>{jobState === "error" || jobState === "cancelled" ? "Not applicable"
            : estimatedRemainingMs == null ? mediaProfile ? "Unavailable" : "Calculating" : formatDuration(estimatedRemainingMs)}</dd>
        </div>
        <div><dt>Active engine</dt><dd>{engine ?? "Unavailable"}</dd></div>
        <div><dt>Queued</dt><dd>{formatBytes(metrics.queuedBytes)}</dd></div>
        <div>
          <dt>Peak Wasm</dt>
          <dd>{metrics.svgMemoryObservation ? metrics.svgMemoryObservation.peakBytes === null
            ? "Unavailable" : formatBytes(metrics.svgMemoryObservation.peakBytes)
            : metrics.peakWasmMemoryBytes ? formatBytes(metrics.peakWasmMemoryBytes) : "Not used"}
            {Boolean(metrics.svgMemoryObservation?.unavailableObservations) && " (incomplete)"}
          </dd>
        </div>
        <div><dt>Conversion workers</dt><dd>{metrics.activeWorkerCount ?? "Unavailable"}</dd></div>
        <div><dt>Peak JS heap</dt><dd>{peakJsHeap == null ? "Unavailable" : formatBytes(peakJsHeap)}</dd></div>
        <div><dt>Incremental private</dt><dd>Profiler only</dd></div>
      </dl>
    </div>
  );
}

export function PageHeapReading({ telemetry }: { telemetry: ConverterTelemetry }) {
  const { current } = useSyncExternalStore(telemetry.heap.subscribe, telemetry.heap.getSnapshot, telemetry.heap.getServerSnapshot);
  return <span className="footer-memory">Current page JS heap: {current == null ? "unavailable" : formatBytes(current)}</span>;
}
