// Pinned offline replay of the private codec-only runs. Independent of
// the application's support matrix. Never treat raw output as MP4.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";
const read = file => readFile(new URL("../../" + file, import.meta.url));
const hash = data => createHash("sha256").update(data).digest("hex");
export const cases = [
  ["evidence/2026-12-20T21-23-39-287Z-software-avc.json", "b7183405487328d8d35492e05e6b072e2660dba6eacd00280d95fb60f3226c2d"],
  ["evidence/2026-12-20T21-27-20-204Z-software-avc.json", "bdce12509a7e8843957f32a28b45ea2bc9d6a41da5dd1940b35b5fe06c2e5ef1"],
  ["evidence/2026-12-20T21-30-06-833Z-software-avc.json","9c511f925009897e673e3be0c1e77c956496d088b9ce28425565f294af15887b"],
];
export const highProfile = [
  "evidence/2026-12-21T02-20-13-283Z-software-avc.json", "15c3cae8c4290792ca12e78def526d54115743f24d697fcec958a23f7ecbe7c6",
];

export function verifyAvcRun(r, samples) {
  assert.ok(r.headless && r.windowsHide && r.blank.stable && r.loaded.stable);
  assert.ok(r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  assert.equal(r.conversions, 1);
  assert.deepEqual(r.forbiddenRequests, []);
  assert.deepEqual(r.pageErrors, []);
  assert.equal(r.staged.sourceSha256, "5a5e56636dcabdcf17c1e30f48335b4482bec1408b55e506a14a2cd392b8b020");
  assert.equal(r.staged.sourceBytes, 166717440);
  assert.equal(r.served[0].sha256, r.staged.worker.sha256);
  assert.ok(r.served[0].securityHeadersVerified && r.engineRequests.includes("/" + r.served[0].relative));
  const j = r.avc, m = j.result, v = j.validation;
  assert.ok(!j.publicAcceptance && j.removed && j.after.stable && j.binding.uniquePhysicalMatch);
  assert.ok(!j.binding.nativeConversionUsed && !j.binding.convertedCopyCreated);
  assert.equal(j.binding.logicalBytes, m.outputBytes);
  assert.equal(Number(v.format.size), m.outputBytes);
  assert.equal(m.inputBytes, r.staged.sourceBytes);
  assert.equal(j.selection.contentPayloadsSent, 0);
  assert.deepEqual([m.frames, m.encoder.accepted, m.encoder.packets, m.encoder.closedFrames], [72, 72, 72, 72]);
  assert.ok(m.encoded && m.closed && !m.readerReleaseFailed && m.encoder.closed && !m.encoder.pending && !m.encoder.busy);
  assert.deepEqual([m.pending, m.peakPending], [0, 1]);
  assert.ok(m.encoder.peakQueue <= 1 && m.encoder.peakPacketBytes <= 1048576);
  for (const field of ["maxRead", "maxWrite", "peakQueued"]) assert.ok(m[field] > 0 && m[field] <= 262144);
  const window = summarizeProtectedWindow(samples, { start: j.start, end: j.end }, r.blank.privateBytes);
  for (const [key, value] of Object.entries(window)) assert.deepEqual(j.memory[key], value);
  assert.equal(j.memory.unavailableSamples, 0);
  assert.equal(j.cleanupMiB, (j.after.privateBytes - r.loaded.privateBytes) / 1048576);
  assert.ok(j.cleanupMiB <= 96);

  const c = m.config, [s] = v.streams;
  if (r.avcProfile === "high" || c.codec === "avc1.640028" || s.profile === "High") {
    assert.deepEqual([r.avcProfile, c.codec, s.profile, c.latencyMode, c.bitrate],
      ["high", "avc1.640028", "High", "quality", 4000000]);
    assert.ok(v.packetClock && v.quality && v.bt709);
    assert.equal(v.rateBps, m.outputBytes * 8 / 3);
  }
  assert.deepEqual([c.hardwareAcceleration, c.avc.format, c.width, c.height, c.framerate],
    ["prefer-software", "annexb", 1920, 804, 24]);
  assert.deepEqual([s.codec_name, s.width, s.height, s.pix_fmt, s.nb_read_frames, s.has_b_frames],
    ["h264", 1920, 804, "yuv420p", "72", 0]);
  assert.deepEqual([s.color_range, s.color_space, s.color_transfer, s.color_primaries],
    ["tv", "bt709", "bt709", "bt709"]);
  assert.match(v.decodedCheck, /^SHA256=[a-f0-9]{64}$/);
  const rate = m.outputBytes * 8 / (m.frames / c.framerate);
  const within = Math.abs(rate - c.bitrate) / c.bitrate <= 0.15;
  assert.ok(Number.isFinite(v.ssim) && v.ssim >= 0 && v.ssim <= 1);
  const quality = v.ssim >= 0.98;
  const aggregateClock = s.r_frame_rate === "24/1" && s.avg_frame_rate === "24/1";
  if (v.quality) {
    assert.equal(v.standaloneClock, aggregateClock);
    assert.equal(v.quality.rateWithin15Percent, within);
    assert.equal(v.quality.ssimAtLeast098, quality);
  }
  let packetClock = null;
  if (v.packetClock) {
    assert.deepEqual(v.sps, { frame_mbs_only_flag: 1, num_units_in_tick: 1, time_scale: 48, fixed_frame_rate_flag: 1 });
    assert.equal(m.clockHeaders, 2);
    assert.deepEqual(v.packetClock, { timeBase: "1/1200000", count: 72, durations: [50000], exact24: true, keyframes: [0, 48] });
    packetClock = 24;
  }

  return { mode: c.latencyMode, target: c.bitrate, actual: rate, within, ssim: v.ssim, quality,
    aggregateClock, packetClock, elapsedMs: m.elapsedMs, bytes: m.outputBytes, peakMiB: j.memory.incrementalPrivateMiB,
    valid: j.memory.validSamples, cleanupMiB: j.cleanupMiB, status: r.status };
}
export async function replayAvc([file, pin]) {
  const data = await read(file);
  assert.equal(hash(data), pin);
  const r = JSON.parse(data);
  assert.equal(r.archive.file, file.replace(".json", "-native.json.gz"));
  const raw = await read(r.archive.file);
  assert.equal(hash(raw), r.archive.sha256);
  return verifyAvcRun(r, JSON.parse(gunzipSync(raw, { maxOutputLength: 16 * 1048576 })));
}
