import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { summarizeProtectedWindow } from "../scripts/lib/mkv-protected-repeat-contract.mjs";
import { readPipelineMkvRecovery } from "../scripts/lib/mkv-current-production-recovery.mjs";
import { requireTransferredOriginal, transferOriginalReceipt } from "../scripts/lib/mkv-transfer-original.mjs";
import { sessionDiagnostics } from "../scripts/lib/mkv-pipeline-comparison.mjs";
import { auditPipelineOriginal } from "../scripts/lib/mkv-pipeline-original.mjs";
import { deriveScalingRepeatWindow } from "../scripts/lib/mkv-large-scaling-repeat-report.mjs";
import { replayMkvProductionRecovery } from "../scripts/lib/mkv-current-production-recovery.mjs";

const sha = b => createHash("sha256").update(b).digest("hex");
test("standby returns every slot but the full tree rejects the third original save", async () => {
  const file = "evidence/2026-12-21T04-23-59-721Z-mkv-transfer-original-repeats.json";
  const sha256 = "595e3ce12e0bfde57251f2400874a2b436b3a6ce252cf891e72c160786c4be04";
  const { report, passed, jobs } = await auditPipelineOriginal(file, sha256);
  const [arm] = report.arms;
  assert.equal(passed, false);
  assert.deepEqual(jobs.map(j => [j.complete, j.valid, j.missing, j.delta]),
    [[true, 405, 0, 172.12890625], [true, 267, 0, 180.21875], [false, 522, 0, 375.3359375]]);
  assert.deepEqual(arm.cases.slice(0, 2).map(c => c.terminalWorker), ["standby", "standby"]);
  assert.equal(arm.cases[2].validation, undefined);
  assert.equal(arm.jobCleanup.terminalState, "cancelled");
  assert.deepEqual(arm.fileWorkerEvents, { created: 3, closed: 3 });
  const m = arm.preCleanupJob.metrics;
  assert.deepEqual([m.outputBytes, m.queuedBytes, m.mkvInputLifecycle.released], [2734240647, 0, 4]);
  assert.deepEqual(m.mkvOutputTransfer.slotWorker, { sent: 4405, returned: 4405, stopped: true, slotBytes: 1048576 });
  const [child] = arm.budgetFailureRoleDiagnostic.roles;
  assert.equal(child.growthMiB, 237.3984375);
  assert.equal(child.result.status, "observed-birth-not-in-matching-census");
  assert.equal(child.result.type, null);
  assert.deepEqual(JSON.parse(await readFile(file.replace(".json", "-sessions.json"))),
    { file, sha256, sessions: await sessionDiagnostics(readFile, [report]) });
});
test("5.35 GB transferred writer: full tree rejects second save even with all 2,138 slots returned", async () => {
  const name = "evidence/2026-12-21T02-05-59-521Z-mkv-hevc-header-core-production-static-scale-5gb-repeats";
  const file = name + ".json", bytes = await readFile(file);
  assert.equal(sha(bytes), "dbf52df5e7bdcf888192804b9cf89b405a3c209825eea62cf570f6cb5b08742f");
  const report = JSON.parse(bytes), [arm] = report.arms;
  assert.equal(report.status, "failed-not-acceptance");
  assert.deepEqual(await requireTransferredOriginal(report), report.pipelineOriginalReference);
  assert.deepEqual(await replayMkvProductionRecovery(report, readFile), report.productionDirectRecoveryReference);
  const sessions = await sessionDiagnostics(readFile, [report]);
  assert.deepEqual(JSON.parse(await readFile(name + "-sessions.json")), { file, sha256: sha(bytes), sessions });
  const rows = JSON.parse(gunzipSync(await readFile(arm.archive.file), { maxOutputLength: 32 * 1048576 }));
  const windows = arm.cases.map(c => deriveScalingRepeatWindow(rows, c.conversionWindow, arm.blank.privateBytes));
  assert.deepEqual(windows.map(w => [w.validSamples, w.unavailableSamples, w.incrementalPrivateMiB]),
    [[868, 0, 166.625], [379, 0, 348.18359375]]);
  assert.ok(arm.cases[0].outputRemoved && arm.cases[0].validation.candidateGate.passed);
  assert.equal(arm.cases[1].validation, undefined);
  assert.equal(arm.jobCleanup.terminalState, "cancelled");
  assert.deepEqual(arm.fileWorkerEvents, { created: 2, closed: 2 });
  assert.deepEqual(arm.preCleanupJob.metrics.mkvOutputTransfer.slotWorker,
    { sent: 2138, returned: 2138, stopped: true, slotBytes: 1048576 });
  assert.ok(report.fixtureRuntimeRemoved && arm.ownedRuntimeRemoved && arm.serverCleanup.ownedRootAbsent);
  assert.equal(arm.browserCleanup.status, "owned-observed-pids-absent");
  assert.deepEqual(report.originalAfter, report.originalBefore);
});
test("full original three plus one all pass; no transfer of evidence to a different file writer or validator", async () => {
  const bytes = await readFile(transferOriginalReceipt.file);
  assert.equal(sha(bytes), transferOriginalReceipt.sha256);
  const r = JSON.parse(bytes);
  assert.deepEqual(await requireTransferredOriginal(r), transferOriginalReceipt);
  const jobs = r.arms.flatMap(a => a.cases);
  assert.deepEqual(jobs.map(j => j.memory.validSamples), [425, 286, 185, 492]);
  assert.ok(jobs.every(j => j.metrics.mkvOutputTransfer.slotWorker.returned === 4740 &&
    j.metrics.outputBytes === 2962151594 && j.validation.fullVideoDecodeInheritedThroughWholeOutputIdentity));
  const changed = structuredClone(r);
  changed.productionDirectRecoveryReference.fileWorker.sha256 = "1".repeat(64);
  await assert.rejects(requireTransferredOriginal(changed));
  for (const file of ["workers/mkv-transfer.worker.ts", "scripts/lib/mkv-protected-repeat-contract.mjs"])
    await assert.rejects(requireTransferredOriginal({ ...r, sourcePins: { ...r.sourcePins, [file]: "2".repeat(64) } }));
});
async function verifySmallSession(file, digest) {
  const bytes = await readFile(file);
  assert.equal(sha(bytes), digest);
  const report = JSON.parse(bytes), [arm] = report.arms;
  assert.ok(report.fixtureRuntimeRemoved && arm.ownedRuntimeRemoved && arm.serverCleanup.ownedRootAbsent);
  assert.equal(arm.browserCleanup.status, "owned-observed-pids-absent");
  assert.deepEqual(report.originalBefore, report.originalAfter);
  assert.deepEqual(arm.forbiddenRequests, []);
  assert.equal(report.publicAcceptance, false);
  assert.equal(report.browserServicesDisabled, false);
  assert.equal(report.peakLimitMiB, 250);
  assert.equal(report.cleanupLimitMiB, 96);
  assert.equal(arm.archive.file, file.replace(/\.json$/, "-production-direct-native.json.gz"));
  const packed = await readFile(arm.archive.file);
  assert.equal(sha(packed), arm.archive.sha256);
  const raw = gunzipSync(packed, { maxOutputLength: 8 * 1048576 });
  assert.equal(sha(raw), arm.archive.decodedSha256);
  const samples = JSON.parse(raw);
  assert.equal(arm.cases.length, 3);
  for (const c of arm.cases) {
    assert.equal(c.pageStart, arm.cases[0].pageStart);
    assert.ok(c.outputRemoved && c.validation.candidateGate.passed);
    assert.ok(c.validation.completeDecodedVideoAndPcmEqual && c.validation.completeEncodedStreamHashesEqual && c.validation.fullDecode);
    assert.equal(c.metrics.outputBytes, 11894121);
    assert.equal(c.validation.outputSha256, report.currentCoreLoopReference.outputSha256);
    assert.equal(c.metrics.mkvOutputTransfer.slotWorker.returned, 14);
    assert.equal(c.memory.unavailableSamples, 0);
    assert.ok(c.cleanupAboveIdleMiB <= 96);
    assert.deepEqual(summarizeProtectedWindow(samples, c.conversionWindow, arm.blank.privateBytes), c.memory);
    assert.equal((c.cleanupStable.privateBytes - arm.loaded.privateBytes) / 1048576, c.cleanupAboveIdleMiB);
  }
  return report;
}

