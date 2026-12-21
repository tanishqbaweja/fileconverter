import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { deriveScalingRepeatWindow } from "../scripts/lib/mkv-large-scaling-repeat-report.mjs";

const sha = data => createHash("sha256").update(data).digest("hex");
async function verifyReceipt(file, digest) {
  const data = await readFile(file);
  assert.equal(sha(data), digest);
  const r = JSON.parse(data);
  assert.ok(r.headless && r.windowsHide && r.blank.stable && r.loaded.stable);
  assert.deepEqual(r.forbiddenRequests, []);
  assert.deepEqual(r.pageErrors, []);
  assert.ok(r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  assert.equal(r.archive.file, file.replace(".json", "-native.json.gz"));
  const packed = await readFile(r.archive.file);
  assert.equal(sha(packed), r.archive.sha256);
  const rows = JSON.parse(gunzipSync(packed, { maxOutputLength: 16 * 1048576 }));
  assert.equal(rows.length, r.memoryDiagnostic.samples);
  const windows = r.jobs.map(job => {
    assert.ok(job.removed && job.binding.uniquePhysicalMatch && !job.binding.convertedCopyCreated);
    assert.equal(job.selection.contentPayloadsSent, 0);
    const { start, end, metrics, kind, output, ext } = job;
    const source = r.inputs[kind];
    assert.equal(job.selection.selectedFileBytes, source.bytes);
    assert.equal(metrics.outputBytes, output.bytes);
    assert.deepEqual([metrics.peakPendingOperations, metrics.pendingOperations, metrics.queuedBytes], [1, 0, 0]);
    assert.ok(metrics.peakQueuedBytes <= 262144 && metrics.maxReadChunkBytes <= 262144 && metrics.maxWriteChunkBytes <= 262144);
    assert.deepEqual(source.times, [[0, 1], [1, 2]]);
    assert.deepEqual(output.content.packets, [48, 95]);
    assert.deepEqual(output.content, source.content);
    assert.ok(source.titlesVerified);
    assert.deepEqual(output.times, ext === "mkv" ? source.times : []);
    assert.equal(output.titlesVerified, ext === "mkv");
    assert.equal(job.chapterWarning, ext === "ts");
    assert.match(job.preview, ext === "mkv" ? /^NATIVE CHECK/ : /^EXCLUDE/);
    assert.match(job.preview, kind === "list" ? /2 listed/ : /linked text track/);
    const window = deriveScalingRepeatWindow(rows, { start, end }, r.blank.privateBytes);
    if (job.memory) assert.deepEqual(window, job.memory);
    assert.equal(job.cleanupMiB, (job.after.privateBytes - r.loaded.privateBytes) / 1048576);
    return window;
  });
  return { report: r, windows };
}

test("the first correct MKV still exceeds the full-process budget", async () => {
  const { report, windows } = await verifyReceipt("evidence/2026-12-21T02-41-01-184Z-media-chapters.json",
    "1bf1bd653c04ed6372c6144d7a9de5266ad8b3d3e07e6b746d2bb44737b9ea8b");
  assert.equal(report.status, "failed-media-chapters");
  assert.equal(windows[0].incrementalPrivateMiB, 259.4296875);
});

test("three fresh production sessions: explicit MKV switch, two chapter representations and server-stopped TS exclusion", async () => {
  const receipts = [
    ["evidence/2026-12-21T02-45-18-367Z-media-chapters.json",
      "fe8cec367ae15cc47f552cfc55ed9dbb7973d1fe6654f896d663994f90563fdd"],
    ["evidence/2026-12-21T02-47-21-226Z-media-chapters.json",
      "95584735fecdc972d08e5b62883c8f13aaff9f713d5f9d87980aa8ba4db91e18"],
    ["evidence/2026-12-21T02-49-02-005Z-media-chapters.json",
      "04e62f3035fe337727942ebb36087d140d1ad5b3a080379ea00920950d6a96a5"],
  ];
  const births = new Set();
  let pins, active = 0;
  for (const entry of receipts) {
    const { report: r, windows } = await verifyReceipt(...entry);
    pins ??= r.sourcePins;
    assert.deepEqual(r.sourcePins, pins);
    assert.equal(r.status, "passed-media-chapters");
    assert.deepEqual(r.batch.chapterExclusions, [false, true, true]);
    assert.ok(r.batch.onlyAfterClick && r.batch.beforeSaveEmpty && r.serverStopped && r.controlled);
    assert.equal(r.batch.selection.contentPayloadsSent, 0);
    assert.deepEqual(r.inputs.plain.times, []);
    assert.deepEqual(r.engineResponses, Array(3).fill({ status: 200, viaServiceWorker: true }));
    assert.equal(r.conversions, 3);
    assert.deepEqual(r.jobs.map(j => [j.kind, j.ext]), [["list", "mkv"], ["linked", "mkv"], ["list", "ts"]]);
    assert.ok(r.jobs.every(j => j.state === "complete" && j.after.stable && j.cleanupMiB <= 96 && j.memory));
    assert.ok(windows.every(w => w.incrementalPrivateMiB <= 250 && w.validSamples && w.unavailableSamples === 0));
    active += windows.reduce((sum,w) => sum + w.validSamples, 0);
    births.add(r.browserBirth.createdAt);
  }
  assert.equal(births.size, 3);
  assert.equal(active, 92);
});
