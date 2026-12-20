import assert from "node:assert/strict";
import test from "node:test";
import { privateQualificationProfiles, publicProfilesFor } from "../lib/capability-registry.ts";
import { planMediaConversion, selectAutomaticMediaProfile } from "../lib/media-conversion-plan.ts";
import { mediaNativeArguments } from "../lib/media-native-arguments.ts";
import { isVideoFlac, qualifyVideoFlac } from "../lib/video-flac-qualification.ts";
import { verifyAudioClock, verifyCopiedPictures } from "../scripts/lib/check-video-flac.mjs";

test("audio clock allows tick rounding, rejects discontinuities and missing sample counts", async () => {
  const frame = pts => "frame|pts_time=" + pts + "|nb_samples=1024";
  const first = frame("0.000000");
  assert.equal((await verifyAudioClock([first, frame("0.021000")], 48000)).samples, 2048);
  await assert.rejects(verifyAudioClock([first, frame("0.025000")], 48000));
  await assert.rejects(verifyAudioClock([first, "frame|pts_time=0.021000"], 48000));
  await assert.rejects(verifyAudioClock([], 48000));
});

test("video FLAC is loopback only, selected destination, no public profile or staging", () => {
  const candidates = privateQualificationProfiles.filter(p => isVideoFlac(p.id));
  assert.deepEqual(candidates.map(p => p.input), ["mkv", "mp4"]);
  for (const p of candidates) {
    assert.equal(p.public, false);
    assert.ok(!publicProfilesFor(p.input).some(candidate => candidate.id === p.id));
    assert.ok(qualifyVideoFlac("127.0.0.1", p.id, "handle"));
    assert.throws(() => qualifyVideoFlac("example.org", p.id, "handle"));
    assert.throws(() => qualifyVideoFlac("localhost", p.id, "opfs-test"));
    assert.throws(() => qualifyVideoFlac("localhost", p.id, "staged-handle"));
  }
  assert.equal(qualifyVideoFlac("localhost", "mkv-to-mp4", "handle"), false);
});
test("an explicit MP4 audio change must not turn into a plain MKV remux", () => {
  const all = publicProfilesFor("mp4", true);
  const flac = all.find(p => isVideoFlac(p.id));
  const streams = [{ mediaType: "video", codec: "H.264" }, { mediaType: "audio", codec: "AAC" }];
  const source = { streams, metadataSignals: [] };
  const copy = all.find(p => p.public && p.output === "mkv" && p.route === "stream-copy");
  assert.deepEqual(planMediaConversion(copy, source).blockingReasons, []);
  const route = selectAutomaticMediaProfile(flac, all, source);
  assert.equal(route.changed, false);
  assert.equal(route.profile.id, "mp4-to-mkv-flac");
  assert.equal(route.plan.streams[1].action, "re-encode");
});

test("only zero options and general-12 can dispatch video FLAC", () => {
  const args = (profile, abi, option = 0) => mediaNativeArguments(profile, [0, 0, option], [0, 0, 0], [0, 0, 0, 0, 0], abi);
  assert.deepEqual(args(41, "general-12"), [41, ...Array(11).fill(0)]);
  assert.throws(() => args(41, "legacy-specialist-9"));
  assert.throws(() => args(41, "general-12", 1));
  assert.throws(() => args(42, "general-12"));
});
test("only AAC is re-encoded; unsupported and extra streams stop the operation", () => {
  const profile = privateQualificationProfiles.find(p => isVideoFlac(p.id));
  const video = { mediaType: "video", codec: "HEVC" }, audio = { mediaType: "audio", codec: "AAC" };
  const plan = (...streams) => planMediaConversion(profile, { streams });
  const full = plan(video, audio, { mediaType: "subtitle", codec: "SubRip" });
  assert.deepEqual(full.streams.map(s => s.action), ["copy", "re-encode", "copy"]);
  assert.deepEqual(full.blockingReasons, []);
  assert.match(full.metadataSummary, /No seek index/);
  for (const streams of [[video], [audio], [video, audio, audio], [video, video, audio],
    [{ ...video, codec: "AV1" }, audio], [video, { ...audio, codec: "Opus" }],
    [video, audio, { mediaType: "subtitle", codec: "ASS" }]])
    assert.ok(plan(...streams).blockingReasons.length);
});
test("streaming packet oracle rejects altered payloads, missing timestamps, drift and truncation", async () => {
  const packet = { stream: 0, pts: 40000, dts: 0, duration: 40000, hash: "A" };
  const startup = { ...packet, pts: 0, dts: null, hash: "B" };
  async function* stream(...packets) { yield* packets; }
  const compare = (...packets) => verifyCopiedPictures(stream(startup, packet), stream(...packets));
  assert.equal((await compare(startup, packet)).packets, 2);
  for (const mutation of [{ hash: "C" }, { pts: 38999 }, { duration: null }, { dts: null }, { dts: 1001 }])
    await assert.rejects(compare(startup, { ...packet, ...mutation }));
  await assert.rejects(compare(startup));
  await assert.rejects(compare({ ...startup, dts: -40000 }, packet));
});
