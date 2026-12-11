import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";

const base = "evidence/2026-12-11T05-45-46-665Z-mkv-hevc-header-core-production-static-small";
const read = file => readFile(new URL(`../${file}`, import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const bytes = await read(`${base}.json`);
const report = JSON.parse(bytes), [arm] = report.arms;

test("the exact Brave JSPI run preserves worker and validator identity while serving only the verified candidate", async () => {
  assert.equal(sha(bytes), "99f4e56dfdaf19fc25c9255accb374cfdf675b2d3a17c03add1991118e29f792");
  const hosted = JSON.parse(await read("evidence/2026-12-11-mkv-jspi-native-build.json")), build = hosted.verifiedBuild;
  const control = JSON.parse(await read("evidence/2026-12-10T21-59-12-579Z-mkv-hevc-header-core-production-static-small.json"));
  assert.equal(hosted.failedPreparation.artifactCount, 0); assert.equal(build.asyncifyControlArtifactsVerifiedByteForByte, 10);
  assert.equal(build.asyncifyWasmBytes - build.jspiWasmBytes, 459612);
  assert.equal(report.status, "passed-private-brave-jspi-small-not-scale-or-public-acceptance");
  assert.equal(report.browserId, "brave"); assert.equal(report.diagnosticOnly, true);
  for (const key of ["publicAcceptance", "browserServicesDisabled", "nativeConversionUsed", "speedGainProven"]) assert.equal(report[key], false);
  const experiment = report.experimentalSuspensionCandidate;
  assert.equal(experiment.modifiedPublishedAssets, false);
  assert.deepEqual(experiment.hostedArchive, { artifactId: build.artifact.id, sha256: build.artifact.sha256, bytes: build.artifact.bytes, workflowId: build.workflowId });
  assert.equal(experiment.actualBuild.job.GITHUB_SHA, build.head);
  assert.deepEqual(arm.staticPackage.experimentalBuild, experiment.actualBuild.job);
  assert.equal(arm.staticPackage.browserResponseBodiesOverridden, 0);
  assert.equal(arm.staticPackage.assets.find(asset => asset.relative.endsWith(".wasm")).sha256, build.jspiWasmSha256);
  assert.equal(arm.staticPackage.assets.find(asset => asset.relative.endsWith(".mjs")).sha256, build.jspiLoaderSha256);
  assert.equal(arm.releaseWorker.sha256, control.arms[0].releaseWorker.sha256);
  assert.equal(arm.productionPageBinding.sha256, control.arms[0].productionPageBinding.sha256);
  assert.equal(arm.mediaInspection.sha256, control.arms[0].mediaInspection.sha256);
  assert.deepEqual(report.candidateBuild, control.candidateBuild); // Asyncify content oracle only
  assert.deepEqual(arm.cases.map(c => c.state), ["complete", "cancelled", "complete", "error", "complete"]);
  assert.equal(arm.cases[1].cancellationBefore.outputBytes, 7995819);
  assert.match(arm.cases[3].error, /destination rejected a bounded write/);
  for (const row of arm.cases) {
    assert.ok(row.outputRemoved);
    assert.deepEqual([row.metrics.mkvInputLifecycle.opened, row.metrics.mkvInputLifecycle.released, row.metrics.mkvInputLifecycle.releaseFailures], [1, 1, 0]);
    if (row.state === "complete") {
      assert.equal(row.metrics.outputBytes, 11894121);
      assert.equal(row.validation.candidateGate.passed, true);
      assert.equal(row.validation.outputSha256, "19adadcc74ba2a2acde01de262303ba2dcc43035de371999160c115eb7d750e9");
    }
  }
});

test("JSPI headless evidence replays the original baseline and complete tree without claiming a comparison", async () => {
  assert.equal(report.peakLimitMiB, 250); assert.equal(report.cleanupLimitMiB, 96);
  assert.deepEqual(report.originalAfter, report.originalBefore);
  assert.ok(report.fixtureRuntimeRemoved && report.toolDownloadRemoved && arm.ownedRuntimeRemoved && arm.serverCleanup.ownedRootAbsent);
  assert.deepEqual(arm.forbiddenRequests, []);
  assert.equal(arm.browserCleanup.status, "owned-observed-pids-absent");
  assert.equal(arm.browserCleanup.rootKillAttempted, false); assert.equal(arm.browserCleanup.observedPids.length, 40);
  const packed = await read(arm.archive.file); assert.equal(sha(packed), arm.archive.sha256); assert.equal(packed.length, arm.archive.bytes);
  const raw = gunzipSync(packed, { maxOutputLength: 16 * 1048576 }); assert.equal(sha(raw), arm.archive.decodedSha256);
  const selected = JSON.parse(raw).filter(row => Date.parse(row.timestamp) >= arm.memory.start && Date.parse(row.timestamp) <= arm.memory.end);
  assert.equal(selected.length, 318); assert.equal(arm.memory.validSamples, 318); assert.equal(arm.memory.unavailableSamples, 0);
  for (const row of selected) assert.equal(row.processes.reduce((n, p) => n + p.privateBytes, 0), row.privateBytes);
  const peak = selected.reduce((x, y) => x.privateBytes >= y.privateBytes ? x : y);
  assert.deepEqual(peak, arm.memory.peak);
  assert.equal((peak.privateBytes - arm.blank.privateBytes) / 1048576, 210.64453125);
  assert.equal((arm.cleanupStable.privateBytes - arm.loaded.privateBytes) / 1048576, 56.88671875);
});
