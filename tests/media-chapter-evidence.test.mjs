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

test("compiled service worker blocks submissions before network, and cached remux works after server closure", async () => {
  const { report: r, windows } = await verifyReceipt("evidence/2026-12-21T09-05-44-737Z-media-egress.json",
    "4d1874471ca781c75d0b033af723faac400df477d1358d219e78dc1ea474c933");
  assert.equal(r.status, "passed-media-egress");
  assert.ok(r.controlled && r.serverStopped && !r.originalBefore);
  assert.equal(r.conversions, 3);
  assert.deepEqual(r.jobs.map(j => j.ext), ["mkv", "mkv", "ts"]);
  assert.ok(r.engineResponses.length && r.engineResponses.every(x => x.viaServiceWorker && x.status === 200));
  assert.ok(windows.every(w => w.validSamples && !w.unavailableSamples && w.incrementalPrivateMiB <= 250));
  assert.equal(r.memoryDiagnostic.missingSamples, 1);
  assert.ok(r.jobs.every(j => j.cleanupMiB <= 96));
  const e = r.egress;
  assert.ok(e.pass && !e.playwrightRouting && !e.hasSelectedFiles && e.listenersClosed);
  assert.equal(e.workerSha256, r.sourcePins["dist/client/sw.js"]);
  assert.deepEqual(e.uncontrolled, [204,200,200]);
  assert.deepEqual(e.before, { write:1, query:1, unlisted:1, head:0, script:0, foreign:1 });
  assert.deepEqual(e.probes.blocked, Array(9).fill(true));
  assert.deepEqual(e.after, { ...e.before, head:1, script:1 });
  assert.ok(e.probes.beaconQueued && e.probes.clean && e.probes.caches === 1 && e.probes.head === 200);
  assert.deepEqual(e.probes.keys, ["/","/THIRD_PARTY_NOTICES.txt","/icon.svg","/manifest.webmanifest"]);
});

test("the first correct MKV still exceeds the full-process budget", async () => {
  const { report, windows } = await verifyReceipt("evidence/2026-12-21T02-41-01-184Z-media-chapters.json",
    "1bf1bd653c04ed6372c6144d7a9de5266ad8b3d3e07e6b746d2bb44737b9ea8b");
  assert.equal(report.status, "failed-media-chapters");
  assert.equal(windows[0].incrementalPrivateMiB, 259.4296875);
});

test("controlled private MKV picker sees no denied attempts and caches only shipped resources", async () => {
  const raw = await readFile("evidence/2026-12-21T09-09-35-151Z-mp4-picker-privacy.json");
  assert.equal(sha(raw), "e2b93366f75007ede52a3f2c59bad79ac0e76b0e52cbf8fac187efe37c153d48");
  const r = JSON.parse(raw);
  assert.equal(r.status, "passed-private-mp4-picker-privacy");
  assert.ok(r.controlled && r.syntheticOnly && !r.originalBefore && r.headless);
  assert.notEqual(r.publicWorkerDigest, r.privateWorkerDigest);
  assert.equal(r.publicWorkerDigest, "9e99af305599503b994c1c4c986b5605ffa429f58fb4b03ac40296941e67603c");
  assert.deepEqual(r.forbiddenRequests, []);
  assert.deepEqual(r.pageErrors, []);
  assert.deepEqual(r.pageTraffic, { reads: 15, unexpected: 0, controlledEngineResponses: 2 });
  assert.deepEqual(r.cache, { count: 8, invalid: 0 });
  assert.equal(r.jobs.length, 1);
  const [job] = r.jobs;
  assert.equal(job.outputSha256, "19adadcc74ba2a2acde01de262303ba2dcc43035de371999160c115eb7d750e9");
  assert.equal(job.binding.logicalBytes, 11894121);
  const packed = await readFile(r.archive.file);
  assert.equal(sha(packed), r.archive.sha256);
  const rows = JSON.parse(gunzipSync(packed, { maxOutputLength: 16 * 1048576 }));
  const { start, end } = job;
  assert.deepEqual(deriveScalingRepeatWindow(rows, { start, end }, r.blank.privateBytes), job.memory);
  assert.ok(!job.memory.unavailableSamples && job.memory.incrementalPrivateMiB <= 250 && job.cleanupMiB <= 96);
  assert.ok(job.outputRemoved && r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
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
