import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { openAsBlob } from "node:fs";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { inspectMediaSource } from "../lib/media-source-inspection.ts";
import { MAX_ELEMENTARY_HEADER_BYTES } from "../lib/elementary-video-inspection.ts";
import { planMediaConversion } from "../lib/media-conversion-plan.ts";
import { conversionProfiles, isPublishedProfile } from "../lib/capability-registry.ts";
import { summarizeProtectedWindow } from "../scripts/lib/mkv-protected-repeat-contract.mjs";

const scan = (bytes, format) => inspectMediaSource(new Blob([bytes]), format);
const fixture = name => openAsBlob(new URL("../fixtures/media/" + name, import.meta.url));

test("raw stream headers give real dimensions, not a guessed duration or source rate, within one read", async () => {
  for (const [name, format, codec, rate] of [
    ["h264-video-source.h264", "h264", "H.264", null],
    ["mpeg2-video-source.m2v", "m2v", "MPEG-2 Video", 24],
    ["mpeg4-video-source.m4v", "m4v", "MPEG-4 Part 2", null],
  ]) {
    const input = await fixture(name), reads = [];
    const bounded = { size: 12 * 1024 ** 3, slice(start, end) {
      assert.ok(end - start <= 65536);
      reads.push([start, end]);
      return input.slice(start, end);
    } };
    const r = await inspectMediaSource(bounded, format);
    assert.deepEqual(reads, [[0, 65536]]);
    assert.equal(r.inspectedBytes, MAX_ELEMENTARY_HEADER_BYTES);
    assert.equal(r.streams.length, 1);
    assert.deepEqual([r.codec, r.width, r.height, r.frameRate], [codec, 640, 360, rate]);
    assert.deepEqual([r.bitrateBps, r.durationSeconds, r.channels], [null, null, null]);
    for (const profile of conversionProfiles.filter(p => p.input === format && isPublishedProfile(p))) {
      const plan = planMediaConversion(profile, r);
      assert.deepEqual(plan.blockingReasons, [], profile.id);
      assert.equal(plan.streams[0].action, profile.route === "stream-copy" ? "copy" : "re-encode");
      assert.match(plan.metadataSummary, /Timestamps are reconstructed/);
    }
  }
});

test("an MPEG-2 sequence extension contributes high dimension bits and rational frame rate", async () => {
  const base = Buffer.from("000001b328016832ffffe118", "hex");
  await assert.rejects(scan(base, "m2v"), /sequence header/);
  const ext = Buffer.from("000001b5148a00010000", "hex");
  ext[6] |= 0x80;
  ext[9] = 0x22;
  const r = await scan(Buffer.concat([base, ext]), "m2v");
  assert.deepEqual([r.width, r.height, r.frameRate], [4736, 360, 16]);
  ext[7] &= 0xfe;
  await assert.rejects(scan(Buffer.concat([base, ext]), "m2v"), /sequence header/);
});

test("H.264 copy uses the nominal progressive rate without labelling it fixed or guessing a missing clock", async () => {
  const route = conversionProfiles.find(p => p.id === "h264-to-mp4");
  const good = await inspectMediaSource(await fixture("h264-video-source.h264"), "h264");
  assert.equal(good.frameRate, null);
  assert.equal(good.streams[0].avcCopyFrameRate, 24);
  const plan = planMediaConversion(route, good);
  assert.deepEqual(plan.blockingReasons, []);
  assert.match(plan.metadataSummary, /constant 24 fps.*Variable timing/);
  // Baseline SPS, POC type 2, progressive video with no VUI timing.
  const noClock = await scan(Buffer.from("000000016742c028da7900", "hex"), "h264");
  assert.equal(noClock.streams[0].avcCopyFrameRate, null);
  assert.match(planMediaConversion(route, noClock).blockingReasons.join(), /progressive.*timing/);
});

