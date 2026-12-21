import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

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
