import assert from "node:assert/strict";
import test from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile } from "node:fs/promises";
import { checkAudioProof, checkPreservation, checkStorage, requireVideoFlacRecovery } from "../scripts/lib/check-video-flac-original.mjs";

test("full trace retains the unclassified new child, late peak and failed teardown", async () => {
  const { stdout } = await promisify(execFile)(process.execPath, ["scripts/report-video-flac-original.mjs", "--check"],
    { windowsHide: true, timeout: 30000 });
  const r = JSON.parse(stdout);
  assert.deepEqual([r.validSamples, r.missingSamples, r.overLimitSamples], [1459, 0, 8]);
  assert.deepEqual([r.incrementalMiB, r.processesAtPeak[0].role, r.processesAtPeak[0].privateMiB],
    [380.305, "unknown", 271.289]);
  assert.equal(r.completedSaves, 0);
  assert.equal(r.terminalState, "cancelled");
  assert.ok(r.partialOutputRemoved && !r.runtimeRemoved && r.originalUnchanged);
});

test("an unmodified real quota above 12 GiB and a page estimate covering the entire output are both mandatory", () => {
  const page = { usage: 0, quota: 10 * 1024 ** 3 }, origin = { usage: 0, quota: 13 * 1024 ** 3, overrideActive: false };
  const result = checkStorage(page, origin);
  assert.equal(result.maximumOutputBytes, 2958573265 + 7107834600 + 512 * 1048576);
  assert.throws(() => checkStorage(page, { ...origin, overrideActive: true }));
  assert.throws(() => checkStorage(page, { ...origin, usage: 1024 ** 3 }));
  assert.throws(() => checkStorage({ ...page, quota: result.maximumOutputBytes - 1 }, origin));
  assert.throws(() => checkStorage({ ...page, quota: Infinity }, origin));
});

test("full FLAC gate requires matching independent recovery engine, worker, source and browser", async () => {
  const r = JSON.parse(await readFile(new URL("../evidence/2026-12-20T18-20-17-022Z-video-flac.json", import.meta.url)));
  await requireVideoFlacRecovery(r);
  const worker = "workers/media-remux.ts";
  await assert.rejects(requireVideoFlacRecovery({ ...r, sourcePins: { ...r.sourcePins, [worker]: "wrong" } }), /media-remux/);
  await assert.rejects(requireVideoFlacRecovery({ ...r, browser: {} }));
});

test("full six-channel PCM must keep the declared startup, clock, extent and canonical samples exactly", () => {
  const clock = { firstUs: 0, samples: 592319550, maxDriftUs: 900 };
  const pcm = "SHA256=" + "1".repeat(64);
  const proof = { sourceClock: clock, outputClock: clock, sourcePcm: pcm, outputPcm: pcm };
  assert.equal(checkAudioProof(proof).pcmBytes, 7107834600);
  for (const edit of [{ firstUs: 1 }, { maxDriftUs: 1001 }, { samples: clock.samples + 5058 }, { samples: clock.samples - 1 }])
    assert.throws(() => checkAudioProof({ ...proof, outputClock: { ...clock, ...edit } }));
  assert.throws(() => checkAudioProof({ ...proof, outputPcm: "SHA256=" + "2".repeat(64) }));
});

test("a plausible file size does not excuse wrong tracks, lost tags, language or presentation flags", () => {
  const disposition = { default: 1, forced: 1 };
  const before = { format: { format_name: "matroska,webm", size: "2958573265", duration: "12340.096",
    tags: { TITLE: "x", encoder: "writer" } }, chapters: [], streams: [
    { index: 0, codec_name: "hevc", width: 1920, height: 804, profile: "Main", r_frame_rate: "24/1", time_base: "1/1000", disposition },
    { index: 1, codec_name: "aac", profile: "HE-AAC", sample_rate: "48000", channels: 6, channel_layout: "5.1",
      tags: { language: "hin" }, disposition },
    { index: 2, codec_name: "subrip", tags: { language: "eng" }, disposition: { default: 0 } },
    { index: 3, codec_name: "png", width: 250, height: 140, disposition: { attached_pic: 1 }, tags: { filename: "picture.png" } },
  ] };
  const after = structuredClone(before);
  after.format = { format_name: "matroska,webm", size: "5000000000", tags: { title: "x", encoder: "new" } };
  Object.assign(after.streams[1], { codec_name: "flac", bits_per_raw_sample: "16" });
  after.streams[3].tags.filename = "cover.png";
  const check = () => checkPreservation(before, after, 5000000000);
  assert.deepEqual(check().changes, []);
  after.streams[2].tags.language = "und";
  after.streams[0].disposition.forced = 0;
  after.format.tags.title = "other";
  assert.deepEqual(check().changes, ["0:disposition:forced", "1:disposition:forced", "2:tag:language", "container:title"]);
  after.streams.pop();
  assert.throws(check);
});