test("a renamed container, cut-off SPS and malformed codes never invent a raw stream", async () => {
  const mp4 = Buffer.from("00000018667479706d703432000001b328016832ffffe118000001b5148a00010000", "hex");
  for (const format of ["m2v", "m4v", "h264", "hevc"]) {
    for (const data of [mp4, new Uint8Array(0), Buffer.from("0000016742001f000001010203040506", "hex"),
      Buffer.from("0000014201010100000300000003000000000000000000000000014401", "hex")])
      await assert.rejects(scan(data, format), /Could not confirm/);
  }
});

test("a cropped HEVC sequence declares dimensions, not a source rate of 25 fps", async () => {
  const ue = value => {
    const binary = (value + 1).toString(2);
    return "0".repeat(binary.length - 1) + binary;
  };
  // Main profile, one temporal layer, 4:2:0, four chroma rows cropped.
  const fields = [0, 1, 1920, 1088].map(ue).join("") + "1" + [0, 0, 0, 4, 0, 0, 4].map(ue).join("");
  const payload = Buffer.from(fields.padEnd(Math.ceil(fields.length / 8) * 8, "0").match(/.{8}/g).map(b => parseInt(b, 2)));
  const sps = Buffer.from("00000001420101016000000300900000030000030078", "hex");
  const r = await scan(Buffer.concat([sps, payload]), "hevc");
  assert.deepEqual([r.width, r.height, r.frameRate], [1920, 1080, null]);
  const plan = planMediaConversion(conversionProfiles.find(p => p.id === "hevc-to-webm"), r);
  assert.match(plan.streams[0].detail, /reconstructed 25 fps/);
  assert.deepEqual(plan.blockingReasons, []);
});

test("production raw previews, full decoded frame comparisons and whole-tree measurements replay", async () => {
  const read = file => readFile(new URL("../" + file, import.meta.url));
  const sha = b => createHash("sha256").update(b).digest("hex");
  const bytes = await read("evidence/2026-12-20T14-25-44-885Z-elementary-video.json");
  assert.equal(sha(bytes), "d51056717ef27dcd8f163ac74864c0a3f32b949ab0881008ad93c7207f6031ea");
  const r = JSON.parse(bytes);
  assert.equal(r.status, "passed-elementary-video-preview-and-save");
  assert.ok(r.blank.stable && r.loaded.stable && r.headless);
  assert.deepEqual(r.forbiddenRequests, []);
  assert.deepEqual(r.failures, []);
  assert.ok(r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  const archive = await read(r.archive.file);
  assert.equal(sha(archive), r.archive.sha256);
  const samples = JSON.parse(gunzipSync(archive, { maxOutputLength: 16 * 1048576 }));
  assert.deepEqual(r.jobs.map(j => j.profileId), ["h264-to-mp4", "m2v-to-mpeg-ts", "m4v-to-mp4", "hevc-to-webm"]);
  for (const [i, job] of r.jobs.entries()) {
    const input = r.inputs[i], v = job.validation;
    assert.ok(job.inspectionVerified && job.outputRemoved);
    assert.equal(input.preview.inspectedBytes, 65536);
    assert.equal(v.output.nb_read_frames, input.expected.nb_read_frames);
    assert.notEqual(v.sha256, input.sha256);
    if (input.format === "hevc") {
      assert.deepEqual([v.output.codec_name, v.output.width, v.output.height, v.output.r_frame_rate], ["vp8", 640, 360, "25/1"]);
      assert.notEqual(v.decodedSha256, input.decodedSha256);
    } else assert.equal(v.decodedSha256, input.decodedSha256);
    assert.deepEqual(job.memory, summarizeProtectedWindow(samples, { start: job.start, end: job.end }, r.blank.privateBytes));
    assert.equal(job.cleanupAboveIdleMiB, (job.after.privateBytes - r.loaded.privateBytes) / 1048576);
    assert.ok(job.cleanupAboveIdleMiB <= 96);
    assert.deepEqual([job.metrics.peakPendingOperations, job.metrics.pendingOperations, job.metrics.queuedBytes], [1, 0, 0]);
  }
});
