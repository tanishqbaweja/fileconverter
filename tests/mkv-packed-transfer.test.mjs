import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { auditPipelineOriginal } from "../scripts/lib/mkv-pipeline-original.mjs";
import { transferOriginalReceipt } from "../scripts/lib/mkv-transfer-original.mjs";
import { validateCensusProofs } from "../scripts/lib/windows-census-monitor.mjs";
import { validateNativeBatch } from "../scripts/lib/persistent-chromium-memory.mjs";
import { deriveScalingRepeatWindow } from "../scripts/lib/mkv-large-scaling-repeat-report.mjs";

const read = file => readFile(new URL("../" + file, import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const adverse = { file: "evidence/2026-12-21T06-41-21-830Z-mkv-transfer-small.json",
  sha256: "0820231b2371ffe9d7d8c3990d6f18ad292c56880b5df8652370e201acf3491e" };
const diagnostic = { file: "evidence/2026-12-21T06-38-33-960Z-mkv-transfer-small.json",
  sha256: "67ad61a146297f0973d4100394d0753763c4c8df4a0be5002f47b9074f59f56a" };

async function checkObserver(arm) {
  const packed = await read(arm.archive.file);
  assert.equal(sha(packed), arm.archive.sha256);
  const raw = gunzipSync(packed, { maxOutputLength: 32 * 1048576 });
  assert.equal(sha(raw), arm.archive.decodedSha256);
  const rows = JSON.parse(raw), ob = arm.observer;
  assert.equal(ob.intervalMs, 50);
  assert.equal(ob.backend, "SystemProcessInformation-x64");
  assert.equal(ob.sequence, rows.length);
  assert.ok(!ob.memoryFormulaChanged && !ob.processNameOrSandboxExclusions);
  validateCensusProofs({ birthFallbackQueries: 0, ownershipProofs: ob.proofs });
  for (let i = 0; i < rows.length; i += 128)
    validateNativeBatch({ samples: rows.slice(i, i + 128), overflow: false, observerCpuMs: ob.observerCpuMs }, arm.identity.pid, i);
  return rows;
}

function checkWriter(job) {
  const m = job.metrics, t = m.mkvOutputTransfer, p = t.pipeline, s = t.packing;
  assert.ok(job.destination.slotTransfer && job.destination.realFileHandle && !job.destination.hasStagingName);
  assert.equal(t.strategy, "copy");
  assert.ok(s.callbacks > 0 && t.slotWorker.stopped);
  assert.equal(t.slotWorker.slotBytes, 1048576);
  assert.equal(t.slotWorker.sent, p.submitted);
  assert.equal(t.slotWorker.returned, p.submitted);
  assert.equal(s.full + s.tails, p.submitted);
  assert.equal(m.peakPendingOperations, 1);
  assert.ok(m.peakQueuedBytes <= 1048576 && m.maxReadChunkBytes <= 262144);
  assert.deepEqual([m.pendingOperations, m.queuedBytes], [0, 0]);
  if (job.state === "complete") {
    assert.equal(s.discardedBytes, 0);
    assert.ok(s.callbacks > p.submitted && p.readsDuringWrite > 0);
    assert.equal(p.completed, p.submitted);
    assert.equal(p.completedBytes, t.copiedBytes);
    assert.equal(t.copiedBytes, m.outputBytes);
    assert.ok(job.outputRemoved);
  }
}

test("packed transfer: rejection used the slot; all failures recover and all 402 active readings are present", async () => {
  const first = await read(diagnostic.file);
  assert.equal(sha(first), diagnostic.sha256);
  const old = JSON.parse(first).arms[0];
  assert.equal(old.memory.unavailableSamples, 1);
  assert.equal(old.cases[3].metrics.mkvOutputTransfer.packing, undefined);
  const bytes = await read(adverse.file);
  assert.equal(sha(bytes), adverse.sha256);
  const r = JSON.parse(bytes), [a] = r.arms;
  assert.equal(r.status, "passed-production-static-small-not-public-or-scale-acceptance");
  assert.deepEqual(r.originalAfter, r.originalBefore);
  assert.deepEqual(a.forbiddenRequests, []);
  assert.ok(r.fixtureRuntimeRemoved && a.ownedRuntimeRemoved && a.serverCleanup.ownedRootAbsent);
  assert.equal(a.browserCleanup.status, "owned-observed-pids-absent");
  assert.deepEqual(a.fileWorkerEvents, { created: 5, closed: 5 });
  const rows = await checkObserver(a), m = a.memory;
  const w = deriveScalingRepeatWindow(rows, { start: m.start, end: m.end }, a.blank.privateBytes);
  assert.deepEqual([w.validSamples, w.unavailableSamples, w.incrementalPrivateMiB], [402, 0, 191.2421875]);
  assert.deepEqual(a.cases.map(j => j.state), ["complete", "cancelled", "complete", "error", "complete"]);
  for (const j of a.cases) {
    checkWriter(j);
    assert.ok(j.outputRemoved);
    if (j.state === "complete") {
      assert.equal(j.metrics.mkvOutputTransfer.slotWorker.sent, 13);
      assert.equal(j.validation.outputSha256, r.currentCoreLoopReference.outputSha256);
      assert.ok(j.validation.completeDecodedVideoAndPcmEqual && j.validation.completeEncodedStreamHashesEqual);
    }
  }
  assert.match(a.cases[3].error, /destination rejected a bounded write/i);
  assert.ok(a.cases[1].cancellationBefore.outputBytes >= 65536);
});

test("packed original: all four MP4s keep every byte, use 2852 writes and meet both memory limits", async () => {
  const current = await auditPipelineOriginal("evidence/2026-12-21T06-43-17-244Z-mkv-transfer-original-repeats.json",
    "efe58f2e39bd695145f762effd5f258fff208a825442ce66325c6f4492e509f8");
  const baseline = await auditPipelineOriginal(transferOriginalReceipt.file, transferOriginalReceipt.sha256);
  assert.ok(current.passed && baseline.passed);
  assert.deepEqual(current.reference, baseline.reference);
  assert.deepEqual(current.report.originalBefore, baseline.report.originalBefore);
  assert.equal(current.recovery.file, adverse.file);
  assert.equal(current.recovery.sha256, adverse.sha256);
  assert.deepEqual(current.jobs.map(j => j.valid), [375, 626, 547, 731]);
  assert.deepEqual(current.jobs.map(j => j.delta), [172.54296875, 152.09375, 167.65234375, 173.44921875]);
  assert.notDeepEqual(current.report.arms[0].identity, current.report.arms[1].identity);
  for (const [i, arm] of current.report.arms.entries()) {
    const rows = await checkObserver(arm);
    for (const [k, job] of arm.cases.entries()) {
      const old = baseline.report.arms[i].cases[k];
      assert.equal(old.validation.outputSha256, job.validation.outputSha256);
      assert.equal(job.validation.independentValidation.fullDecodedVideoFrames, 296160);
      assert.equal(job.validation.independentValidation.outputBytes, 2962151594);
      checkWriter(job);
      const t = job.metrics.mkvOutputTransfer;
      assert.equal(t.packing.callbacks, old.metrics.mkvOutputTransfer.slotWorker.sent);
      assert.deepEqual(t.packing, { callbacks: 4740, split: 2259, full: 2411, tails: 441, seeks: 0, discardedBytes: 0 });
      assert.equal(t.slotWorker.sent, 2852);
      assert.deepEqual(deriveScalingRepeatWindow(rows, job.conversionWindow, arm.blank.privateBytes), job.memory);
      assert.ok(job.cleanupAboveIdleMiB <= 17.961);
    }
  }
});
