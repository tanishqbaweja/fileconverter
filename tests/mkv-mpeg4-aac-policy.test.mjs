import assert from "node:assert/strict";
import test from "node:test";
import { conversionProfiles, isPublishedProfile } from "../lib/capability-registry.ts";
import { planMediaConversion } from "../lib/media-conversion-plan.ts";
import { qualifyMkvMpeg4Aac, privateMkvMpeg4Preview, MKV_MPEG4_AAC_PROFILE as id } from "../lib/mkv-mpeg4-aac-qualification.ts";

test("only explicit localhost selected-handle jobs can choose the private native encoder", () => {
  assert.ok(qualifyMkvMpeg4Aac(true, "127.0.0.1", id, "handle"));
  assert.equal(qualifyMkvMpeg4Aac(undefined, "site.example", id, "handle"), false);
  for (const args of [[true, "site.example", id, "handle"], [true, "localhost", "mkv-to-mp4", "handle"],
    [true, "localhost", id, "opfs-test"], ["1", "localhost", id, "handle"]])
    assert.throws(() => qualifyMkvMpeg4Aac(...args));
});

test("public fallback stays video only; private plan copies every AAC and rejects incompatible tracks", () => {
  const published = conversionProfiles.find(p => p.id === id), candidate = privateMkvMpeg4Preview(published);
  assert.ok(isPublishedProfile(published) && !isPublishedProfile(candidate));
  const video = { mediaType: "video", codec: "HEVC" }, audio = { mediaType: "audio", codec: "AAC" };
  const plan = (profile, ...tracks) => planMediaConversion(profile, { ...video, streams: [video, ...tracks], metadataSignals: [], notes: [] });
  assert.deepEqual(plan(published, audio).streams.map(s => s.action), ["re-encode", "exclude"]);
  assert.deepEqual(plan(candidate, audio, audio).streams.map(s => s.action), ["re-encode", "copy", "copy"]);
  assert.equal(plan(candidate, audio, video).blockingReasons.length, 1);
  assert.equal(plan(candidate, { ...audio, codec: "MP3" }).blockingReasons.length, 1);
});
