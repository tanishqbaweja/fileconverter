import type { ConversionMetrics } from "./conversion-protocol";

type Listener = () => void;

/** A single latest value per converter, with no event log or queued work. */
function latest<T>(initial: T) {
  let value = initial;
  const listeners = new Set<Listener>();
  return {
    getSnapshot: () => value,
    getServerSnapshot: () => initial,
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    replace(next: T) {
      if (Object.is(value, next)) return;
      value = next;
      for (const notify of listeners) notify();
    },
  };
}

export function createConverterTelemetry() {
  const job = latest<{ phase: string; metrics: ConversionMetrics | null }>({ phase: "Ready", metrics: null });
  const heap = latest<{ current: number | null; peak: number | null }>({ current: null, peak: null });
  return {
    job,
    heap,
    setProgress(phase: string, metrics: ConversionMetrics | null) {
      const current = job.getSnapshot();
      if (phase !== current.phase || metrics !== current.metrics) job.replace({ phase, metrics });
    },
    setPhase(phase: string) {
      const current = job.getSnapshot();
      if (phase !== current.phase) job.replace({ phase, metrics: current.metrics });
    },
    setMetrics(metrics: ConversionMetrics | null) {
      const current = job.getSnapshot();
      if (metrics !== current.metrics) job.replace({ phase: current.phase, metrics });
    },
    sampleHeap(current: number) {
      if (!Number.isFinite(current) || current < 0) return;
      const previous = heap.getSnapshot();
      const peak = Math.max(previous.peak ?? 0, current);
      if (current !== previous.current || peak !== previous.peak) heap.replace({ current, peak });
    },
    resetHeapPeak() {
      const { current, peak } = heap.getSnapshot();
      if (peak !== null) heap.replace({ current, peak: null });
    },
    clearHeap() {
      const { current, peak } = heap.getSnapshot();
      if (current !== null || peak !== null) heap.replace({ current: null, peak: null });
    },
  };
}

export type ConverterTelemetry = ReturnType<typeof createConverterTelemetry>;
