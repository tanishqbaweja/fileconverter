import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createMediaTimelineObserver, describeMediaProgress } from "../lib/media-progress.ts";

test("a nonzero container timestamp is not a read count or progress from the start of the file", () => {
  const metrics = { elapsedMs: 4000, inputBytes: 140, mediaReadBytes: 140 };
  const observe = createMediaTimelineObserver(metrics);
  observe(90_000_000, 20_000_000);
  assert.deepEqual(describeMediaProgress(metrics, false), { percent: null, estimatedRemainingMs: null });
  observe(95_000_000, 20_000_000);
  assert.equal(metrics.mediaProcessedUs, 5_000_000);
  assert.deepEqual(describeMediaProgress(metrics, false), { percent: 25, estimatedRemainingMs: 12_000 });
  observe(93_000_000, 20_000_000); // reordered/interleaved packet
  observe(89_500_000, 20_000_000); // earlier packet after a seek
  assert.equal(metrics.mediaProcessedUs, 5_000_000);
  assert.equal(metrics.inputBytes, 140);
  assert.equal(metrics.mediaReadBytes, 140);
});

test("a missing or contradictory native clock does not leak a numeric progress or ETA", () => {
  const metrics = { elapsedMs: 1000 };
  const observe = createMediaTimelineObserver(metrics);
  for (const [time, duration] of [[0, 0], [0, -1], [NaN, 900], [0, Infinity], [-9223372036854775808, 900]]) observe(time, duration);
  assert.equal(metrics.mediaDurationUs, undefined);
  observe(-100, 1000);
  observe(400, 1000);
  assert.equal(describeMediaProgress(metrics, false).percent, 50);
  observe(500, 2000);
  observe(900, 2000);
  assert.deepEqual(describeMediaProgress(metrics, false), { percent: null, estimatedRemainingMs: null });
  assert.deepEqual(describeMediaProgress(metrics, true), { percent: 100, estimatedRemainingMs: 0 });
});

test("even at the last media timestamp, 100% is reserved for a committed output", () => {
  const metrics = { elapsedMs: 1000 };
  const observe = createMediaTimelineObserver(metrics);
  observe(0, 1_000_000);
  observe(1_100_000, 1_000_000);
  assert.deepEqual(describeMediaProgress(metrics, false), { percent: 99, estimatedRemainingMs: null });
  assert.deepEqual(describeMediaProgress(metrics, true), { percent: 100, estimatedRemainingMs: 0 });
});

test("the production AVIO bridge counts only returned bytes and does not convert packet time to input bytes", async () => {
  const code = await readFile(new URL("../workers/media-remux.ts", import.meta.url), "utf8");
  assert.match(code, /totalReadBytes \+= bytes;\s+metrics\.mediaReadBytes = totalReadBytes;/);
  assert.match(code, /recordRead\(bytes\.byteLength\);\s+return bytes\.byteLength/);
  assert.match(code, /recordRead\(value\.byteLength\)/);
  const report = code.split("    progress(progress) {")[1].split("\n    },")[0];
  assert.match(report, /observeTimeline\(progress\.mediaTimeUs, progress\.durationUs\)/);
  assert.doesNotMatch(report, /inputBytes|mediaReadBytes|inputPosition|file\.size/);
});
