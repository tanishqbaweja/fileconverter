import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";

function replay(...args) {
  return JSON.parse(execFileSync(process.execPath, ["scripts/report-linux-mkv-writer-pair.mjs", "--check", ...args],
    { windowsHide: true, timeout: 30000, maxBuffer: 65536, encoding: "utf8" }));
}
test("paired trial shows different cleanup outcomes for identical 9.51 GB bitstreams, not a speed win", async () => {
  const data = await readFile("evidence/2026-12-21T00-48-22Z-mkv-writer-pair.json");
  assert.equal(createHash("sha256").update(data).digest("hex"), "89da822b68ad7d532883ff0a22b2faab291e9ce28395dcf50fb5435c8d8091e7");
  const pair = JSON.parse(data);
  assert.ok(!pair.windowsAcceptance && !pair.publicAcceptance && pair.privateOnly);
  assert.equal(pair.archive.conclusion, "failure");
  const [control, transfer] = replay();
  assert.deepEqual([control.passed, transfer.passed], [false, true]);
  assert.ok(control.cleanupMiB > 96 && transfer.cleanupMiB <= 96 && transfer.peakMiB < 250);
  assert.ok(control.workerMs < transfer.workerMs && control.peakMiB < transfer.peakMiB);
  assert.equal(control.outputBytes, transfer.outputBytes);
  assert.equal(control.outputBytes, 9512261399);
  assert.equal(pair.details[0].outputSha256, pair.details[1].outputSha256);
  assert.equal(pair.details[0].processes[1].type, "renderer");
  assert.equal(pair.details[1].processes[1].type, "renderer");
  for (const d of pair.details) assert.ok(d.cleanupVerified);
});
test("incomplete first repeat session supplies no validated output, time or second run", () => {
  const rows = replay("--repeat");
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].missing, rows[0].passed, rows[0].outputBytes, rows[0].workerMs], [2, false, null, null]);
});
test("same-tab transfer: three exact MP4s below the active cap cannot override failed third cleanup", async () => {
  const data = await readFile("evidence/2026-12-21T01-15-38Z-mkv-transfer-series.json");
  assert.equal(createHash("sha256").update(data).digest("hex"), "05fe675a51716f88dab6e1b2796402fa448b12c46ed2cedfa54cf526fc51b8df");
  const report = JSON.parse(data);
  assert.ok(report.privateOnly && !report.windowsAcceptance && !report.publicAcceptance);
  assert.equal(report.archive.conclusion, "failure");
  const rows = replay("--series");
  assert.deepEqual(rows.map(r => r.passed), [true, true, false]);
  assert.deepEqual(rows.map(r => r.cleanupMiB <= 96), [true, true, false]);
  assert.deepEqual(rows.map(r => r.active), [393, 503, 450]);
  for (const r of rows) {
    assert.equal(r.loadedMiB, rows[0].loadedMiB);
    assert.equal(r.inputBytes, 9507509956);
    assert.equal(r.outputBytes, 9512261399);
    assert.ok(r.peakMiB <= 250 && r.missing === 0 && r.outputRemoved);
    assert.equal(r.writes, 9602);
    assert.equal(r.pendingPeak, 1);
  }
  for (const d of report.details) {
    assert.equal(d.root, report.details[0].root);
    assert.equal(d.outputSha256, report.details[0].outputSha256);
    assert.ok(d.cleanupVerified);
  }
});
test("cooperative trial failed closed on process churn; partial writes must not count as a save", async () => {
  const base = "evidence/2026-12-21T01-43-19Z-mkv-cooperative-series";
  const bytes = await readFile(base + ".json");
  assert.equal(createHash("sha256").update(bytes).digest("hex"), "5de22a1ca96736084225f529fb72ca0a47a266ae3bfb168e348aa10a3b3e610a");
  const report = JSON.parse(await readFile(base + "-transfer.json"));
  const rows = replay("--cooperative");
  assert.equal(rows.length, 1);
  const [r] = rows, [job] = report.jobs;
  assert.deepEqual([r.passed, r.missing, r.outputBytes, r.workerMs, r.cleanupMiB], [false, 1, null, null, null]);
  assert.equal(job.cleanup.terminalState, "cancelled");
  assert.ok(job.outputRemoved && report.ownedScratchRemoved && report.profileRemoved && report.serverClosed);
  assert.ok(report.workerLifetimes.passive && report.workerLifetimes.targets.every(t => t.closed >= t.born));
  assert.deepEqual([job.cutoff.sequence, job.cutoff.attemptSpanMs], [612, 110]);
  for (const s of [job.cutoff, job.cutoff.failedRetry, job.cutoff.finalAttempt]) {
    assert.ok(s.sampleError);
    assert.deepEqual([s.privateBytes, s.rssBytes, s.processes], [null, null, null]);
  }
});

