import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { auditPipelineOriginal } from "../scripts/lib/mkv-pipeline-original.mjs";
import { deriveScalingRepeatWindow } from "../scripts/lib/mkv-large-scaling-repeat-report.mjs";
import { validateCensusProofs } from "../scripts/lib/windows-census-monitor.mjs";
import { validateNativeBatch } from "../scripts/lib/persistent-chromium-memory.mjs";

const read = name => readFile(new URL("../" + name, import.meta.url));
const sha = data => createHash("sha256").update(data).digest("hex");
const recovery = { file: "evidence/2026-12-21T07-01-37-593Z-mkv-transfer-small.json", sha256: "a2197dfebcb5bd7dc858c3a91be45d17440b879d64d92b2e077d3b31070bb055" };

async function census(arm) {
  const packed = await read(arm.archive.file);
  assert.equal(sha(packed), arm.archive.sha256);
  const data = gunzipSync(packed, { maxOutputLength: 32 * 1048576 });
  assert.equal(sha(data), arm.archive.decodedSha256);
  const rows = JSON.parse(data), ob = arm.observer;
  assert.equal(ob.sequence, rows.length);
  assert.equal(ob.backend, "SystemProcessInformation-x64");
  assert.equal(ob.intervalMs, 50);
  assert.ok(!ob.memoryFormulaChanged && !ob.processNameOrSandboxExclusions);
  validateCensusProofs({ birthFallbackQueries: 0, ownershipProofs: ob.proofs });
  for (let i = 0; i < rows.length; i += 128)
    validateNativeBatch({ samples: rows.slice(i, i + 128), overflow: false, observerCpuMs: ob.observerCpuMs }, arm.identity.pid, i);
  return rows;
}

function checkIo(j) {
  const m = j.metrics, t = m.mkvOutputTransfer, input = t.minimumReads;
  assert.ok(t.slotWorker.stopped && j.outputRemoved && t.packing.callbacks > 0);
  assert.equal(t.slotWorker.sent, t.slotWorker.returned);
  assert.deepEqual([input.allocations, input.short, input.maxBytes], [1, 0, 262144]);
  assert.equal(input.bytes, m.mediaReadBytes);
  assert.ok(input.calls * input.maxBytes >= input.bytes && input.waitMs > 0 && input.waitMs <= m.elapsedMs);
  assert.equal(m.mkvInputLifecycle.opened, m.mkvInputLifecycle.released);
  assert.equal(m.mkvInputLifecycle.releaseFailures, 0);
  assert.deepEqual([m.pendingOperations, m.queuedBytes, m.peakPendingOperations], [0, 0, 1]);
  if (j.state === "complete") {
    assert.ok(j.validation.candidateGate.passed);
    assert.equal(t.pipeline.completedBytes, m.outputBytes);
    assert.equal(t.packing.discardedBytes, 0);
  }
}

test("counterpart to the synthetic copy: five real video jobs use the same reader, including both interruptions", async () => {
  const bytes = await read(recovery.file);
  assert.equal(sha(bytes), recovery.sha256);
  const r = JSON.parse(bytes), [a] = r.arms;
  assert.equal(r.status, "passed-production-static-small-not-public-or-scale-acceptance");
  assert.deepEqual(r.originalAfter, r.originalBefore);
  assert.deepEqual(a.forbiddenRequests, []);
  assert.ok(a.ownedRuntimeRemoved && a.serverCleanup.ownedRootAbsent && r.fixtureRuntimeRemoved);
  const rows = await census(a);
  const w = deriveScalingRepeatWindow(rows, { start: a.memory.start, end: a.memory.end }, a.blank.privateBytes);
  assert.deepEqual([w.validSamples, w.unavailableSamples, w.incrementalPrivateMiB], [585, 0, 182.8203125]);
  assert.deepEqual(a.cases.map(j => j.state), ["complete", "cancelled", "complete", "error", "complete"]);
  assert.ok(a.cases[1].cancellationBefore.outputBytes > 0);
  assert.match(a.cases[3].error, /destination rejected a bounded write/i);
  for (const j of a.cases) {
    checkIo(j);
    if (j.state !== "complete") continue;
    assert.equal(j.metrics.mkvOutputTransfer.minimumReads.calls, 46);
    assert.equal(j.validation.outputSha256, r.currentCoreLoopReference.outputSha256);
    assert.ok(j.validation.completeDecodedVideoAndPcmEqual && j.validation.completeEncodedStreamHashesEqual);
  }
});

