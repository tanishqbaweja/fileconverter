import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { linuxScalePlan, verifyScaleSave } from "../scripts/lib/linux-mkv-scale.mjs";
import { deriveScalingRepeatWindow } from "../scripts/lib/mkv-large-scaling-repeat-report.mjs";
import { faultBounds } from "../scripts/lib/linux-renderer-analysis.mjs";

const base = "evidence/2026-12-21T07-31-46Z-mkv-minimum-series";
const read = suffix => readFile(new URL("../" + base + suffix, import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
test("Linux packed writer: recompute every active peak, page-fault interval and successful content reference", async () => {
  const bytes = await read(".json");
  assert.equal(sha(bytes), "ae82efdcd6177cc735aa92e4e1da0f84387f9ed860322f66142101ab29a0f5c1");
  const summary = JSON.parse(bytes);
  assert.equal(summary.run, 50752004570);
  assert.equal(summary.head, "4ea1f1a1cfbcf5905ef092451ce59b2f2eefed76");
  assert.ok(summary.privateOnly && !summary.windowsAcceptance && !summary.publicAcceptance);
  const raw = await read("-transfer.json"), packed = await read("-transfer-native.json.gz");
  assert.equal(sha(raw), summary.archive.receipts["transfer.json"]);
  assert.equal(sha(packed), summary.archive.receipts["transfer-native.json.gz"]);
  const r = JSON.parse(raw), samples = JSON.parse(gunzipSync(packed, { maxOutputLength: 96 * 1048576 }));
  assert.ok(r.ownedBrowserClosed && r.profileRemoved && r.ownedScratchRemoved && r.serverClosed);
  assert.equal(r.denied, 0);
  assert.ok(r.syntheticOnly && r.privateResidentOnly && r.privateEngine && !r.windowsAcceptance && !r.release && !r.gpuRequested);
  assert.equal(summary.archive.conclusion, r.pilotPassed ? "success" : "failure");
  const missing = samples.filter(s => s.sampleError);
  assert.equal(r.missing, 1);
  assert.deepEqual(missing.map(s => s.sequence), [36]);
  assert.ok(missing[0].elapsedMs < Date.parse(r.blank.firstTimestamp));
  assert.equal(missing[0].privateBytes, null);
  assert.deepEqual(summary.rows.map(row => row.active), [347, 364, 349]);
  assert.deepEqual(summary.rows.map(row => row.retries), [0, 0, 1]);
  assert.equal(r.nativeSha256, sha(packed));
  assert.equal(r.samples, samples.length);
  assert.deepEqual(r.scale, await linuxScalePlan("near10gb"));
  assert.equal(r.sourceSha256, r.scale.sourceSha256);
  assert.deepEqual(r.jobs.map(j => !!j.completeByteMatch), [true, true, true]);
  assert.equal(r.pilotPassed, true);
  assert.deepEqual(summary.rows.map(j => j.passed), [true, true, true]);
  for (const [i, job] of r.jobs.entries()) {
    const row = summary.rows[i], detail = summary.details[i];
    assert.equal(job.pageStart, r.jobs[0].pageStart);
    assert.deepEqual(job.blank, r.blank);
    assert.deepEqual(job.loaded, r.loaded);
    assert.ok(job.outputRemoved && detail.cleanupVerified);
    const window = deriveScalingRepeatWindow(samples, { start: job.start, end: job.end }, r.blank.privateBytes);
    assert.equal(window.unavailableSamples, row.missing);
    assert.equal(window.validSamples + window.unavailableSamples, row.active);
    assert.equal(window.incrementalPrivateMiB, row.peakMiB);
    const transfer = job.metrics.mkvOutputTransfer;
    assert.deepEqual(transfer.minimumReads, detail.read);
    assert.deepEqual(transfer.packing, detail.writes);
    assert.equal(detail.savedBytes, transfer.pipeline.completedBytes);
    assert.equal(row.writes, transfer.pipeline.completed);
    if (job.completeByteMatch) {
      assert.equal(job.metrics.peakPendingOperations, 1);
      assert.ok(job.metrics.peakQueuedBytes > 0 && job.metrics.peakQueuedBytes <= 1048576);
      assert.deepEqual([detail.read.maxBytes, detail.read.short, detail.read.allocations], [262144, 0, 1]);
      assert.ok(detail.writes.callbacks > row.writes && detail.writes.discardedBytes === 0);
      assert.equal(detail.savedBytes, r.scale.outputBytes);
      verifyScaleSave(r.scale, job);
      assert.equal(job.outputSha256, detail.outputSha256);
      assert.equal(job.metrics.outputBytes, row.outputBytes);
      assert.deepEqual(job.memory, window);
    }
    if (job.after) assert.equal((job.after.privateBytes - r.loaded.privateBytes) / 1048576, row.cleanupMiB);
    if (row.passed) {
      assert.ok(job.completeByteMatch && !row.missing && row.peakMiB <= 250 && row.cleanupMiB <= 96);
      assert.equal(job.idleStatus, "standby");
      assert.deepEqual(detail.retirement.browser, { active: [], retired: 3 * (i + 1) });
      assert.deepEqual(detail.retirement.playwright, detail.retirement.browser);
    }
    const region = detail.regions, rise = region.largestAfterFirstSecond;
    if (rise) {
      const at = seq => samples[seq-1].processes.find(p => p.pid + ":" + p.startTicks === region.renderer);
      const a = at(rise.sequence-1), b = at(rise.sequence);
      assert.equal(a.parentPid, b.parentPid);
      assert.equal((b.privateBytes-a.privateBytes)/1048576, rise.privateMiB);
      assert.deepEqual(rise.faults, faultBounds({ before: a.faults, after: a.afterFaults },
        { before: b.faults, after: b.afterFaults }));
    }
  }
});
