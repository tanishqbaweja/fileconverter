import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { summarizeProtectedWindow } from "../scripts/lib/mkv-protected-repeat-contract.mjs";
import { mkvInputWindowAbOrder, summarizeMkvInputWindowAb } from "../scripts/lib/mkv-suspension-ab.mjs";

const file = "evidence/2026-12-11T06-39-30-341Z-mkv-hevc-header-core-production-static-suspension-input-window-ab.json";
const read = path => readFileSync(new URL("../" + path, import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

test("bounded physical windows preserve all output bytes but do not improve both peak memory or speed", () => {
  const bytes = read(file);
  assert.equal(sha(bytes), "d8f310389ed3b003c8f279853f348047b1e738f0c8e300cab6475a2ed3d4d337");
  const r = JSON.parse(bytes);
  assert.equal(r.executedHead, "ec25b8ee07a25528aeec8b64f78f91627e0164ee");
  assert.equal(r.status, "completed-private-brave-input-window-ab-not-scale-or-public-acceptance");
  assert.equal(r.publicAcceptance, false);
  assert.equal(r.peakLimitMiB, 250);
  assert.equal(r.cleanupLimitMiB, 96);
  assert.deepEqual(r.originalAfter, r.originalBefore);
  assert.ok(r.fixtureRuntimeRemoved && r.toolDownloadRemoved);
  assert.deepEqual(r.arms.map(a => a.inputWindowMode), mkvInputWindowAbOrder);
  assert.equal(new Set(r.arms.map(a => a.identity.createdAt + ":" + a.identity.pid)).size, 4);
  const result = summarizeMkvInputWindowAb(r.arms, r.fixture, r.inputWindowAb.outputOracle);
  assert.deepEqual(result, r.inputWindowAb.result);
  assert.equal(result.comparable, true);
  assert.equal(result.candidateFasterByAtLeast5PercentInBothPairs, false);
  assert.equal(result.candidateNoMoreThan5PercentSlowerInBothPairs, false);
  assert.equal(result.candidateLowerMemoryInBothPairs, false);
  assert.deepEqual(result.pairs.map(p => p.incrementalPrivateDeltaMiB), [21.9140625, 17.03125]);
  assert.deepEqual(result.pairs.map(p => p.cleanupDeltaMiB), [-11.8125, -0.0390625]);

  for (const arm of r.arms) {
    assert.deepEqual(arm.forbiddenRequests, []);
    assert.ok(arm.ownedRuntimeRemoved);
    assert.equal(arm.browserCleanup.status, "owned-observed-pids-absent");
    assert.equal(arm.browserCleanup.rootKillAttempted, false);
    const [job] = arm.cases, windowed = arm.inputWindowMode === "window";
    assert.equal(job.validation.outputSha256, r.inputWindowAb.outputOracle.outputSha256);
    assert.equal(job.metrics.outputBytes, 142687663);
    assert.equal(job.metrics.peakWasmMemoryBytes, 25165824);
    assert.equal(job.metrics.peakPendingOperations, 1);
    assert.ok(job.outputRemoved);
    assert.equal(job.destination.inputWindow, windowed ? true : undefined);
    assert.equal(job.metrics.mkvInputLifecycle.opened, windowed ? 18 : 1);
    assert.equal(job.metrics.mkvInputLifecycle.released, windowed ? 18 : 1);
    const packed = read(arm.archive.file);
    assert.equal(sha(packed), arm.archive.sha256);
    const raw = gunzipSync(packed, { maxOutputLength: 8 * 1048576 });
    assert.equal(sha(raw), arm.archive.decodedSha256);
    const { start, end } = job.conversionMemory;
    assert.deepEqual(summarizeProtectedWindow(JSON.parse(raw), { start, end }, arm.blank.privateBytes), job.conversionMemory);
  }
});
