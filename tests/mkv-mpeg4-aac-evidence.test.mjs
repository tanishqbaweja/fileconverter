import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { summarizeProtectedWindow } from "../scripts/lib/mkv-protected-repeat-contract.mjs";
import { checkDecodeOrder, checkMpeg4RateAndQuality, compareDisplayedFrames } from "../scripts/lib/check-mkv-mpeg4-aac.mjs";

test("compare display order independently of encoder-selected prediction, fail on guessed or absent clocks", async () => {
  const frame = (type, pts, best = pts) =>
    "frame|pts_time=" + pts + "|best_effort_timestamp_time=" + best + "|pict_type=" + type;
  const source = [frame("I", "0.000000"), frame("P", "0.042000"), frame("P", "0.083000")];
  const reordered = [source[0], frame("B", "0.042000"), source[2]];
  const compared = await compareDisplayedFrames(source, reordered);
  assert.equal(compared.pictures.output.B, 1);
  assert.equal(compared.pictures.input.B, 0);
  assert.deepEqual(compared.pts, { count: 3, maxErrorSeconds: 0 });
  await assert.rejects(compareDisplayedFrames(source, reordered.slice(1)), /count changed/);
  await assert.rejects(compareDisplayedFrames(source, [frame("I", "0.000000", "0.042000")]), /guess/);
  await assert.rejects(compareDisplayedFrames(source, ["frame|pts_time=N\/A"]), /invalid/);
  await assert.rejects(compareDisplayedFrames(source, source, 2));
});

test("MPEG-4 decode order allows a leading negative DTS, not regressions or presentation before decode", async () => {
  const packet = (pts, dts) => "packet|pts_time=" + pts.toFixed(6) + "|dts_time=" + dts.toFixed(6);
  const packets = [packet(0, -0.042), packet(0.083, 0), packet(0.042, 0.042)];
  assert.deepEqual(await checkDecodeOrder(packets, 3), { count: 3, reordered: 1 });
  await assert.rejects(checkDecodeOrder([...packets, packet(0.2, 0)], 4));
  await assert.rejects(checkDecodeOrder([packet(0, 0.042)], 1));
  await assert.rejects(checkDecodeOrder(packets, 4));
});