test("scheduled reads: two exact 9.51 GB copies, then a measured renderer spike, not another missed tick", async () => {
  const base = "evidence/2026-12-21T03-13-12Z-mkv-scheduled-series";
  const data = await readFile(base + ".json");
  assert.equal(createHash("sha256").update(data).digest("hex"), "68060d0ce44e06a6e58a63be0aefb0e29e1551445d5117366bfc60f80fa19e66");
  const summary = JSON.parse(data), rows = replay("--scheduled");
  assert.deepEqual(rows, summary.rows);
  assert.ok(!summary.publicAcceptance && !summary.windowsAcceptance && summary.privateOnly);
  assert.equal(summary.archive.conclusion, "failure");
  assert.deepEqual(rows.map(r => r.passed), [true, true, false]);
  assert.deepEqual(rows.map(r => r.outputBytes), [9512261399, 9512261399, null]);
  assert.deepEqual(rows.map(r => r.peakMiB), [194.10546875, 222.01953125, 252.39453125]);
  assert.deepEqual(rows.map(r => r.cleanupMiB), [72.98828125, 78.7109375, null]);
  assert.deepEqual(rows.map(r => r.active), [344, 357, 144]);
  assert.ok(rows.every(r => !r.missing && !r.retries && r.pendingPeak === 1 && r.outputRemoved));
  const report = JSON.parse(await readFile(base + "-transfer.json"));
  const samples = JSON.parse(gunzipSync(await readFile(base + "-transfer-native.json.gz"),
    { maxOutputLength: 96 * 1048576 }));
  assert.equal(samples.length, 1786);
  assert.equal(report.missing, 0);
  const job = report.jobs[2];
  assert.ok(job.cleanup.cancellationRequested && job.cleanup.terminalState === "cancelled");
  assert.equal(job.metrics.outputBytes, 4395356373);
  assert.equal(job.metrics.mkvOutputTransfer.slotWorker.returned, 4437);
  for (const workers of [report.workerLifetimes.targets, report.workerLifetimes.playwright]) {
    assert.equal(workers.length, 9);
    assert.ok(workers.every(w => w.closed >= w.born));
  }
  const peak = samples[1778];
  assert.deepEqual(job.cutoff, peak);
  assert.equal(peak.elapsedMs - job.start, 13580);
  assert.equal((peak.privateBytes - report.blank.privateBytes) / 1048576, rows[2].peakMiB);
  const witness = report.phases.loaded.witness.roles.find(p => p.pid === 8166);
  assert.ok(witness.sameBirth && witness.type === "renderer");
  const around = samples.slice(1777,1780);
  assert.deepEqual(around.map(s => s.elapsedMs - peak.elapsedMs), [-100,0,99]);
  const renderer = around.map(s => s.processes.find(p => p.pid === witness.pid && p.startTicks === witness.startTicks));
  assert.deepEqual(renderer.map(p => p.privateDirtyBytes / 1048576), [124.6171875, 187.83203125, 125.359375]);
  assert.equal(renderer[1].privateBytes - renderer[0].privateBytes, renderer[1].rssBytes - renderer[0].rssBytes);
});

test("moving the slot eliminated transfers but not renderer spikes, and the incomplete repeat stays rejected", async () => {
  const base = "evidence/2026-12-21T03-36-43Z-mkv-snapshot-pair";
  const bytes = await readFile(base + ".json");
  assert.equal(createHash("sha256").update(bytes).digest("hex"), "25384cd9bff931329b388d2bc4c0888eda641464415f760c36369b406c7e314f");
  const r = JSON.parse(bytes), rows = replay("--snapshot");
  assert.deepEqual(rows, r.rows);
  assert.ok(r.privateOnly && !r.publicAcceptance && !r.windowsAcceptance && !r.firstPair.generalSpeedClaim);
  assert.deepEqual([r.archive.conclusion, r.archive.snapshotStep], ["failure", "failure"]);
  const [a,b,c] = rows;
  assert.notEqual(r.details[0].root, r.details[1].root);
  assert.equal(r.details[1].root, r.details[2].root);
  assert.deepEqual(rows.map(j => j.passed), [true,true,false]);
  assert.deepEqual(rows.map(j => j.active), [421,756,368]);
  assert.deepEqual(rows.map(j => j.missing), [0,0,1]);
  assert.ok(rows.every(j => j.pendingPeak === 1 && j.outputRemoved && j.queue <= 1048576));
  assert.deepEqual(rows.map(j => j.transferredBuffers), [19204,0,0]);
  assert.deepEqual(rows.map(j => j.snapshotCopies), [0,9602,8559]);
  assert.deepEqual(rows.map(j => j.outputBytes), [9512261399,9512261399,null]);
  assert.equal(r.details[0].outputSha256, r.details[1].outputSha256);
  assert.ok(b.workerMs > a.workerMs && b.peakMiB > a.peakMiB && b.cleanupMiB > a.cleanupMiB);
  assert.equal(r.details[1].renderer.largest.dirtyDeltaMiB, 51.02734375);
  assert.deepEqual([c.workerMs,c.cleanupMiB,r.details[2].acknowledgedBytes], [null,null,8479525344]);
  const report = JSON.parse(await readFile(base + "-transfer.json"));
  const cutoff = report.jobs[1].cutoff;
  assert.deepEqual([cutoff.sequence, cutoff.privateBytes, cutoff.totalReadMs], [1808,null,125]);
  assert.equal(cutoff.sampleError, "second census: Tree changed");
  assert.ok(cutoff.failedRetry.privateBytes > 0 && cutoff.failedRetry.sampleError === null);
  assert.equal(r.details[2].state, "cancelled");
  assert.ok(report.workerLifetimes.targets.every(t => t.closed >= t.born));
});
