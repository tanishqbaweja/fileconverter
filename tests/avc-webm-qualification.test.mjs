import assert from "node:assert/strict";
import { openAsBlob } from "node:fs";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { avcEncoderClock, avcCopyClock, MAX_ELEMENTARY_HEADER_BYTES } from "../lib/elementary-video-inspection.ts";
import { readAvcWebm, verifyAvcWebmJob } from "../scripts/lib/avc-webm-evidence.mjs";
import { summarizeProtectedWindow } from "../scripts/lib/mkv-protected-repeat-contract.mjs";

function sps(units, scale, reorder = false) {
  // Minimal progressive SPS with VUI timing and explicit reorder bound.
  const bits = n => n.toString(2).padStart(32, "0");
  const fields = ["1", "1", "011", "010", "0", "11", "11", "0", "1", "0000", "1",
    bits(units), bits(scale), "1000", "1", "11111", reorder ? "010" : "1", "010", "1"].join("");
  const result = [66, 192, 40];
  for (const b of fields.padEnd(Math.ceil(fields.length / 8) * 8, "0").match(/.{8}/g)) {
    const value = parseInt(b, 2);
    if (!result.at(-1) && !result.at(-2) && value <= 3) result.push(3);
    result.push(value);
  }
  return Uint8Array.from(result);
}
const stream = params => new Blob([Buffer.from("0000000167", "hex"), params, Buffer.from("00000168f0", "hex")]);

test("the encoder reads only a bounded Annex B prefix and keeps exact rational clocks", async () => {
  for (const [units, scale, expected] of [[1, 48, [24, 1]], [1001, 48000, [24000, 1001]], [1001, 60000, [30000, 1001]]]) {
    let reads = 0;
    assert.deepEqual(await avcEncoderClock({ size: 5 * 1024 ** 3, slice(at, end) {
      assert.deepEqual([at, end], [0, MAX_ELEMENTARY_HEADER_BYTES]);
      reads++;
      return stream(sps(units, scale));
    } }), expected);
    assert.equal(reads, 1);
  }
  const fixture = await openAsBlob(new URL("../fixtures/media/h264-video-source.h264", import.meta.url));
  assert.deepEqual(await avcEncoderClock(fixture), [24, 1]);
});

test("reject an absent or unusable clock before starting Wasm", async () => {
  for (const input of [stream(sps(0, 48)), stream(sps(1, 0)), stream(sps(1, 482)), stream(sps(5, 3)),
    new Blob([Buffer.from("00000018667479706d7034320000016742001f", "hex")]),
    stream(Buffer.from("42c028da7900", "hex")), stream(sps(1, 48).slice(0, -2))])
    await assert.rejects(avcEncoderClock(input));
  const reordered = sps(1, 48, true);
  assert.equal(avcCopyClock(reordered), null);
  assert.deepEqual(await avcEncoderClock(stream(reordered)), [24, 1]);
});

test("the first clock candidate encoded 96 VP8 pictures but failed VP9 packaging", async () => {
  const { report, samples } = await readAvcWebm("evidence/2026-12-20T22-35-09-815Z-avc-webm-default.json",
    "a060701eb90ededf4e2187b7de65e5f8fbebea5e6ccfc9315c3b426cd36b1c33");
  assert.equal(report.status, "failed-private-avc-webm");
  assert.match(report.failures[0], /Unknown bitstream filter 'vp9_superframe'/);
  const a = verifyAvcWebmJob(report, samples, 0), b = verifyAvcWebmJob(report, samples, 1);
  assert.deepEqual([a.state, a.frames, a.fps, a.seconds, a.ssim], ["complete", 96, 24, 4, 0.971199]);
  assert.deepEqual([b.state, b.output, b.ssim], ["error", 384, undefined]);
});

test("both default encoders have the intended clock but VP9 does not clear the cleanup gate", async () => {
  const { report, samples } = await readAvcWebm("evidence/2026-12-20T22-41-29-742Z-avc-webm-matrix.json",
    "adfb4a51d6ce30967a1c42b95cdd0adec008bcba4b9006d53be7aebb5ac0ec01");
  assert.equal(report.status, "failed-private-avc-webm");
  assert.match(report.failures[0], /cleanupAboveIdleMiB <= 96/);
  const vp8 = verifyAvcWebmJob(report, samples, 0);
  assert.deepEqual([vp8.frames, vp8.fps, vp8.seconds], [96, 24, 4]);
  const vp9 = report.jobs[1];
  assert.equal(vp9.state, "complete");
  assert.deepEqual([vp9.validation.clock.count, vp9.validation.clock.fps, vp9.validation.clock.seconds], [96, 24, 4]);
  assert.equal(vp9.validation.pictures.frames, 96);
  assert.ok(vp9.validation.clock.maximumErrorMs <= 0.5 && vp9.outputRemoved);
  const replay = summarizeProtectedWindow(samples, { start: vp9.start, end: vp9.end }, report.blank.privateBytes);
  assert.deepEqual(replay, vp9.memory);
  assert.equal((vp9.after.privateBytes - report.loaded.privateBytes) / 1048576, 101.51953125);
  assert.throws(() => verifyAvcWebmJob(report, samples, 1), /cleanupAboveIdleMiB/);
});