const read = file => readFile(new URL("../" + file, import.meta.url));
const sha = data => createHash("sha256").update(data).digest("hex");
async function replay(file, pin) {
  const bytes = await read(file);
  assert.equal(sha(bytes), pin);
  const r = JSON.parse(bytes);
  assert.equal(r.staged.build.publicAcceptance, false);
  assert.ok(r.blank.stable && r.loaded.stable && r.headless && r.windowsHide);
  assert.deepEqual(r.forbiddenRequests, []);
  assert.ok(r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  for (const item of r.served) {
    assert.equal(item.sha256, r.staged.build.files[item.relative.split("/").at(-1)].sha256);
    assert.ok(item.securityHeadersVerified && r.engineRequests.includes("/" + item.relative));
  }
  const gz = await read(r.archive.file);
  assert.equal(sha(gz), r.archive.sha256);
  const samples = JSON.parse(gunzipSync(gz, { maxOutputLength: 16 * 1048576 }));
  assert.equal(r.jobs.length, 2);
  for (const [i, j] of r.jobs.entries()) {
    const input = r.inputs[i].facts;
    assert.deepEqual(j.memory, summarizeProtectedWindow(samples, { start: j.start, end: j.end }, r.blank.privateBytes));
    assert.equal(j.memory.unavailableSamples, 0);
    assert.equal(j.cleanupAboveIdleMiB, (j.after.privateBytes - r.loaded.privateBytes) / 1048576);
    assert.ok(j.outputRemoved && j.cleanupAboveIdleMiB <= 96);
    assert.equal(j.metrics.peakWasmMemoryBytes, 96 * 1048576);
    assert.ok(j.metrics.peakQueuedBytes <= 262144 && j.metrics.peakPendingOperations === 1);
    const v = j.validation;
    if (!v) continue;
    assert.deepEqual(v.structure.streams.map(s => s.codec_name), ["mpeg4", "aac"]);
    assert.deepEqual(v.pts, { count: Number(input.streams[0].nb_read_packets), maxErrorSeconds: 0 });
    assert.equal(v.aac.packets, Number(input.streams[1].nb_read_packets));
    assert.ok(v.aac.packetBytesIdentical);
    assert.equal(v.aac.initialSkipSamples, input.skipSamples);
    assert.equal("1,a," + v.decodedAudio, input.decoded[1]);
    assert.equal(v.timeline.tracks[1].edits[0].mediaTimeTicks, String(input.skipSamples));
  }
  return r;
}
const baseline = () => replay("evidence/2026-12-20T15-32-21-017Z-mkv-mpeg4-aac.json",
  "0d98a82298482f300791d528101ba08619662f5f89744c378462bf30f874ff93");
const corrected = () => replay("evidence/2026-12-20T15-39-37-795Z-mkv-mpeg4-aac.json",
  "bf8f54cc3c08a50a94e786560b20e1c9cf410c810fcfa1d5f4d55492691bcdae");

function sameSettings(a, b) {
  assert.deepEqual(a.inputs, b.inputs);
  assert.deepEqual(a.browser, b.browser);
  for (const [i, job] of a.jobs.entries()) assert.equal(job.plan, b.jobs[i].plan);
  for (const [name, pin] of Object.entries(a.sourcePins)) {
    if (!name.startsWith("scripts/")) assert.equal(b.sourcePins[name], pin, name);
  }
  const first = a.staged.build, second = b.staged.build;
  for (const key of ["config", "sdk", "release", "heapBytes", "mov"])
    assert.deepEqual(first[key], second[key], key);
  assert.deepEqual(first.link.slice(1, -1), second.link.slice(1, -1));
  assert.deepEqual(first.files["config_components.h"], second.files["config_components.h"]);
  assert.notEqual(first.files["within-mkv-mpeg4.wasm"].sha256, second.files["within-mkv-mpeg4.wasm"].sha256);
}

test("rate fix corrects both bitrates but the 720p re-encode still misses the picture gate", async () => {
  const [before, after] = await Promise.all([baseline(), corrected()]);
  sameSettings(before, after);
  assert.equal(before.staged.build.wrapper, after.staged.build.wrapper);
  assert.equal(after.status, "failed-private-mkv-mpeg4-aac");
  assert.deepEqual(after.jobs.map(j => j.validation.quality.actual), [2217007, 2048276]);
  assert.deepEqual(after.jobs.map(j => j.validation.ssim), [0.992943, 0.978161]);
  for (const { validation: v } of after.jobs) {
    assert.deepEqual(v.quality, checkMpeg4RateAndQuality(v.structure.streams[0], v.ssim));
    assert.equal(v.quality.rateWithin15Percent, true);
    assert.equal(v.passed, v.quality.ssimAtLeast098);
  }
});

test("the unbound first HEVC output has no fidelity proof; later high-quality pilot failed rate control", async () => {
  const failed = await replay("evidence/2026-12-20T15-30-31-400Z-mkv-mpeg4-aac.json",
    "e77b0336ca88a094a26d7b26e1f8611094cff0527776fee561affb9696e8764a");
  assert.match(failed.failures[0], /expectedBytes/);
  assert.equal(failed.jobs[1].validation, undefined);
  const r = await baseline();
  assert.deepEqual(r.inputs, failed.inputs);
  assert.deepEqual(r.staged.build, failed.staged.build);
  assert.deepEqual(r.jobs.map(j => j.validation.structure.streams[0].bit_rate), ["2964907", "9516515"]);
  for (const j of r.jobs) {
    const q = checkMpeg4RateAndQuality(j.validation.structure.streams[0], j.validation.ssim);
    assert.ok(q.ssimAtLeast098 && !q.rateWithin15Percent);
  }
});

test("rate accuracy and picture quality are independent gates", () => {
  assert.equal(checkMpeg4RateAndQuality({ bit_rate: "2000000" }, 0.9799).ssimAtLeast098, false);
  assert.equal(checkMpeg4RateAndQuality({ bit_rate: "2300001" }, 1).rateWithin15Percent, false);
  assert.throws(() => checkMpeg4RateAndQuality({ bit_rate: "N/A" }, 1));
  assert.throws(() => checkMpeg4RateAndQuality({ bit_rate: "2000000" }, NaN));
});

test("neither higher-cost decision mode clears the same HEVC quality bar", async () => {
  const [control, rd, trellis] = await Promise.all([
    corrected(),
    replay("evidence/2026-12-20T15-46-59-709Z-mkv-mpeg4-aac-rd.json",
      "c5b5090a0ac64f756bebeee6b1f4e973e9577f6b4d8588aa26eca70eacb8791b"),
    replay("evidence/2026-12-20T15-48-32-081Z-mkv-mpeg4-aac-trellis.json",
      "ba249d014c956dee6f4496c612be001858408bf07e8ef83ea7811cbe6fcaf3c0"),
  ]);
  assert.deepEqual([rd, trellis].map(r => r.staged.build.decisions), ["rd", "trellis"]);
  assert.deepEqual([rd, trellis].map(r => r.jobs[1].validation.ssim), [0.979066, 0.978743]);
  for (const candidate of [rd, trellis]) {
    sameSettings(control, candidate);
    assert.deepEqual(control.staged.build.rateControl, candidate.staged.build.rateControl);
    assert.equal(candidate.status, "failed-private-mkv-mpeg4-aac");
    assert.match(candidate.failures[0], /hevc: bitrate or decoded picture quality failed/);
    for (const [i, { metrics, validation: v }] of candidate.jobs.entries()) {
      assert.deepEqual(v.quality, checkMpeg4RateAndQuality(v.structure.streams[0], v.ssim));
      assert.ok(v.quality.rateWithin15Percent);
      assert.equal(v.quality.ssimAtLeast098, i === 0);
      assert.equal(v.passed, i === 0);
      assert.ok(metrics.elapsedMs > control.jobs[i].metrics.elapsedMs);
    }
  }
});
