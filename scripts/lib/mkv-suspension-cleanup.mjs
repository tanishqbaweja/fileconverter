import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { privateMkvHeaderPackageLayout } from "../verify-mkv-hevc-header-reproduction.mjs";

const mib = 1048576;
export const suspensionCleanupReference = Object.freeze({
  file: "evidence/2026-12-11T06-07-34-734Z-mkv-hevc-header-core-production-static-suspension-ab.json",
  sha256: "989c53d3d04aa1925d195e548ff01faeadbb5bc909bd7f7107d9cd3ae7ef1714",
});

export function readMkvSuspensionCleanupReference(bytes, { fixture, job, artifacts }) {
  assert.equal(createHash("sha256").update(bytes).digest("hex"), suspensionCleanupReference.sha256);
  const prior = JSON.parse(bytes);
  assert.equal(prior.status, "failed-not-acceptance");
  assert.equal(prior.fixture.sha256, fixture.sha256);
  assert.equal(prior.fixture.bytes, fixture.bytes);
  assert.equal(prior.publicAcceptance, false);
  assert.deepEqual(prior.experimentalSuspensionCandidate.actualBuild.job, job);
  const [control, , candidate] = prior.arms;
  assert.equal(candidate.suspensionMode, "jspi");
  assert.ok(candidate.memory.cleanupAboveIdleMiB > 96 && candidate.ownedRuntimeRemoved);
  const [oracle] = control.cases, [failedCleanup] = candidate.cases;
  assert.equal(oracle.validation.completeDecodedVideoAndPcmEqual, true);
  assert.equal(oracle.validation.candidateGate.passed, true);
  assert.equal(failedCleanup.validation.candidateGate.passed, true);
  assert.equal(failedCleanup.validation.outputSha256, oracle.validation.outputSha256);
  assert.equal(failedCleanup.metrics.outputBytes, oracle.metrics.outputBytes);
  for (const [name, relative] of Object.entries(privateMkvHeaderPackageLayout())) {
    const served = candidate.staticPackage.assets.find(asset => asset.relative === relative);
    assert.ok(served && served.sha256 === artifacts[name].sha256 && served.bytes === artifacts[name].bytes);
  }
  return { ...suspensionCleanupReference,
    pageSha256: candidate.productionPageBinding.sha256, workerSha256: candidate.releaseWorker.sha256,
    inspectorSha256: candidate.mediaInspection.sha256,
    output: { outputSha256: oracle.validation.outputSha256, outputBytes: oracle.metrics.outputBytes } };
}

// Run only after the original native stop window is frozen. These user-level
// actions may prompt browser reclamation and must never repair a failed gate.
export async function captureMkvCleanupPhases({ initial, cutoff, loaded, measure, clearInput, navigateAway, now = Date.now }) {
  assert.ok(initial.stable && loaded.stable && Number.isSafeInteger(cutoff));
  assert.ok(Date.parse(initial.lastTimestamp) <= cutoff);
  const entries = [];
  for (const [phase, action] of [["idle-hold", null], ["remove-selection", clearInput], ["navigate-away", navigateAway]]) {
    const started = now();
    assert.ok(started >= cutoff && started >= (entries.at(-1)?.finished ?? cutoff));
    await action?.();
    const stable = await measure();
    const finished = now();
    assert.ok(stable.stable && Number.isSafeInteger(stable.privateBytes) && stable.privateBytes > 0);
    const lastSample = Date.parse(stable.lastTimestamp);
    assert.ok(lastSample >= started && lastSample > Date.parse((entries.at(-1)?.stable ?? initial).lastTimestamp) && lastSample <= finished);
    entries.push({ phase, started, finished, stable, aboveLoadedIdleMiB: (stable.privateBytes - loaded.privateBytes) / mib });
  }
  return { diagnosticOnly: true, nativeAcceptanceCutoffUnchanged: cutoff, baselineUnchanged: true,
    initialAboveLoadedIdleMiB: (initial.privateBytes - loaded.privateBytes) / mib, entries };
}
