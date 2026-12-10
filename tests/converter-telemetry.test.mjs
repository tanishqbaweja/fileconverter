import assert from "node:assert/strict";
import test from "node:test";
import { createConverterTelemetry } from "../lib/converter-telemetry.ts";

test("every progress sample atomically replaces one snapshot without touching other converter or heap state", () => {
  const current = createConverterTelemetry(), other = createConverterTelemetry();
  const initial = current.job.getSnapshot();
  let observed, jobTicks = 0, heapTicks = 0;
  const stopJob = current.job.subscribe(() => { jobTicks++; observed = current.job.getSnapshot(); });
  const stopHeap = current.heap.subscribe(() => { heapTicks++; });
  let latest;
  for (let n = 0; n < 400; n++) {
    latest = { inputBytes: n, outputBytes: n - 1 };
    current.setProgress(`phase-${n}`, latest);
    assert.equal(observed.metrics, latest);
    assert.equal(observed.phase, `phase-${n}`);
  }
  current.setProgress("phase-399", latest);
  assert.equal(jobTicks, 400); assert.equal(heapTicks, 0);
  assert.equal(current.job.getSnapshot(), observed);
  assert.equal(current.job.getServerSnapshot(), initial);
  assert.deepEqual(other.job.getSnapshot(), initial);
  stopJob(); stopHeap();
  current.setProgress("Ready", null);
  assert.equal(jobTicks, 400);
  assert.deepEqual(current.job.getSnapshot(), initial);
});

test("heap sampling has its own notification path and never loses the peak until reset", () => {
  const telemetry = createConverterTelemetry();
  let jobTicks = 0, heapTicks = 0;
  telemetry.job.subscribe(() => { jobTicks++; });
  telemetry.heap.subscribe(() => { heapTicks++; });
  for (const value of [12, 18, 17, 17, NaN, Infinity, -1]) telemetry.sampleHeap(value);
  assert.deepEqual(telemetry.heap.getSnapshot(), { current: 17, peak: 18 });
  assert.equal(heapTicks, 3); assert.equal(jobTicks, 0);
  telemetry.resetHeapPeak();
  assert.deepEqual(telemetry.heap.getSnapshot(), { current: 17, peak: null });
  telemetry.sampleHeap(9);
  assert.deepEqual(telemetry.heap.getSnapshot(), { current: 9, peak: 9 });
  telemetry.clearHeap(); telemetry.clearHeap();
  assert.deepEqual(telemetry.heap.getSnapshot(), { current: null, peak: null });
  assert.equal(heapTicks, 6); assert.equal(jobTicks, 0);
});
