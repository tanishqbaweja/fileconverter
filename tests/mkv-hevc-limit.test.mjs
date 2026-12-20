import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { promisify } from "node:util";
import { MKV_HEVC_ID, MKV_HEVC_MAX_BYTES, mkvHevcSizeProblem } from "../lib/mkv-hevc-limit.ts";

test("production Chrome and its worker both refuse before the destination opens", async () => {
  const data = await readFile("evidence/2026-12-20T17-20-04-267Z-mkv-publication-ui.json");
  assert.equal(createHash("sha256").update(data).digest("hex"), "ecd0d7c1458d0432dad06f30c479e8abfeaf11d2acee6e64422cd63a37e486f9");
  const r = JSON.parse(data), refusal = r.hevcWorkerRefusal;
  assert.equal(r.status, "passed-headless-selector-only-not-conversion-acceptance");
  assert.ok(r.publicOptionIds.includes(MKV_HEVC_ID) && !r.originalOptions.includes(MKV_HEVC_ID));
  assert.match(r.hevcCatalogue, /input limit 142 MiB/);
  assert.equal(r.hevcRestriction, mkvHevcSizeProblem([{ size: r.originalBefore.bytes }]));
  assert.equal(refusal.message, r.hevcRestriction);
  for (const key of ["inputBytes", "outputBytes", "peakPendingOperations", "peakWasmMemoryBytes"])
    assert.equal(refusal.metrics[key], 0);
  assert.equal(r.conversions, 0);
  assert.deepEqual(r.originalAfter, r.originalBefore);
  assert.deepEqual(r.forbiddenRequests, []);
  assert.ok(r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
});

test("all three rejected implementations retain the complete active peak, not just successful saves", async () => {
  const { stdout } = await promisify(execFile)(process.execPath, ["scripts/report-original-hevc.mjs", "--check"],
    { windowsHide: true, timeout: 30000 });
  const replay = JSON.parse(stdout);
  assert.deepEqual([replay.sessions, replay.jobs, replay.saves], [5, 15, 8]);
  const { rows } = JSON.parse(await readFile("evidence/2026-12-20T17-12-00-451Z-mkv-hevc-repeat-comparison.json"));
  assert.deepEqual(rows.filter(r => !r.memoryPassed).map(r => r.incrementalMiB), [356.789, 418.488, 296.344]);
  assert.ok(rows.every(r => r.removed && r.missing === 0));
  const worker = await readFile("workers/media-remux.ts", "utf8");
  assert.doesNotMatch(worker, /hevc-elementary-output|hevcElementaryOutput|hevcExtraction/);
});

test("one byte beyond the evidenced MKV input ceiling blocks any position in the batch", async () => {
  const ledger = JSON.parse(await readFile("evidence/public-profile-evidence.json", "utf8"));
  const p = ledger.profiles.find(p => p.profileId === MKV_HEVC_ID);
  assert.equal(MKV_HEVC_MAX_BYTES, 148952609);
  assert.equal(MKV_HEVC_MAX_BYTES, p.maxTestedBytes);
  const ok = { size: MKV_HEVC_MAX_BYTES }, over = { size: MKV_HEVC_MAX_BYTES + 1 };
  assert.equal(mkvHevcSizeProblem([ok]), null);
  assert.equal(mkvHevcSizeProblem([ok, ok]), null);
  assert.match(mkvHevcSizeProblem([over]), /148,952,609 bytes.*250 MiB/);
  assert.match(mkvHevcSizeProblem([ok, over, ok]), /^File 2: Raw HEVC/);
  assert.match(mkvHevcSizeProblem([{ size: 2958573265 }]), /limited/);
  for (const size of [NaN, -1, Infinity]) assert.ok(mkvHevcSizeProblem([{ size }]));
});
