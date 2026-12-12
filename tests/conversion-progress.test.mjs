import assert from "node:assert/strict";
import test from "node:test";
import { describeJobProgress } from "../lib/conversion-progress.ts";

const show = (metrics, rest = {}) => describeJobProgress({ metrics, state: "running", kind: "bytes",
  sourceBytes: 1000, savedFiles: 0, totalFiles: 1, ...rest });

test("100% requires real completion; neither EOF nor a rounded near-end batch can impersonate it", () => {
  assert.equal(show({ inputBytes: 999, elapsedMs: 10000 }).percent, 99);
  assert.equal(show({ inputBytes: 1000, elapsedMs: 10000 }).estimatedRemainingMs, null);
  assert.equal(show({ inputBytes: 1000, elapsedMs: 10000 }, { savedFiles: 39, totalFiles: 40 }).percent, 99);
  assert.equal(show({ inputBytes: 1000, elapsedMs: 10000 }, { state: "complete" }).percent, 100);
  assert.equal(show({ inputBytes: 500, elapsedMs: 10000 }, { state: "cancelled" }).estimatedRemainingMs, null);
  assert.equal(show({ inputBytes: 500, elapsedMs: 10000 }, { state: "error" }).estimatedRemainingMs, null);
  assert.equal(show({ inputBytes: 500, elapsedMs: 10000 }, { kind: "unknown" }).percent, null);
  assert.equal(show({ inputBytes: 500, elapsedMs: 10000 }, { kind: "media" }).percent, null);
});

test("the active save percentage and ETA use the current copy only, not encoding time or batch position", () => {
  const metrics = { inputBytes: 1000, elapsedMs: 90_000, mediaProcessedUs: 9_000_000, mediaDurationUs: 9_001_000,
    stagedSave: { phase: "copying", copiedBytes: 250_000, totalBytes: 1_000_000, elapsedMs: 1000 } };
  const batch = { kind: "media", savedFiles: 3, totalFiles: 5 };
  assert.deepEqual(show(metrics, batch), { percent: 25, estimatedRemainingMs: 3000, saving: true, committing: false, saveBytesPerSecond: 250_000 });
  assert.deepEqual(show({ ...metrics, stagedSave: { ...metrics.stagedSave, copiedBytes: 1_000_000, elapsedMs: 4000, phase: "committing" } }, batch),
    { percent: 99, estimatedRemainingMs: null, saving: true, committing: true, saveBytesPerSecond: 250_000 });
  assert.equal(show({ ...metrics, stagedSave: { ...metrics.stagedSave, totalBytes: 0 } }, batch).percent, null);
  assert.equal(show(metrics, { ...batch, state: "complete" }).estimatedRemainingMs, 0);
});
