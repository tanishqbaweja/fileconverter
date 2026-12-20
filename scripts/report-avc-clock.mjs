import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { summarizeProtectedWindow } from "./lib/mkv-protected-repeat-contract.mjs";
import { formula, sha } from "./lib/public-stress-measurements.mjs";

const MiB = 1048576;
const read = async (file, pin) => {
  const bytes = await readFile(new URL("../" + file, import.meta.url));
  assert.equal(sha(bytes), pin, file);
  return bytes;
};

async function replay(file, pin, large) {
  const r = JSON.parse(await read(file, pin));
  const input = r.inputs[0], bytes = large ? 145801019 : 870299;
  const packets = large ? 1560 : 96;
  assert.equal(r.inputs.length, 1);
  assert.equal(r.status, large ? "passed-h264-clock-repeat" : "passed-elementary-video-preview-and-save");
  assert.deepEqual([r.conversions, r.jobs.length], large ? [3, 3] : [1, 1]);
  assert.deepEqual([r.failures, r.pageErrors, r.forbiddenRequests], [[], [], []]);
  assert.ok(r.headless && r.windowsHide && r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  assert.ok(r.blank.stable && r.loaded.stable && r.browser.version === "159.0.8154.110");
  assert.equal(input.sha256, large ? "c6486a12dd936ad67be7336aa3f2304f80cf619aa71d9a08643881397399b283" :
    "a78094eb548bc86a5fe2217ae69aa5af9b21557997983f03a2cd73e62412e479");
  assert.equal(input.clock.packets, packets);
  assert.equal(input.clock.durationSeconds, packets / 24);
  assert.equal(input.clock.step, 50000);
  assert.equal(input.expected.time_base, "1/1200000");
  assert.equal(r.archive.file, file.replace(".json", "-native.json.gz"));
  const samples = JSON.parse(gunzipSync(await read(r.archive.file, r.archive.sha256), { maxOutputLength: 32 * MiB }));
  const runs = r.jobs.map((j, i) => {
    const m = j.metrics, v = j.validation, result = v.output;
    assert.equal(j.profileId, "h264-to-mp4");
    assert.ok(j.state === "complete" && j.inspectionVerified && j.outputRemoved && j.after.stable);
    assert.equal(j.selection.contentPayloadsSent, 0);
    assert.equal(j.selection.selectedFileBytes, bytes);
    assert.ok(j.binding.uniquePhysicalMatch && !j.binding.nativeConversionUsed && !j.binding.convertedCopyCreated);
    assert.equal(j.binding.logicalBytes, m.outputBytes);
    assert.match(j.plan, /constant 24 fps/);
    assert.deepEqual(v, r.jobs[0].validation);
    assert.deepEqual([result.codec_name, result.width, result.height, result.r_frame_rate, result.avg_frame_rate],
      ["h264", input.expected.width, input.expected.height, "24/1", "24/1"]);
    assert.deepEqual([result.time_base, result.duration_ts, Number(result.nb_read_frames)], ["1/1200000", packets * 50000, packets]);
    assert.deepEqual(v.clock, { ...input.clock, exactPresentationAndDecodeTimes: true });
    assert.equal(v.decodedSha256, input.decodedSha256);
    assert.match(v.decodedSha256, /^[a-f0-9]{64}$/);
    assert.notEqual(v.sha256, input.sha256);
    assert.equal(Number(result.size), m.outputBytes);
    assert.equal(m.outputBytes, large ? 145812361 : 871960);
    assert.deepEqual([m.inputBytes, m.peakPendingOperations, m.pendingOperations, m.queuedBytes], [bytes, 1, 0, 0]);
    for (const k of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"])
      assert.ok(m[k] > 0 && m[k] <= 262144);
    assert.ok(m.peakWasmMemoryBytes > 0 && m.peakWasmMemoryBytes <= 128 * MiB);
    const blank = r.blank.privateBytes, loaded = r.loaded.privateBytes;
    const memory = summarizeProtectedWindow(samples, { start: j.start, end: j.end }, blank);
    assert.deepEqual(j.memory, memory);
    assert.equal(memory.unavailableSamples, 0);
    const cleanup = (j.after.privateBytes - loaded) / MiB;
    assert.ok(cleanup <= 96 && cleanup === j.cleanupAboveIdleMiB);
    const active = samples.filter(s => j.start <= Date.parse(s.timestamp) && Date.parse(s.timestamp) <= j.end);
    assert.ok(active.every(s => Number.isFinite(s.rssBytes) && s.rssBytes > 0));
    return { job: i + 1, sourceBytes: bytes, outputBytes: m.outputBytes, sha256: v.sha256, validationBytes: Number(result.size),
      elapsedMs: m.elapsedMs, sourceMiBPerSecond: bytes * 1000 / MiB / m.elapsedMs,
      blankBytes: blank, loadedBytes: loaded, peakPrivateBytes: memory.peak.privateBytes,
      peakRssBytes: Math.max(...active.map(s => s.rssBytes)), activeSamples: memory.validSamples,
      unavailable: memory.unavailableSamples, incrementalPrivateMiB: memory.incrementalPrivateMiB,
      conversionOnlyPrivateMiB: (memory.peak.privateBytes - loaded) / MiB, cleanupAboveIdleMiB: cleanup,
      maxReadChunkBytes: m.maxReadChunkBytes, maxWriteChunkBytes: m.maxWriteChunkBytes,
      peakQueuedBytes: m.peakQueuedBytes, peakPendingOperations: m.peakPendingOperations,
      sharedArrayBufferBytes: m.sharedArrayBufferBytes, activeWorkerCount: m.activeWorkerCount,
      peakWasmMemoryBytes: m.peakWasmMemoryBytes };
  });
  return { file, pin, native: r.archive, source: { bytes, sha256: input.sha256 }, runs,
    clock: r.jobs[0].validation.clock, decodedSha256: input.decodedSha256, pins: r.sourcePins };
}

const small = await replay("evidence/2026-12-20T22-10-57-295Z-elementary-video.json",
  "ca17bb8d8c35a3171890a516b9dc3175d71c4c1d4febbf5f0151c1e0e9c595d0", false);
const stress = await replay("evidence/2026-12-20T22-15-41-962Z-elementary-video.json",
  "d1169c81f27b232851717fecf8234d110cce1d5641982dce6552139247ab35b5", true);
for (const key of ["lib/avc-fragment-clock.ts", "lib/fragmented-iso-output.ts", "lib/elementary-video-inspection.ts",
  "workers/media-remux.ts", "workers/conversion.worker.ts", "public/engines/remux/within-remux.wasm"]) {
  assert.match(stress.pins[key], /^[0-9a-f]{64}$/);
  assert.equal(stress.pins[key], small.pins[key]);
}

const failedFile = "evidence/2026-12-20T22-13-46-839Z-elementary-video.json";
const failed = JSON.parse(await read(failedFile, "cea286d30d8db4a1bf6ddd7fce50862f5ab85d9d45e2fb47967e79a26cf06171"));
assert.equal(failed.status, "failed-elementary-video");
assert.match(failed.failures[0], /expectedBytes <= maximumBytes/);
assert.equal(failed.jobs.length, 1);
assert.ok(!failed.jobs[0].validation && failed.jobs[0].outputRemoved && failed.ownedRuntimeRemoved &&
  failed.birthCleanup.allObservedBirthsAbsent);
assert.equal(failed.inputs[0].sha256, stress.source.sha256);
assert.equal(failed.archive.file, failedFile.replace(".json", "-native.json.gz"));
await read(failed.archive.file, failed.archive.sha256);

const { file, pin, native, source, runs, clock, decodedSha256 } = stress;
const report = {
  profileId: "h264-to-mp4", browser: "Chrome 159.0.8154.110", headless: true,
  scope: "Production direct writer using a browser handle in the test profile; no native picker, audio, MKV or transcode claim.",
  formula, passed: true, limitMiB: 250, incrementalPrivateMiB: Math.max(...runs.map(r => r.incrementalPrivateMiB)),
  checks: { processTreePrivateMemory: true, repeatableOutputHash: true, pendingOperations: true, queuedBytes: true,
    readChunkBytes: true, writeChunkBytes: true, wasmMemoryBytes: true, cleanupRecovery: true,
    packetDuration: true, exactPresentationAndDecodeTimes: true, decodedPicturesIdentical: true },
  file, pin, native, source, clock, decodedSha256, runs,
  failedAttempt: { file: failedFile, excluded: true, reason: "8 MiB physical binding refused before validation" },
  small: { file: small.file, pin: small.pin, source: small.source, clock: small.clock, runs: small.runs },
};
const all = [...small.runs, ...runs];
const cols = Object.keys(runs[0]);
const csv = [cols.join(","), ...all.map(row => cols.map(k => row[k]).join(","))].join("\n") + "\n";
const html = `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>H.264 → MP4 | Clock verification</title>
<style>body{margin:6% auto;max-width:960px;padding:0 18px;font:16px/1.5 system-ui;color:#142d41}h1{line-height:1.1}th,td{padding:8px;text-align:right;border-bottom:1px solid #ccd}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}meter{width:100%;min-width:100px}caption{text-align:left;font-weight:bold}small{color:#405a70}</style>
<h1>Raw H.264 → MP4: playback timing</h1>
<p>One 96-frame control and three 1,560-frame remuxes in headless Chrome. Every PTS, DTS and sample duration matches a 24 fps timeline. Every decoded frame matches the input. A raw stream cannot recover original variable timestamps.</p>
<table><caption>Full-tree private memory above the stable blank, limit 250 MiB</caption>
<tr><th>Input MB</th><th>Output MB</th><th>Video s</th><th>Worker s</th><th>MiB/s</th><th>Peak MiB</th><th>0–250 MiB</th><th>Cleanup Δ MiB</th></tr>
${all.map(r => `<tr><td>${(r.sourceBytes/1e6).toFixed(3)}</td><td>${(r.outputBytes/1e6).toFixed(3)}</td><td>${r.sourceBytes === source.bytes ? 65 : 4}</td><td>${(r.elapsedMs/1000).toFixed(3)}</td><td>${r.sourceMiBPerSecond.toFixed(2)}</td><td>${r.incrementalPrivateMiB.toFixed(3)}</td><td><meter max="250" value="${r.incrementalPrivateMiB}"></meter></td><td>${r.cleanupAboveIdleMiB.toFixed(3)}</td></tr>`).join("\n")}
</table><p>Cleanup is relative to loaded idle. Read, write and queue maxima ≤256 KiB; one outstanding write. No converted copies retained.</p>
<small>Excluded: first large save stopped at the small-file validator. No frame verification for that attempt. This is stream copy, not an encoding benchmark or large MKV approval.</small></html>\n`;
const base = "evidence/2026-12-20T22-15-41-962Z-h264-to-mp4-stress";
assert.ok(process.argv.length === 3 && ["--create", "--check"].includes(process.argv[2]));
for (const [ext, contents] of Object.entries({ json: JSON.stringify(report, null, 2) + "\n", csv, html })) {
  const file = new URL("../" + base + "." + ext, import.meta.url);
  if (process.argv[2] === "--create") await writeFile(file, contents, { flag: "wx" });
  else assert.equal(await readFile(file, "utf8"), contents);
}
console.log(JSON.stringify({ base, runs: runs.length, peak: report.incrementalPrivateMiB, packets: clock.packets }));