test("three same-tab saves: distinguish unresponsive control targets from verified worker closure", async () => {
  const before = await verifySmallSession("evidence/2026-12-21T01-33-53-745Z-mkv-transfer-lifetime.json",
    "03d905734c6b1fe01368ba43f0c62470a23e1d8670aa3078403294da08f17b3a");
  const after = await verifySmallSession("evidence/2026-12-21T01-38-02-557Z-mkv-transfer-lifetime.json",
    "5c0af24237dffaf5819603e60c2a343bc9fe15cf82f032246c11c99a5befc933");
  assert.equal(before.fixture.sha256, after.fixture.sha256);
  assert.deepEqual(before.currentCoreLoopReference, after.currentCoreLoopReference);
  assert.deepEqual(Object.keys(before.sourcePins).filter(k => before.sourcePins[k] !== after.sourcePins[k]), ["workers/conversion.worker.ts"]);
  const control = before.arms[0].workerLifetimes, candidate = after.arms[0].workerLifetimes;
  const retired = rows => rows.filter(w => w.closed !== null).length;
  for (const key of ["playwright", "targets"]) {
    assert.equal(control[key].length, 10);
    assert.equal(retired(control[key]), 7);
    assert.equal(candidate[key].length, 10);
    assert.equal(retired(candidate[key]), 9);
  }
  const last = control.phases.at(-1).realms;
  assert.deepEqual(last.filter(t => t.role === "conversion" && !t.available).map(t => t.usedJSHeapBytes), [null, null]);
  assert.ok(!candidate.overflow && candidate.stopped && candidate.diagnosticOnly && !candidate.forcedGc);
  const cleanups = candidate.phases.filter(p => p.phase.endsWith("-cleanup"));
  assert.equal(cleanups.length, 3);
  for (const [i, p] of cleanups.entries()) {
    const workers = p.realms.filter(t => t.type === "worker");
    assert.equal(workers.length, 1);
    assert.equal(workers[0].role, "conversion");
    assert.equal(workers[0].worker, 4 + 3 * i);
    assert.ok(workers[0].available);
    assert.deepEqual(p.readers, [4 + 3 * i]);
  }
});

