import assert from "node:assert/strict";
import { openAsBlob } from "node:fs";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { avcEncoderClock, avcCopyClock, MAX_ELEMENTARY_HEADER_BYTES } from "../lib/elementary-video-inspection.ts";
import { readAvcWebm, verifyAvcWebmJob } from "../scripts/lib/avc-webm-evidence.mjs";
import { summarizeProtectedWindow } from "../scripts/lib/mkv-protected-repeat-contract.mjs";

test("the staged source rebuild matched all six browser inputs; the previous random-prefix binary did not", async () => {
  const proof = JSON.parse(await readFile("evidence/2026-12-20-avc-webm-rebuild.json"));
  const { report } = await readAvcWebm(proof.originalBrowserReceipt, proof.originalBrowserReceiptSha256);
  assert.equal(proof.release, false);
  assert.equal(String(proof.original.run), report.staged.build.run);
  assert.equal(proof.original.artifact.digest, "sha256:" + report.staged.archiveSha256);
  assert.equal(proof.rebuild.run, "50692755401");
  assert.ok(proof.rebuild.cleanup && proof.rebuild.outcome === "success");
  assert.deepEqual(proof.identical, report.staged.build.files);
  assert.equal(Object.keys(proof.identical).length, 6);
  const name = "within-avc-webm-solo.wasm";
  assert.deepEqual(proof.failedRebuild.changed, [name]);
  assert.equal(proof.failedRebuild.outcome, "failure");
  assert.notEqual(proof.failedRebuild.wasm.sha256, proof.identical[name].sha256);
});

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

test("VP9 survives both full-size interruption paths and outputs the identical WebM after each", async () => {
  const { report, samples } = await readAvcWebm("evidence/2026-12-20T23-08-29-628Z-avc-webm-vp9-recovery.json",
    "c39a9209de9df835dcd6ba5755a96120109d793a1e08e6d059d7f22226a43815");
  assert.equal(report.status, "passed-private-avc-webm-vp9-recovery");
  assert.deepEqual(report.failures, []);
  const { report: source } = await readAvcWebm(report.webmReference.file, report.webmReference.hash);
  assert.deepEqual(report.staged.build, source.staged.build);
  assert.deepEqual(report.inputs, source.inputs);
  assert.notEqual(report.browserBirth.createdAt, source.browserBirth.createdAt);
  assert.deepEqual(report.jobs.map(j => j.state), ["cancelled", "complete", "error", "complete"]);
  for (const [i, job] of report.jobs.entries()) {
    if (job.state === "complete") {
      verifyAvcWebmJob(report, samples, i);
      assert.deepEqual(job.validation, source.jobs[0].validation);
      continue;
    }
    assert.deepEqual(summarizeProtectedWindow(samples, { start: job.start, end: job.end }, report.blank.privateBytes), job.memory);
    assert.equal(job.memory.unavailableSamples, 0);
    assert.ok(job.emptyOrAbsent && job.outputRemoved && job.after.stable);
    assert.ok((job.after.privateBytes - report.loaded.privateBytes) / 1048576 <= 96);
    assert.deepEqual([job.metrics.pendingOperations, job.metrics.queuedBytes], [0, 0]);
    if (!i) assert.ok(job.acknowledged >= 1048576);
    else assert.match(job.error, /destination rejected a bounded write/i);
  }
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

test("six validated full-size WebM outputs have repeatable pictures and the full 65-second clock", () => {
  const result = JSON.parse(execFileSync(process.execPath, ["scripts/report-avc-webm-repeat.mjs", "--check"],
    { windowsHide: true, maxBuffer: 65536, timeout: 30000 }));
  assert.deepEqual([result.outputs, result.frames, result.release], [6, 9360, false]);
});

test("the revised single-buffer VP8 and unshared VP9 trials recover with identical verified pictures", () => {
  const result = JSON.parse(execFileSync(process.execPath, ["scripts/report-avc-webm-recovery.mjs", "--check"],
    { windowsHide: true, maxBuffer: 65536, timeout: 30000 }));
  assert.deepEqual([result.jobs, result.release], [8, false]);
  assert.ok(Math.abs(result.elapsedReduction - 0.13097718131076064) < 1e-9);
});

test("VP8 cancellation disposed the file and the recovered video matched, but cleanup still disqualifies this series", async () => {
  const { report, samples } = await readAvcWebm("evidence/2026-12-20T23-04-48-697Z-avc-webm-vp8-recovery.json",
    "5e4686ea285d37bd5db8f026c3c9357952fa02982e919fed6bac8a0885da34be");
  const reference = await readAvcWebm(report.webmReference.file, report.webmReference.hash);
  assert.equal(report.status, "failed-private-avc-webm");
  assert.match(report.failures[0], /cleanupAboveIdleMiB/);
  assert.deepEqual(report.jobs.map(j => [j.action, j.state]), [["cancel", "cancelled"], ["save", "complete"]]);
  const [cancel, save] = report.jobs;
  assert.ok(cancel.emptyOrAbsent && cancel.acknowledged >= 1048576 && cancel.outputRemoved);
  assert.deepEqual([cancel.metrics.pendingOperations, cancel.metrics.queuedBytes], [0, 0]);
  assert.deepEqual(save.validation, reference.report.jobs[0].validation);
  assert.ok(save.outputRemoved && report.ownedRuntimeRemoved && report.birthCleanup.allObservedBirthsAbsent);
  for (const job of report.jobs) {
    assert.deepEqual(summarizeProtectedWindow(samples, { start: job.start, end: job.end }, report.blank.privateBytes), job.memory);
    assert.equal(job.memory.unavailableSamples, 0);
  }
  assert.equal((save.after.privateBytes - report.loaded.privateBytes) / 1048576, 105.4375);
  assert.throws(() => verifyAvcWebmJob(report, samples, 1), /cleanupAboveIdleMiB/);
});
