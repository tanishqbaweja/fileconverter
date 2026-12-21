import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import test from "node:test";
import { validateNativeBatch } from "../scripts/lib/persistent-chromium-memory.mjs";
import { deriveScalingRepeatWindow } from "../scripts/lib/mkv-large-scaling-repeat-report.mjs";

const read = file => readFile(new URL("../" + file, import.meta.url));
const sha = data => createHash("sha256").update(data).digest("hex");

for (const [file, hash, feed, accepted] of [
  ["evidence/2026-12-21T06-53-32-719Z-mkv-io-byob-minimum.json",
    "7f47fa756e0216fe4353f01b9f5995d2e8d2b396b403561cf41b39aea9ea5c73", false, true],
  ["evidence/2026-12-21T09-58-55-820Z-mkv-io-reader-worker.json",
    "86b3583ed5640f2be35886a4d58f996c167e859810861f2947f553ba5a7203e8", true, false],
]) test((feed ? "dedicated worker" : "native minimum reads") + ": compare the same bounded copy in both orders without a media claim", async () => {
  const bytes = await read(file);
  assert.equal(sha(bytes), hash);
  const r = JSON.parse(bytes);
  assert.equal(r.status, feed ? "completed-reader-ab-not-conversion-acceptance" : "completed-minimum-ab-not-conversion-acceptance");
  assert.ok(r.fixture.syntheticNonMedia && r.ownedRemoved);
  assert.deepEqual(r.failures, []);
  assert.equal(r.fixture.bytes, 268435456);
  assert.equal(r.fixture.batchIntervalMs, null);
  assert.deepEqual(r.arms.map(a => a.mode), feed ? ["minimum-first", "feed-first", "feed-second", "minimum-second"] :
    ["ordered-first", "minimum-first", "minimum-second", "ordered-second"]);
  if (feed) assert.match(r.readerSha256, /^[a-f0-9]{64}$/);
  assert.equal(new Set(r.arms.map(a => a.identity.pid + ":" + a.identity.createdAt)).size, 4);
  for (const a of r.arms) {
    assert.ok(a.host.safeToStart && a.ownedRemoved && a.blank.stable && a.loaded.stable && a.cleanup.stable);
    assert.equal(a.selection.contentPayloadsSent, 0);
    if (feed) {
      const paths = a.timing === "feed" ? ["/", "/worker.js", "/reader.js"] : ["/", "/worker.js"];
      assert.deepEqual(a.serverRequests, { paths, refused: 0 });
      assert.ok(a.routedPaths.length >= 2);
      assert.deepEqual(a.routedPaths, paths.slice(0, a.routedPaths.length));
    }
    assert.deepEqual(a.network, { static: feed ? a.routedPaths.length : 2, refused: 0 });
    assert.equal(a.deleted, 1);
    assert.deepEqual(a.physicalOutput, { bytes: r.fixture.bytes, sha256: r.fixture.sha256, independentlyReadAllBytes: true });
    const io = a.io;
    assert.deepEqual([io.diskReadBytes, io.diskWrittenBytes, io.maxReadBytes, io.maxWriteBytes, io.writeCalls, io.tagChecks],
      [r.fixture.bytes, r.fixture.bytes, 262144, 1048576, 256, 1024]);
    if (a.timing === "minimum") assert.equal(io.readCalls, 1024);
    if (a.timing === "feed") {
      const s = io.feedStats;
      assert.ok(s.complete && s.released && s.peak > 0 && s.peak <= 4 && s.peakQueue <= s.peak);
      assert.deepEqual([io.readCalls, s.sent, s.consumed, s.position, s.slots, s.capacity],
        [1024, 1024, r.fixture.bytes, r.fixture.bytes, 4, 262144]);
    }
    const packed = await read(a.archive.file);
    assert.equal(sha(packed), a.archive.sha256);
    const raw = gunzipSync(packed, { maxOutputLength: 16 * 1048576 });
    assert.equal(sha(raw), a.archive.rawSha256);
    const rows = JSON.parse(raw);
    assert.equal(rows.length, a.observer.sequence);
    assert.equal(a.observer.intervalMs, 50);
    for (let i = 0; i < rows.length; i += 128)
      validateNativeBatch({ samples: rows.slice(i, i + 128), overflow: false, observerCpuMs: a.observer.observerCpuMs },
        a.identity.pid, i);
    const w = deriveScalingRepeatWindow(rows, { start: io.start, end: io.end }, a.blank.privateBytes);
    assert.ok(w.validSamples >= 5 && w.unavailableSamples === 0 && w.incrementalPrivateMiB <= 250);
    assert.equal(w.incrementalPrivateMiB, a.memory.incrementalPrivateMiB);
    assert.equal(a.cleanupDriftMiB, (a.cleanup.privateBytes - a.loaded.privateBytes) / 1048576);
    assert.ok(a.cleanupDriftMiB <= 96);
  }
  const [first, minFirst, minSecond, second] = r.arms;
  const pair = (a,b) => ({ timeRatio: b.io.elapsedMs / a.io.elapsedMs, readWaitRatio: b.io.readWaitMs / a.io.readWaitMs,
    callsSaved: a.io.readCalls - b.io.readCalls, peakChangeMiB: b.memory.incrementalPrivateMiB - a.memory.incrementalPrivateMiB });
  assert.deepEqual(r.matched, [pair(first, minFirst), pair(second, minSecond)]);
  assert.equal(r.promising, r.matched.every(p => p.timeRatio <= 0.95 && p.readWaitRatio < 1 && (feed ? p.callsSaved === 0 : p.callsSaved > 0)) &&
    Math.max(minFirst.memory.incrementalPrivateMiB, minSecond.memory.incrementalPrivateMiB) <=
    Math.max(first.memory.incrementalPrivateMiB, second.memory.incrementalPrivateMiB));
  assert.equal(r.promising, accepted);
});