test("a 15 fps cap drops 36 pictures, while a 30 fps ceiling does not duplicate input pictures", async () => {
  const { report, samples } = await readAvcWebm("evidence/2026-12-20T22-43-35-232Z-avc-webm-caps.json",
    "50c81d5b10dcf8d3d07c4d7602782f7e255c29c93331158f0dcac85a0654ae0b");
  assert.equal(report.status, "passed-private-avc-webm-caps");
  assert.deepEqual(report.failures, []);
  const rows = report.jobs.map((_, i) => verifyAvcWebmJob(report, samples, i));
  assert.deepEqual(rows.map(j => [j.cap, j.fps, j.frames, j.seconds, j.workers]), [
    [15, 15, 60, 4, 6], [30, 24, 96, 4, 6],
  ]);
  assert.deepEqual(rows.map(j => j.peakMiB), [243.7265625, 249.80078125]);
});

test("the unshared single-codec-thread package passes both defaults and both rate caps on the same page", async () => {
  const { report, samples } = await readAvcWebm("evidence/2026-12-20T22-51-15-526Z-avc-webm-matrix.json",
    "bde127aaacc61e142612342614a5efe4f4a3bf071b9ed46f206a4f440adb1d5f");
  assert.equal(report.status, "passed-private-avc-webm-matrix");
  assert.deepEqual(report.failures, []);
  assert.equal(report.conversions, 4);
  const rows = report.jobs.map((_, i) => verifyAvcWebmJob(report, samples, i));
  assert.deepEqual(rows.map(j => [j.mode, j.workers, j.frames, j.fps, j.seconds]), [
    ["solo", 2, 96, 24, 4], ["solo", 2, 96, 24, 4], ["solo", 2, 60, 15, 4], ["solo", 2, 96, 24, 4],
  ]);
  assert.equal(Math.max(...rows.map(r => r.peakMiB)), 104.5234375);
  assert.equal(Math.max(...rows.map(r => r.cleanupMiB)), 37.8828125);
  const invalid = structuredClone(report);
  invalid.jobs[0].validation.clock.maximumErrorMs = 1;
  assert.throws(() => verifyAvcWebmJob(invalid, samples, 0));
  const result = JSON.parse(execFileSync(process.execPath, ["scripts/report-avc-webm.mjs", "--check"],
    { windowsHide: true, maxBuffer: 65536, timeout: 30000 }));
  assert.deepEqual([result.rows, result.sessions, result.publicAcceptance], [10, 4, false]);
});

test("the first VP8 stress output passed picture checks but could not establish the complete process tree", async () => {
  const { report, samples } = await readAvcWebm("evidence/2026-12-20T22-57-48-292Z-avc-webm-vp8-stress.json",
    "3af62fe85b6e993af461e4be38cc492f3f96fd7e01c16c3cb973aed67d86875f");
  assert.equal(report.status, "failed-private-avc-webm");
  assert.equal(report.jobs.length, 1);
  const [job] = report.jobs;
  assert.equal(job.state, "complete");
  assert.equal(job.validation.clock.count, 1560);
  assert.equal(job.validation.clock.seconds, 65);
  assert.equal(job.validation.pictures.frames, 1560);
  assert.equal(job.validation.sha256, "622158662dd0c112d44110cfde21b431631debdd71e000c2848e79fa2a524f61");
  const window = { start: job.start, end: job.end };
  assert.deepEqual(summarizeProtectedWindow(samples, window, report.blank.privateBytes), job.memory);
  assert.deepEqual([job.memory.validSamples, job.memory.unavailableSamples], [149, 1]);
  const unavailable = samples.find(row => row.sequence === 272);
  assert.deepEqual([unavailable.privateBytes, unavailable.rssBytes, unavailable.processes], [null, null, null]);
  assert.equal(unavailable.sampleError, "Birth query process unavailable");
  assert.ok(report.ownedRuntimeRemoved && job.outputRemoved && report.birthCleanup.allObservedBirthsAbsent);
  assert.throws(() => verifyAvcWebmJob(report, samples, 0));
});