test("native minimum reads keep the packed writer's original byte reference and the entire browser tree", async () => {
  const ref = { file: "evidence/2026-12-21T07-03-55-762Z-mkv-transfer-original-repeats.json", sha256: "f61d3609e4b47e6f3b3851427c80f18255a72673d58d74ef205115d44c870d17" };
  const { report, jobs, passed } = await auditPipelineOriginal(ref.file, ref.sha256);
  const baseline = await auditPipelineOriginal("evidence/2026-12-21T06-43-17-244Z-mkv-transfer-original-repeats.json",
    "efe58f2e39bd695145f762effd5f258fff208a825442ce66325c6f4492e509f8");
  assert.ok(baseline.passed);
  assert.equal(report.productionDirectRecoveryReference.sha256, recovery.sha256);
  assert.equal(report.productionDirectRecoveryReference.file, recovery.file);
  assert.deepEqual(report.originalAfter, baseline.report.originalBefore);
  assert.equal(passed, true);
  for (const [i,a] of report.arms.entries()) {
    const samples = await census(a);
    for (const [k,c] of a.cases.entries()) {
      const w = deriveScalingRepeatWindow(samples, c.conversionWindow, a.blank.privateBytes);
      assert.equal(w.unavailableSamples, 0);
      if (c.state !== "complete") continue;
      checkIo(c);
      const old = baseline.report.arms[i].cases[k];
      assert.equal(c.validation.outputSha256, old.validation.outputSha256);
      assert.equal(c.metrics.outputBytes, 2962151594);
      assert.equal(c.metrics.mkvOutputTransfer.slotWorker.returned, 2852);
      assert.deepEqual(w, c.memory);
    }
  }
  assert.deepEqual(jobs.map(j => j.valid), [502, 864, 488, 401]);
});

test("5.35 GB scale is bound to this exact reader, worker, recovery, full original and real media", async () => {
  const data = await read("evidence/2026-12-21T07-09-48-251Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.json");
  assert.equal(sha(data), "6523df66091dceea8df610e9b87331dc2c4b1a9b4af59e614a3f7864ba706162");
  const r = JSON.parse(data);
  const { requireTransferredOriginal } = await import("../scripts/lib/mkv-transfer-original.mjs");
  const { largeScalingReference, readLargeScalingReference } = await import("../scripts/lib/mkv-large-scaling-reference.mjs");
  const content = readLargeScalingReference(await read(largeScalingReference.file), r.candidateBuild);
  assert.deepEqual(r.productionDirectScaleContentReference, content);
  assert.deepEqual([r.fixture.bytes, r.fixture.sha256], [content.sourceBytes, content.sourceSha256]);
  assert.equal(content.decodedFrames, 259200);
  assert.deepEqual(r.pipelineOriginalReference, { file: "evidence/2026-12-21T07-03-55-762Z-mkv-transfer-original-repeats.json", sha256: "f61d3609e4b47e6f3b3851427c80f18255a72673d58d74ef205115d44c870d17" });
  await requireTransferredOriginal(r, r.pipelineOriginalReference);
  assert.equal(r.productionDirectRecoveryReference.sha256, recovery.sha256);
  assert.equal(r.status, "failed-not-acceptance");
  assert.ok(r.fixtureRuntimeRemoved && r.fixture.validMediaNotSparse && !r.browserServicesDisabled && !r.publicAcceptance);
  assert.deepEqual(r.originalBefore, r.originalAfter);
  for (const file of ["workers/mkv-minimum-read.ts", "scripts/qualify-mkv-direct-reuse.mjs", "workers/mkv-transfer.worker.ts"]) {
    const changed = { ...r, sourcePins: { ...r.sourcePins, [file]: "0".repeat(64) } };
    await assert.rejects(requireTransferredOriginal(changed, r.pipelineOriginalReference));
  }
  assert.equal(r.arms.length, 1);
  const [arm] = r.arms;
  assert.equal(arm.jobCleanup.terminalState, "cancelled");
  assert.equal(arm.preCleanupJob.metrics.outputBytes, 3299440244);
  assert.deepEqual(arm.fileWorkerEvents, { created: 2, closed: 2 });
  const { sameChromiumBirth, replayChromiumBurstRoles } = await import("../scripts/lib/replay-chromium-burst-role.mjs");
  const peaks = [];
  for (const a of r.arms) {
    const rows = await census(a);
    assert.ok(a.ownedRuntimeRemoved && a.serverCleanup.ownedRootAbsent);
    assert.ok(a.browserCleanup.status === "owned-observed-pids-absent" || a.birthCleanup?.allObservedBirthsAbsent);
    assert.deepEqual(a.forbiddenRequests, []);
    for (const j of a.cases) {
      const w = deriveScalingRepeatWindow(rows, j.conversionWindow, a.blank.privateBytes);
      peaks.push([w.validSamples, w.unavailableSamples, w.incrementalPrivateMiB]);
      if (j.state !== "complete") {
        const roles = replayChromiumBurstRoles(a.burstRoleWitness, rows);
        const child = roles.find(p => p.role === "on_device_model.mojom.OnDeviceModelService");
        const peakChild = w.peak.processes.find(p => sameChromiumBirth(p, child));
        assert.equal(peakChild.privateBytes / 1048576, 286.140625);
        assert.ok(w.incrementalPrivateMiB > 250);
        continue;
      }
      assert.deepEqual(w, j.memory);
      checkIo(j);
      assert.equal(j.metrics.outputBytes, content.outputBytes);
      assert.equal(j.validation.outputSha256, content.outputSha256);
      assert.equal(j.validation.fullDecodedContentInheritedThroughWholeOutputIdentity, true);
    }
  }
  assert.deepEqual(peaks, [[1398,0,133.69921875],[571,0,368.57421875]]);
});
