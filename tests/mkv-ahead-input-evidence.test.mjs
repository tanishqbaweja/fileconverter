import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { readArchivedGitSource } from "./helpers/archived-git-source.mjs";

const mib = 1048576;
const read = file => readFile(new URL(`../${file}`, import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

test("one-slot read-ahead performs the same physical copies but loses both matched timings", async () => {
  const receipt = await read("evidence/2026-12-12T00-37-53-342Z-mkv-io-read-ahead-ab.json");
  assert.equal(sha(receipt), "622385053bcc316b11a36bc2951f718594be0cf79136eda5cab67364a7d798db");
  const r = JSON.parse(receipt);
  assert.equal(r.executedHead, "dc254c4025736a3db41555ef77e5f569919a4950");
  for (const file of ["workers/mkv-ahead-input.ts", "scripts/lib/mkv-io-control.worker.ts", "scripts/check-mkv-io-allocation-controls.mjs",
    "workers/mkv-corrected-direct-output.ts", "workers/random-access-destination.ts"]) readArchivedGitSource(r.executedHead, file, r.sourcePins[file]);
  assert.equal(r.status, "completed-read-ahead-ab-not-conversion-acceptance");
  assert.deepEqual(r.failures, []);
  assert.equal(r.browser.version, "159.1.101.63");
  assert.deepEqual([r.unchangedLimitMiB, r.cleanupLimitMiB], [250, 96]);
  assert.ok(r.ownedRemoved && r.fixture.syntheticNonMedia);
  assert.equal(r.fixture.bytes, 256 * mib);
  assert.equal(r.fixture.batchIntervalMs, null);
  assert.deepEqual(r.arms.map(arm => arm.mode), ["ordered-first", "ahead-first", "ahead-second", "ordered-second"]);
  assert.equal(new Set(r.arms.map(arm => `${arm.identity.pid}:${arm.identity.createdAt}`)).size, 4);
  assert.deepEqual(r.arms.map(arm => [arm.memory.valid, arm.memory.unavailable, arm.io.readAhead?.reads ?? arm.io.readCalls]),
    [[16, 0, 1035], [21, 0, 1155], [20, 0, 1157], [21, 0, 1033]]);
  for (const arm of r.arms) {
    assert.equal(arm.state, "completed-io-control");
    assert.ok(arm.ownedRemoved && arm.blank.stable && arm.loaded.stable && arm.cleanup.stable);
    assert.equal(arm.selection.contentPayloadsSent, 0);
    assert.deepEqual(arm.network, { static: 2, refused: 0 });
    assert.equal(arm.deleted, 1);
    assert.deepEqual(arm.physicalOutput, { bytes: r.fixture.bytes, sha256: r.fixture.sha256, independentlyReadAllBytes: true });
    assert.deepEqual([arm.io.diskReadBytes, arm.io.diskWrittenBytes, arm.io.maxReadBytes, arm.io.maxWriteBytes, arm.io.writeCalls],
      [r.fixture.bytes, r.fixture.bytes, 262144, mib, 256]);
    if (arm.timing === "ahead") {
      const a = arm.io.readAhead;
      assert.deepEqual([a.maximumBufferBytes, a.allocations, a.opened, a.released, a.peakPendingReads, a.discardedBytes], [262144, 1, 1, 1, 1, 0]);
      assert.equal(a.fulfilledBytes, a.deliveredBytes);
      assert.equal(a.deliveredBytes, r.fixture.bytes);
      assert.equal(a.aheadReads, a.aheadHits);
    } else assert.equal(arm.io.readAhead, null);
    const packed = await read(arm.archive.file);
    assert.equal(sha(packed), arm.archive.sha256);
    const raw = gunzipSync(packed, { maxOutputLength: 8 * mib });
    assert.equal(sha(raw), arm.archive.rawSha256);
    const samples = JSON.parse(raw);
    assert.equal(samples.length, arm.archive.sampleCount);
    const active = samples.filter(row => Date.parse(row.timestamp) >= arm.io.start && Date.parse(row.timestamp) <= arm.io.end);
    assert.ok(active.every(row => row.privateBytes !== null && row.processes.reduce((n, p) => n + p.privateBytes, 0) === row.privateBytes));
    assert.equal(active.length, arm.memory.valid);
    const peak = active.reduce((a, b) => a.privateBytes >= b.privateBytes ? a : b);
    assert.deepEqual(peak, arm.memory.peak);
    assert.equal((peak.privateBytes - arm.blank.privateBytes) / mib, arm.memory.incrementalPrivateMiB);
    assert.ok(arm.memory.incrementalPrivateMiB <= r.unchangedLimitMiB);
    assert.equal((arm.cleanup.privateBytes - arm.loaded.privateBytes) / mib, arm.cleanupDriftMiB);
    assert.ok(arm.cleanupDriftMiB <= r.cleanupLimitMiB);
    assert.equal(arm.browserCleanup.status, "owned-observed-pids-absent");
    assert.equal(arm.browserCleanup.rootKillAttempted, false);
  }
  for (const [[baseline, candidate], summary] of [[[0, 1], r.matched[0]], [[3, 2], r.matched[1]]]) {
    const a = r.arms[baseline], b = r.arms[candidate];
    assert.deepEqual(summary, { orderedMilliseconds: a.io.elapsedMs, aheadMilliseconds: b.io.elapsedMs,
      aheadPeakDeltaMiB: b.memory.incrementalPrivateMiB - a.memory.incrementalPrivateMiB,
      aheadCleanupDeltaMiB: b.cleanupDriftMiB - a.cleanupDriftMiB });
    assert.ok(summary.aheadMilliseconds > summary.orderedMilliseconds);
  }
  assert.deepEqual(r.matched.map(pair => pair.aheadPeakDeltaMiB), [31.44921875, -64.16015625]);
});
