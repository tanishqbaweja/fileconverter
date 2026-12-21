import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { summarizeProtectedWindow } from "../scripts/lib/mkv-protected-repeat-contract.mjs";

const sha = b => createHash("sha256").update(b).digest("hex");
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
