import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { sameChromiumBirth } from "../scripts/lib/replay-chromium-burst-role.mjs";
import { currentBraveMkvProductionRecovery, readCurrentBraveMkvProductionRecovery } from "../scripts/lib/mkv-current-production-recovery.mjs";

const read = file => readFile(new URL(`../${file}`, import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

test("matched progress-only diagnostic preserved the displayed values and isolated all 32 form renders", async () => {
  const raw = await read("evidence/2026-12-10T21-35-50-593Z-progress-render-isolation.json");
  assert.equal(sha(raw), "35a7007c60e5e3db26fa546ca3fc8e7bb1eae67a07c3d6045e66ede9b8bbaf76");
  const r = JSON.parse(raw), [control, candidate] = r.arms;
  assert.equal(r.status, "passed-progress-render-isolation-not-conversion-acceptance");
  assert.ok(r.candidateBuildPassed && r.ownedRuntimeRemoved);
  assert.notEqual(control.page.sha256, candidate.page.sha256);
  for (const arm of r.arms) {
    assert.equal(arm.sequence.startsHeld, 1); assert.equal(arm.sequence.profileId, "mkv-to-mp4");
    assert.equal(arm.sequence.rootCommits, arm.sequence.identified);
    assert.equal(arm.sequence.checks.length, 32); assert.equal(arm.forbiddenRequests, 0);
    assert.equal(arm.chromeCleanup.status, "owned-identity-absent");
    assert.ok(arm.serverCleanup.ownedRootAbsent && arm.ownedRuntimeRemoved);
  }
  assert.equal(control.sequence.converterRenders, 32); assert.equal(candidate.sequence.converterRenders, 0);
  assert.deepEqual(candidate.sequence.checks, control.sequence.checks);
  assert.deepEqual(candidate.sequence.checks.at(-1), ["Diagnostic sample 32", "50%", "32 KiB", 32768]);
});

test("real Brave recovery for that display candidate succeeded functionally but still failed the unchanged cap", async () => {
  const [raw, control, render] = await Promise.all([read("evidence/2026-12-10T21-36-56-051Z-mkv-hevc-header-core-production-static-small.json"),
    read(currentBraveMkvProductionRecovery.file), read("evidence/2026-12-10T21-35-50-593Z-progress-render-isolation.json")]);
  assert.equal(sha(raw), "cae5ba21de9a82ea57cb93b3090a670f311f398065acb3c34fb60870fe424bed");
  const r = JSON.parse(raw), [arm] = r.arms, old = JSON.parse(control), diagnostic = JSON.parse(render);
  assert.equal(r.browserId, "brave"); assert.equal(r.browserServicesDisabled, false);
  assert.equal(r.status, "failed-not-acceptance"); assert.equal(r.publicAcceptance, false);
  assert.equal(arm.productionPageBinding.sha256, diagnostic.arms[1].page.sha256);
  assert.equal(arm.releaseWorker.sha256, old.arms[0].releaseWorker.sha256);
  assert.equal(arm.mediaInspection.sha256, old.arms[0].mediaInspection.sha256);
  assert.deepEqual(r.candidateBuild, old.candidateBuild);
  assert.deepEqual(arm.cases.map(row => row.state), ["complete", "cancelled", "complete", "error", "complete"]);
  assert.ok(arm.cases.every(row => row.outputRemoved));
  const done = arm.cases.filter(row => row.state === "complete");
  assert.ok(done.every(row => row.validation.candidateGate.passed));
  assert.deepEqual(done.map(row => row.validation.outputSha256), Array(3).fill(old.arms[0].cases[0].validation.outputSha256));
  assert.throws(() => readCurrentBraveMkvProductionRecovery(raw, r.candidateBuild, r.sourcePins, arm.browser));

  const packed = await read(arm.archive.file);
  assert.equal(sha(packed), arm.archive.sha256); assert.equal(packed.byteLength, arm.archive.bytes);
  const native = gunzipSync(packed, { maxOutputLength: 16 * 1048576 }); assert.equal(sha(native), arm.archive.decodedSha256);
  const rows = JSON.parse(native);
  const active = rows.filter(row => Date.parse(row.timestamp) >= arm.memory.start && Date.parse(row.timestamp) <= arm.memory.end);
  assert.equal(active.length, 180); assert.equal(rows.length, 352);
  for (const row of active) assert.equal(row.processes.reduce((sum, p) => sum + p.privateBytes, 0), row.privateBytes);
  const peak = active.reduce((a, b) => a.privateBytes >= b.privateBytes ? a : b);
  assert.deepEqual(peak, arm.memory.peak);
  assert.equal((peak.privateBytes - arm.blank.privateBytes) / 1048576, 271.67578125);
  assert.equal(arm.memory.cleanupAboveIdleMiB, null);
  assert.equal(arm.budgetFailureRoleDiagnostic.roles.length, 1);
  const [witness] = arm.budgetFailureRoleDiagnostic.roles;
  assert.equal(witness.result.status, "same-owned-root-and-child-birth-role-observed");
  assert.equal(witness.result.type, "renderer");
  assert.equal(peak.processes.find(p => sameChromiumBirth(p, witness.nativeBirth)).privateBytes / 1048576, 176.49609375);
  assert.ok(r.fixtureRuntimeRemoved && arm.ownedRuntimeRemoved && arm.serverCleanup.ownedRootAbsent);
  assert.equal(arm.browserCleanup.observedPids.length, 25); assert.equal(arm.browserCleanup.rootKillAttempted, false);
  assert.deepEqual(arm.forbiddenRequests, []); assert.deepEqual(r.originalAfter, r.originalBefore);
});
