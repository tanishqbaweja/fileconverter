import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { replayMkvInputLifecycle } from "../scripts/lib/mkv-input-lifecycle-replay.mjs";
import { readCurrentBraveMkvProductionRecovery } from "../scripts/lib/mkv-current-production-recovery.mjs";

const base = "evidence/2026-12-10T21-59-12-579Z-mkv-hevc-header-core-production-static-small";
const read = file => readFile(new URL(`../${file}`, import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

test("genuine Brave MKV jobs release the source before terminal output and preserve exact output, cancellation and write error", async () => {
  const bytes = await read(`${base}.json`);
  assert.equal(sha(bytes), "e726c4f9164685055f082fe5e639bec8cf02b71ff85b418a56cb5317c9284e7d");
  const report = JSON.parse(bytes), [a] = report.arms;
  assert.equal(report.status, "passed-brave-input-lifecycle-diagnostic-not-scale-acceptance");
  assert.equal(report.browserId, "brave"); assert.equal(report.diagnosticOnly, true);
  assert.equal(report.publicAcceptance, false); assert.equal(report.browserServicesDisabled, false);
  assert.equal(report.peakLimitMiB, 250); assert.equal(report.cleanupLimitMiB, 96);
  assert.deepEqual(a.cases.map(row => row.state), ["complete", "cancelled", "complete", "error", "complete"]);
  for (const row of a.cases) {
    const life = row.metrics.mkvInputLifecycle;
    assert.deepEqual([life.opened, life.released, life.releaseFailures], [1, 1, 0]);
    assert.ok(life.nativeReadyAt <= life.nativeSettledAt && life.nativeSettledAt <= life.inputFinalizedAt);
    assert.ok(life.inputFinalizedAt <= row.inputLifecycleWindow.terminalObservedAt);
    assert.equal(row.outputRemoved, true);
    if (row.state === "complete") {
      assert.equal(row.metrics.outputBytes, 11894121);
      assert.equal(row.validation.candidateGate.passed, true);
      assert.equal(row.validation.outputSha256, "19adadcc74ba2a2acde01de262303ba2dcc43035de371999160c115eb7d750e9");
    }
  }
  assert.ok(a.cases[1].cancellationBefore.outputBytes >= 65536);
  assert.match(a.cases[3].error, /destination rejected a bounded write/);
  assert.deepEqual(a.forbiddenRequests, []); assert.deepEqual(report.originalAfter, report.originalBefore);
  assert.ok(a.ownedRuntimeRemoved && a.serverCleanup.ownedRootAbsent && report.fixtureRuntimeRemoved);
  assert.equal(a.browserCleanup.observedPids.length, 21); assert.equal(a.browserCleanup.rootKillAttempted, false);
  assert.throws(() => readCurrentBraveMkvProductionRecovery(bytes, report.candidateBuild, report.sourcePins, a.browser));
});

test("native-window peak retains every process, while a boundary-crossing sample is not assigned a phase", async () => {
  const rawReport = JSON.parse(await read(`${base}.json`)), [a] = rawReport.arms;
  const evidence = await read(`${base}-input-lifecycle-replay.json`);
  assert.equal(sha(evidence), "f35d6867d279fa51b7c7cd24da57df10dd4e0e33b6873132a62608a1b59e2063");
  const packed = await read(a.archive.file); assert.equal(sha(packed), a.archive.sha256);
  const raw = gunzipSync(packed, { maxOutputLength: 16 * 1048576 }); assert.equal(sha(raw), a.archive.decodedSha256);
  const rows = JSON.parse(raw), analysis = replayMkvInputLifecycle(a, rows);
  assert.deepEqual(analysis, JSON.parse(evidence).summary);
  assert.deepEqual(analysis.workerTargets, { observed: 8, closed: 8 });
  assert.equal(analysis.wholeTree.incrementalPrivateMiB, 217.49609375);
  assert.equal(a.memory.cleanupAboveIdleMiB, 75.796875);
  assert.equal(analysis.wholeTree.peakPhase, "native"); assert.equal(analysis.wholeTree.peakJob, 5);
  assert.equal(analysis.wholeTree.observedWorkerTargetsOpenAtPeak, 1);
  assert.equal(analysis.wholeTree.peakRenderers.at(-1).privateMiB, 157.05859375);
  assert.ok(analysis.jobs.every(row => row.phases.find(phase => phase.phase === "reader-release").peakIncrementalPrivateMiB === null));
  const boundary = structuredClone(a);
  boundary.cases[4].metrics.mkvInputLifecycle.nativeSettledAt = Date.parse(a.memory.peak.timestamp) + 1;
  const changed = replayMkvInputLifecycle(boundary, rows);
  assert.equal(changed.wholeTree.peakPhase, null);
  assert.equal(changed.wholeTree.incrementalPrivateMiB, analysis.wholeTree.incrementalPrivateMiB);
});
