import assert from "node:assert/strict";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";
import { verifyScaleSave } from "./linux-mkv-scale.mjs";

export function checkSave(plan, job) {
  verifyScaleSave(plan, job);
  const m = job.metrics;
  assert.deepEqual([m.activeWorkerCount, m.peakPendingOperations, m.pendingOperations, m.queuedBytes], [2, 1, 0, 0]);
  for (const n of [m.peakQueuedBytes, m.maxWriteChunkBytes, m.maxReadChunkBytes])
    assert.ok(n > 0 && n <= 1048576);
  assert.equal(m.peakWasmMemoryBytes, 24 * 1048576);
  assert.equal(m.sharedArrayBufferBytes, m.peakWasmMemoryBytes + 4);
  const { minimumReads: input, packing, pipeline, slotWorker, copiedBytes, strategy } = m.mkvOutputTransfer;
  assert.equal(strategy, "copy");
  assert.deepEqual([input.maxBytes, input.short, input.allocations], [262144, 0, 1]);
  assert.ok(input.calls > 0 && input.bytes === m.mediaReadBytes && input.waitMs > 0);
  assert.ok(pipeline.submitted > 0 && packing.callbacks > pipeline.submitted && packing.discardedBytes === 0);
  assert.equal(pipeline.submitted, pipeline.completed);
  assert.equal(pipeline.completedBytes, plan.outputBytes);
  assert.equal(copiedBytes, plan.outputBytes);
  assert.deepEqual(slotWorker, { sent: pipeline.submitted, returned: pipeline.completed, stopped: true, slotBytes: 1048576 });
}

export function checkWindow(samples, job, blank) {
  const { start, end } = job;
  assert.ok(blank.stable && Date.parse(blank.lastTimestamp) < start && end > start);
  const result = summarizeProtectedWindow(samples, { start, end }, blank.privateBytes);
  assert.ok(Date.parse(samples.at(-1).timestamp) > end, "No reading after conversion");
  assert.ok(samples.every((row, index) => row.sequence === index + 1), "Native journal gap");
  assert.equal(result.unavailableSamples, 0);
  return result;
}

export function checkRetirement(record, index) {
  assert.ok(!record.overflow && !record.forcedGc);
  const phase = record.phases.find(p => p.phase === (index + 1) + "-cleanup");
  assert.deepEqual(phase.readers, []);
  assert.ok(phase.realms && phase.realms.every(r => r.type !== "worker"));
  for (const list of [record.playwright, record.targets]) {
    const seen = list.filter(w => w.born <= phase.startedAt);
    assert.equal(seen.length, 3 * (index + 1));
    for (const role of ["conversion", "mkv-transfer", "media-source-inspection"])
      assert.equal(seen.filter(w => w.role === role).length, index + 1);
    assert.ok(seen.every(w => w.closed >= w.born && w.closed <= phase.startedAt));
  }
}