test("on-demand restart: same-tab saves start with one converter, finish with the page alone", async () => {
  const report = await verifySmallSession("evidence/2026-12-21T04-10-07-565Z-mkv-transfer-lifetime.json",
    "885f532143ca45a8eaf32819ef64bb3b465f0fda5cdd3d935b890c4c88eed932");
  const [a] = report.arms, w = a.workerLifetimes;
  assert.deepEqual(w.phases[0].readers, [1]);
  assert.deepEqual(a.cases.map(c => c.terminalWorker), ["standby","standby","standby"]);
  assert.deepEqual(a.cases.map(c => c.memory.validSamples), [2,3,2]);
  for (const key of ["targets","playwright"]) {
    assert.ok(!w.overflow && w.stopped && !w.forcedGc && !w.passive);
    assert.equal(w[key].length, 9);
    assert.ok(w[key].every(t => t.closed >= t.born));
    for (const role of ["conversion","media-source-inspection","mkv-transfer"])
      assert.equal(w[key].filter(t => t.role === role).length, 3);
  }
  const idle = w.phases.filter(p => p.phase.endsWith("-cleanup"));
  assert.equal(idle.length, 3);
  for (const p of idle) {
    assert.deepEqual(p.readers, []);
    assert.deepEqual(p.realms.map(r => [r.type,r.role,r.worker]), [["page","page",null]]);
  }
});

test("standby cancellation and disk rejection recover without reusing an old worker", async () => {
  const file = "evidence/2026-12-21T04-12-10-767Z-mkv-transfer-small.json";
  const bytes = await readFile(file), report = JSON.parse(bytes), [a] = report.arms;
  assert.equal(sha(bytes), "5a02d8b1587dedf5c74b5ff91b542b649880934f8ca12739db1db40d2cc9eb62");
  assert.ok(readPipelineMkvRecovery(bytes, report.candidateBuild, report.sourcePins,
    { file, sha256: sha(bytes) }, a.browser).pipelineChecked);
  assert.deepEqual(a.cases.filter(c => c.state === "complete").map(c => c.terminalWorker), Array(3).fill("standby"));
  assert.equal(a.cases[1].cancellationBefore.outputBytes, 18869895);
  assert.equal(a.cases[3].metrics.outputBytes, 0);
  const packed = await readFile(a.archive.file);
  assert.equal(sha(packed), a.archive.sha256);
  const samples = JSON.parse(gunzipSync(packed, { maxOutputLength: 8 * 1048576 }));
  const { start,end,cleanupAboveIdleMiB,...window } = a.memory;
  assert.deepEqual(summarizeProtectedWindow(samples,{start,end},a.blank.privateBytes), {start,end,...window});
  assert.deepEqual([window.validSamples,window.unavailableSamples,cleanupAboveIdleMiB],[280,1,22.85546875]);
});

test("new nested-writer recovery requires matching code, real retirement, acknowledgement and the correct route", async () => {
  const file = "evidence/2026-12-21T01-47-49-604Z-mkv-transfer-small.json";
  const bytes = await readFile(file), report = JSON.parse(bytes);
  const verify = (value, pins = report.sourcePins, filename = file) =>
    readPipelineMkvRecovery(value, report.candidateBuild, pins, { file: filename, sha256: sha(value) }, report.arms[0].browser);
  assert.equal(sha(bytes), "afb0b0057a4b7d38edb11b096773e3b9ef5293914204430c49a90773a1057b38");
  assert.deepEqual(verify(bytes).fileWorker, report.arms[0].fileWorker);
  assert.throws(() => verify(bytes, report.sourcePins, file.replace("transfer-small", "pipeline-small")));
  assert.throws(() => verify(bytes, { ...report.sourcePins, "workers/mkv-transfer.worker.ts": "0".repeat(64) }));
  for (const mutate of [
    a => a.fileWorkerEvents.closed--,
    a => { a.fileWorker.sha256 = "0".repeat(64); },
    a => { a.cases[1].metrics.mkvOutputTransfer.slotWorker.returned--; },
    a => { a.cases[3].metrics.mkvOutputTransfer.slotWorker.stopped = false; },
    a => { a.cases[4].destination.slotTransfer = false; },
  ]) {
    const altered = structuredClone(report);
    mutate(altered.arms[0]);
    assert.throws(() => verify(Buffer.from(JSON.stringify(altered))));
  }
});
