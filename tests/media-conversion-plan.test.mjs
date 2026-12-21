import assert from "node:assert/strict";
import test from "node:test";
import { conversionProfiles, publicProfilesFor } from "../lib/capability-registry.ts";
import { MP4_IVF_LIMITS, mp4IvfCodec, mp4IvfProblem } from "../lib/mp4-ivf.ts";
import { privateHevcMovPreview, requireIsoClock } from "../lib/mkv-iso-clock-qualification.ts";
import { addMkvPickerCandidate } from "../lib/mkv-picker-qualification.ts";
import {
  initialMkvCopyProfile,
  chapterCopyAlternative,
  m4aCopyAlternative,
  initialMkvBatchProfile,
  mkvMovSourceProblem,
  mediaOutputFamily,
  planMediaConversion,
  planMediaBatch,
  planMpeg2Conversion,
  selectAutomaticMediaProfile,
} from "../lib/media-conversion-plan.ts";

function profile(id) {
  const result = conversionProfiles.find((candidate) => candidate.id === id);
  assert.ok(result, `Missing profile ${id}`);
  return result;
}

test("AAC trim, language and rate apply to the right MKV audio track, never to the held writer", () => {
  const aac = stream("audio", "AAC");
  const dual = inspection([stream("video", "H.264"),
    { ...aac, sampleRateHz: 48000, languageTag: "spa", codecDelayNs: 21333333 },
    { ...aac, sampleRateHz: 44100, languageTag: "fra", codecDelayNs: 23219955 },
  ]);
  const held = profile("mkv-to-mp4");
  const options = addMkvPickerCandidate("mkv", publicProfilesFor("mkv"), conversionProfiles);
  for (const id of ["mkv-to-mov", "mkv-to-3gp", "mkv-to-mp4"]) {
    const result = planMediaConversion(options.find(p => p.id === id), dual);
    assert.deepEqual(result.blockingReasons, []);
    assert.match(result.streams[1].presentationNotes.join(" "), /21\.333 ms.*edit list.*spa.*48,000 Hz/);
    assert.match(result.streams[2].presentationNotes.join(" "), /23\.220 ms.*edit list.*fra.*44,100 Hz/);
    assert.ok(!result.streams[1].dropsAudioTrim && !result.streams[2].dropsAudioTrim);
  }
  assert.equal(planMediaConversion(held, dual).streams[1].presentationNotes, undefined);
  assert.ok(!publicProfilesFor("mkv").some(p => p.id === held.id));
});

test("3GP elementary M4V is lossless video only, never a fallback for AVC or H.263", () => {
  const id = "3gp-to-m4v";
  const route = publicProfilesFor("3gp").find(p => p.id === id);
  assert.ok(route);
  assert.equal(route.maxTestedBytes, 173_294_378);
  assert.equal(route.route, "stream-copy");
  assert.match(route.metadataLimitations.join(" "), /cannot preserve container packet timestamps/);
  const plan = video => planMediaConversion(route, inspection([stream("video", video), stream("audio", "AAC")]));
  assert.deepEqual(plan("MPEG-4 Part 2").streams.map(s => s.action), ["copy", "exclude"]);
  for (const codec of ["H.264", "H.263"]) assert.equal(plan(codec).streams[0].action, "reject");
});

test("chapter preservation is opt-in, public, size-qualified and covers every file", () => {
  const list = { ...inspection([stream("video", "H.264"), stream("audio", "AAC")]),
    chapters: { kind: "iso-list", entries: 2 } };
  const plain = inspection(list.streams);
  const ts = profile("mp4-to-mpeg-ts"), mkv = profile("mp4-to-mkv");
  const offer = (second, size = 1000, candidate = mkv, selected = ts) =>
    chapterCopyAlternative(selected, [candidate], [plain, second], [{ size: 1 }, { size }]);
  assert.equal(offer(list), mkv);
  assert.equal(offer(plain), null);
  assert.equal(offer(list, mkv.maxTestedBytes + 1), null);
  assert.equal(offer(list, 10, { ...mkv, public: false }), null);
  assert.equal(offer(list, 10, { ...mkv, publicationHold: {} }), null);
  assert.equal(offer(list, 10, mkv, profile("mp4-to-m4a")), null);
  assert.equal(offer({ ...list, streams: [...list.streams, stream("subtitle", "tx3g")] }), null);
});

test("attachments are not streams and follow the chosen cover policy, including batch counts", () => {
  const source = inspection([stream("audio", "AAC")]);
  const picture = { ...source, matroskaAttachments: [{ kind: "PNG", bytes: 25923 }] };
  const oversized = { ...source, matroskaAttachments: [{ kind: "JPEG", bytes: 4194305 }] };
  const font = { ...source, matroskaAttachments: [{ kind: "font", bytes: 6443 }] };
  const m4a = profile("mkv-to-m4a"), flac = profile("mkv-to-flac");
  const m = planMediaConversion(m4a, picture);
  assert.equal(m.streams.length, 1);
  assert.equal(m.attachments[0].action, "exclude");
  const f = planMediaConversion(flac, picture);
  assert.equal(f.attachments[0].action, "verify");
  assert.match(f.attachments[0].detail, /first valid JPEG or PNG/);
  assert.equal(planMediaConversion(flac, oversized).attachments[0].action, "exclude");
  assert.equal(planMediaConversion(flac, font).attachments[0].action, "exclude");
  assert.equal(planMediaConversion(profile("webm-to-mkv"), font).attachments[0].action, "verify");
  const batch = planMediaBatch(flac, [source, picture, oversized, font]);
  assert.equal(batch.exclusions, 2);
  assert.equal(batch.deferred, 1);
  assert.equal(batch.rejected, 0);
});

test("a chapter-only exclusion counts once per file and MKV verifies without promising a copy", () => {
  const source = inspection([stream("video", "H.264"), stream("audio", "AAC")]);
  const list = { ...source, chapters: { kind: "iso-list", entries: 2 } };
  const track = { ...source, chapters: { kind: "iso-track" } };
  const ts = planMediaBatch(profile("mp4-to-mpeg-ts"), [source, list, track]);
  assert.equal(ts.exclusions, 2);
  assert.equal(ts.plans[0].chapters, undefined);
  assert.ok(ts.plans[1].streams.every(s => s.action === "copy"));
  assert.equal(ts.plans[1].chapters.action, "exclude");
  assert.match(ts.plans[1].chapters.label, /2 listed/);
  assert.match(ts.plans[2].chapters.label, /linked text/);
  const mkv = planMediaBatch(profile("mp4-to-mkv"), [source, list, track]);
  assert.equal(mkv.exclusions, 0);
  assert.equal(mkv.deferred, 2);
  assert.equal(mkv.plans[1].chapters.action, "verify");
  const audio = planMediaBatch(profile("mkv-to-m4a"), [source, { ...source, chapters: { kind: "matroska-index" } }]);
  assert.equal(audio.exclusions, 2);
  assert.equal(audio.plans[1].chapters.action, "exclude");
});

function stream(mediaType, codec) {
  return {
    mediaType,
    codec,
    durationSeconds: 10,
    bitrateBps: null,
    sampleRateHz: mediaType === "audio" ? 48_000 : null,
    channels: mediaType === "audio" ? 2 : null,
    channelLayout: mediaType === "audio" ? "Stereo" : null,
    bitsPerSample: null,
    width: mediaType === "video" ? 1920 : null,
    height: mediaType === "video" ? 1080 : null,
    frameRate: mediaType === "video" ? 30 : null,
  };
}

function inspection(streams, metadataSignals = []) {
  const primary = streams[0];
  return {
    mediaType: primary.mediaType === "audio" ? "audio" : "video",
    container: "test",
    codec: primary.codec,
    durationSeconds: 10,
    bitrateBps: null,
    sampleRateHz: primary.sampleRateHz,
    channels: primary.channels,
    channelLayout: primary.channelLayout,
    bitsPerSample: null,
    width: primary.width,
    height: primary.height,
    frameRate: primary.frameRate,
    streams,
    metadataSignals,
    notes: [],
    inspectedBytes: 100,
    maximumInspectionBytes: 1024,
  };
}

test("MP4 IVF copies only the first video and enforces its own codec's tested file size", () => {
  const route = publicProfilesFor("mp4").find(p => p.id === "mp4-to-ivf");
  assert.equal(route.route, "stream-copy");
  assert.equal(route.maxTestedBytes, 170007911);
  assert.deepEqual(MP4_IVF_LIMITS, { AV1:148917852, VP9:170007911 });
  assert.doesNotMatch([...route.metadataLimitations, ...route.fidelityLimitations].join(" "), /VP8/);
  for (const [codec, size] of Object.entries(MP4_IVF_LIMITS)) {
    const source = inspection([stream("audio", "AAC"), stream("video", codec), stream("video", "H.264")]);
    assert.equal(mp4IvfCodec(source), codec);
    assert.equal(mp4IvfProblem({size}, source), null);
    for (const invalid of [0, -1, NaN, 1.5, Infinity, size+1])
      assert.ok(mp4IvfProblem({size:invalid}, source)?.includes(size.toLocaleString("en-US")));
    const result = planMediaConversion(route, source);
    assert.deepEqual(result.blockingReasons, []);
    assert.deepEqual(result.streams.map(s => s.action), ["exclude", "copy", "exclude"]);
  }
  assert.ok(mp4IvfProblem({size:1024}, null));
  for (const codec of ["H.264","VP8","HEVC","Unknown"]) {
    const bad = inspection([stream("video",codec), stream("video","AV1")]);
    assert.equal(mp4IvfCodec(bad), null);
    assert.match(mp4IvfProblem({size:1},bad), /AV1 or VP9/);
    assert.ok(planMediaConversion(route, bad).blockingReasons.length);
  }
});

test("initial MKV suggestions preserve all detected audio/video and respect the evidence size", () => {
  const candidates = publicProfilesFor("mkv");
  const source = inspection([stream("video", "H.264"), stream("audio", "AAC"), stream("subtitle", "SubRip")]);
  const mp4 = profile("mkv-to-mp4-avc");
  assert.equal(initialMkvCopyProfile(candidates, source, mp4.maxTestedBytes), mp4);
  assert.equal(initialMkvCopyProfile(candidates.filter(p => p.id !== mp4.id), source, 936003)?.id, "mkv-to-mov");
  assert.equal(initialMkvCopyProfile(candidates, source, 2958573265), mp4);
  assert.equal(initialMkvCopyProfile(candidates, source, 5420421372), null);
  assert.equal(initialMkvCopyProfile(candidates, inspection([stream("video","HEVC"),stream("audio","AAC")]), 2958573265), null);
  assert.equal(initialMkvCopyProfile(candidates, inspection([stream("video", "Theora"), stream("audio", "Vorbis")]), 65536)?.id, "mkv-to-ogv");
  assert.equal(initialMkvCopyProfile(candidates, inspection([stream("video", "VP9"), stream("audio", "Opus")]), 65536)?.id, "mkv-to-webm-av1");
  assert.equal(initialMkvCopyProfile(candidates, inspection([stream("video", "VP9"), stream("audio", "AAC")]), 65536), null);
  assert.equal(initialMkvCopyProfile(candidates, inspection([stream("audio", "AAC")]), 65536), null);
  assert.equal(initialMkvCopyProfile([{ ...profile("mkv-to-mp4"), public: true, automatedTestStatus: "passed" }], source, 65536), null);
});

test("a batch needs a common copy route within each file's tested size, without an AAC trim change", () => {
  const profiles = publicProfilesFor("mkv");
  const aac = stream("audio", "AAC"), avc = stream("video", "H.264"), hevc = stream("video", "HEVC");
  const first = inspection([avc, aac]);
  const second = inspection([hevc, aac]);
  const withDelay = inspection([hevc, { ...aac, codecDelayNs: 21333333 }]);
  const files = [{ size: 30000 }, { size: 40000 }];
  assert.equal(initialMkvBatchProfile(profiles, [first, second], files)?.id, "mkv-to-mpeg-ts");
  assert.equal(initialMkvBatchProfile(profiles, [first, first], files)?.id, "mkv-to-mp4-avc");
  assert.equal(initialMkvBatchProfile(profiles, [first, withDelay], files), null);
  assert.equal(initialMkvBatchProfile(profiles, [first], files), null);
  assert.equal(initialMkvBatchProfile(profiles, [first, second], [files[0], { size: 2958573265 }]), null);
  assert.equal(initialMkvCopyProfile(profiles, withDelay, 40000), null);
  const ts = planMediaBatch(profile("mkv-to-mpeg-ts"), [first, withDelay]);
  assert.equal(ts.trimChanges, 1);
  assert.equal(ts.plans[0].streams[1].dropsAudioTrim, undefined);
  assert.match(ts.plans[1].streams[1].presentationNotes[0], /skip 21\.333 ms/);
  assert.equal(ts.rejected, 0);
  const blocked = planMediaBatch(profile("mkv-to-h264"), [first, withDelay]);
  assert.equal(blocked.rejected, 1);
  assert.equal(blocked.firstRejected, 1);
  assert.equal(blocked.exclusions, 2);
  assert.equal(planMediaBatch(profile("mkv-to-webm"), [first, second]).reencoded, 2);
});

test("AAC preroll is not silently dropped by an automatic MKV video choice", () => {
  const video = stream("video", "H.264"), audio = stream("audio", "AAC");
  const plain = inspection([video, audio]);
  const delayed = inspection([video, audio, { ...audio, codecDelayNs: 21333333 }]);
  const candidates = publicProfilesFor("mkv");
  assert.equal(initialMkvCopyProfile(candidates, delayed, 936003)?.id, "mkv-to-mp4-avc");
  assert.equal(initialMkvBatchProfile(candidates, [plain, delayed], [{ size: 900000 }, { size: 936003 }])?.id, "mkv-to-mp4-avc");
  assert.equal(initialMkvCopyProfile(candidates, delayed, 163327854)?.id, "mkv-to-mp4-avc");
  assert.equal(initialMkvCopyProfile(candidates, delayed, 5420421372), null);
  for (const id of ["mkv-to-mov", "mkv-to-3gp"]) {
    const published = profile(id);
    assert.match(published.fidelityLimitations.join(" "), /preserves declared AAC startup trim.*edit list/);
    const batch = planMediaBatch(published, [plain, delayed]);
    assert.equal(batch.trimChanges, 0);
    const changed = batch.plans[1].streams;
    assert.equal(changed[1].dropsAudioTrim, undefined);
    assert.equal(changed[2].dropsAudioTrim, undefined);
    assert.match(changed[2].presentationNotes[0], /Preserve the 21\.333 ms.*edit list/);
    assert.ok(published.browserRequirements.includes("WebAssembly JSPI"));
    assert.ok(published.browserRequirements.includes("BYOB byte streams"));
  }
});

test("the MKV-to-MOV worker preflight rejects the failed codec even later in a batch or stream list", () => {
  const avc = stream("video", "H.264/AVC"), hevc = stream("video", "HEVC/H.265"), audio = stream("audio", "AAC");
  assert.equal(mkvMovSourceProblem(inspection([avc, audio])), null);
  for (const tracks of [[hevc, audio], [avc, audio, hevc]]) {
    const source = inspection(tracks);
    assert.match(mkvMovSourceProblem(source), /HEVC.*timing.*trim/);
    assert.ok(planMediaConversion(profile("mkv-to-mov"), source).blockingReasons.includes(mkvMovSourceProblem(source)));
    assert.notEqual(initialMkvCopyProfile(publicProfilesFor("mkv"), source, 65536)?.id, "mkv-to-mov");
    assert.deepEqual(planMediaConversion(profile("mkv-to-mpeg-ts"), source).blockingReasons, []);
  }
  assert.ok(mkvMovSourceProblem(null));
});

test("only the separate local HEVC MOV engine can plan the protected codec and retain AAC trim", () => {
  const id = "mkv-to-mov", original = profile(id), candidate = privateHevcMovPreview(original);
  const video = stream("video", "HEVC/H.265"), audio = { ...stream("audio", "AAC"), codecDelayNs: 105375000 };
  const tracks = inspection([video, audio, stream("subtitle", "SubRip")]);
  assert.equal(candidate.public, false);
  assert.ok(candidate.browserRequirements.includes("WebAssembly JSPI"));
  assert.ok(candidate.browserRequirements.includes("BYOB byte streams"));
  assert.match(candidate.metadataLimitations.join(" "), /website tags.*not retained/);
  assert.ok(planMediaConversion(original, tracks).blockingReasons.length);
  assert.ok(planMediaConversion(profile("mkv-to-3gp"), tracks).blockingReasons.length);
  const plan = planMediaConversion(candidate, tracks);
  assert.deepEqual(plan.blockingReasons, []);
  assert.deepEqual(plan.streams.map(s => s.action), ["copy", "copy", "exclude"]);
  assert.match(plan.streams[1].presentationNotes[0], /105\.375 ms/);
  for (const invalid of [[video, stream("video", "H.264")], [video, stream("audio", "Opus")], [audio]])
    assert.ok(planMediaConversion(candidate, inspection(invalid)).blockingReasons.length);
  assert.equal(requireIsoClock("hevc-mov", "localhost", id, "handle"), "hevc-mov");
  for (const args of [["localhost", "mkv-to-3gp", "handle"], ["localhost", id, "opfs-test"], ["example.org", id, "handle"]])
    assert.throws(() => requireIsoClock("hevc-mov", ...args));
});

test("a file-specific rotation warning distinguishes dropped metadata from copied video", () => {
  const video = { ...stream("video", "H.264"), matroskaVideoPresentation: { rotation: 90, color: { matrix: 1 } } };
  const source = inspection([video, stream("audio", "AAC")]);
  for (const [id, destination] of [["mkv-to-flv", "FLV"], ["mkv-to-mpeg-ts", "MPEG-TS"], ["mkv-to-h264", "H.264 elementary"]]) {
    const plan = planMediaConversion(profile(id), source);
    assert.equal(plan.streams[0].action, "copy");
    assert.deepEqual(plan.blockingReasons, []);
    const [rotation, color] = plan.streams[0].presentationNotes;
    assert.ok(rotation.includes(`This ${destination} route drops that metadata`));
    assert.match(rotation, /90° counterclockwise.*pixels are not rotated/);
    assert.match(color, /declares color.*does not verify/);
    assert.equal(plan.streams[1].presentationNotes, undefined);
  }
  for (const id of ["mkv-to-mov", "mkv-to-3gp"]) {
    const plan = planMediaConversion(profile(id), source);
    assert.match(plan.streams[0].presentationNotes[0], /can retain compatible rotation.*muxer checks/);
    assert.doesNotMatch(plan.streams[0].presentationNotes[0], /drops|guarantee/);
  }
});

test("rotation notes never infer source facts or promises for excluded, blocked or unverified tracks", () => {
  const rotated = { ...stream("video", "H.264"), isoVideoPresentation: { rotation: 270, pixelAspect: [1, 1] } };
  const plain = stream("video", "H.264");
  const audio = stream("audio", "AAC");
  const flv = profile("mp4-to-flv");
  const second = planMediaConversion(flv, inspection([plain, rotated, audio]));
  assert.deepEqual(second.streams.map(({ presentationNotes }) => presentationNotes), [undefined, undefined, undefined]);
  const incompatible = planMediaConversion(flv, inspection([rotated, stream("audio", "Opus")]));
  assert.ok(incompatible.blockingReasons.length);
  assert.equal(incompatible.streams[0].presentationNotes, undefined);
  const pending = planMediaConversion(profile("mp4-to-mkv"), inspection([rotated, audio]));
  assert.match(pending.streams[0].presentationNotes[0], /270° counterclockwise.*cannot confirm/);
  const nonflat = { ...plain, matroskaVideoPresentation: { rotation: "other", displaySize: { width: 4, height: 3, unit: "ratio" } } };
  const transform = planMediaConversion(profile("mkv-to-flv"), inspection([nonflat, audio]));
  assert.match(transform.streams[0].presentationNotes[0], /not a simple rotation.*cannot confirm/);
  assert.match(transform.streams[0].presentationNotes[1], /declares display geometry.*does not verify/);
});

test("IVF, AVI and OGV copy routes warn about a drop without changing codec or publication policy", () => {
  const video = { ...stream("video", "VP9"), matroskaVideoPresentation: { rotation: -90 } };
  assert.match(planMediaConversion(profile("mkv-to-ivf"), inspection([video])).streams[0].presentationNotes[0], /90° clockwise.*IVF route drops/);
  for (const [id, codec, format] of [["mkv-to-ogv", "Theora", "OGV"], ["mp4-to-avi", "MPEG-4 Part 2", "AVI"]]) {
    const destination = profile(id);
    const plan = planMediaConversion(destination, inspection([{ ...video, codec }]));
    assert.equal(plan.streams[0].action, "copy");
    assert.deepEqual(plan.blockingReasons, []);
    assert.match(plan.streams[0].presentationNotes[0], new RegExp(`${format} route drops.*pixels are not rotated`));
    assert.ok(destination.metadataLimitations.some(note => note.includes("drops source display-rotation metadata with a warning")));
  }
  assert.equal(profile("mkv-to-avi").public, false);
  const encoded = planMediaConversion(profile("avi-to-ogv"), inspection([{ ...video, codec: "MPEG-4 Part 2" }]));
  assert.equal(encoded.streams[0].action, "re-encode");
  assert.match(encoded.streams[0].presentationNotes[0], /cannot confirm/);
});

test("private MPEG-2 plan encodes first video, copies each compatible audio and defers other streams without silent exclusion", () => {
  const source = inspection([stream("video", "HEVC/H.265"), stream("audio", "AAC"), stream("audio", "MP3"),
    stream("subtitle", "ASS subtitle"), stream("video", "AV1"), stream("audio", "unknown")], ["Attachments", "Chapters", "Tags"]);
  const plan = planMpeg2Conversion(source);
  assert.deepEqual(plan.blockingReasons, []);
  assert.deepEqual(plan.streams.map(row => row.action), ["re-encode", "copy", "copy", "verify", "verify", "verify"]);
  assert.match(plan.streams[0].detail, /MPEG-2.*4 Mbps.*source dimensions/);
  assert.match(plan.streams[0].detail, /VFR.*full-range.*changing dimensions/);
  assert.match(plan.streams[1].detail, /not re-encoded/); assert.match(plan.streams[3].detail, /explicit exclusion warning/);
  assert.match(plan.metadataSummary, /not a complete metadata inventory/); assert.match(plan.metadataSummary, /8 MiB.*4096-entry\/2 MiB.*1024-entry/);
  const privateProfile = { id: "mkv-to-mp4-mpeg2", input: "mkv", output: "mp4", engine: "ffmpeg-video", route: "re-encode", public: false };
  assert.deepEqual(planMediaConversion(privateProfile, source), plan);
  assert.equal(conversionProfiles.some(candidate => candidate.id === privateProfile.id && candidate.public), false, "This plan does not publish a route");
  assert.equal(mediaOutputFamily("mp4-mpeg2"), "mp4");
});

test("private MPEG-2 preflight rejects unavailable decoding, known invalid geometry, absent video and excessive stream counts", () => {
  assert.match(planMpeg2Conversion(inspection([stream("video", "AV1")])).blockingReasons.join(" "), /no AV1 video decoder/);
  assert.ok(planMpeg2Conversion(inspection([stream("audio", "AAC")])).blockingReasons.some(reason => /requires a video/.test(reason)));
  for (const geometry of [{ width: 1919 }, { height: 1081 }, { width: 4098 }, { height: 2162 }, { width: 1 }])
    assert.ok(planMpeg2Conversion(inspection([{ ...stream("video", "HEVC"), ...geometry }])).blockingReasons.length > 0);
  const unknown = { ...stream("video", "HEVC"), width: null, height: null, frameRate: null };
  assert.deepEqual(planMpeg2Conversion(inspection([unknown])).blockingReasons, [], "Unavailable header fields remain subject to native checks, not invented values");
  const oversized = planMpeg2Conversion(inspection(Array.from({ length: 33 }, () => stream("video", "HEVC"))));
  assert.equal(oversized.streams.length, 32); assert.match(oversized.blockingReasons.join(" "), /not silently truncated/);
});

test("private MPEG-2 options match runtime guards and refuse unsupported settings instead of describing defaults", () => {
  const source = inspection([stream("video", "H.264/AVC")]);
  const automatic = { codec: "automatic", maxWidth: 0, bitRateBps: 0, frameRateFps: 0, quality: "automatic" };
  assert.deepEqual(planMpeg2Conversion(source, undefined, { ...automatic, bitRateBps: 4000000 }).blockingReasons, []);
  for (const change of [{ maxWidth: 641 }, { bitRateBps: 123456 }, { frameRateFps: 23 }, { codec: "mpeg4" }, { quality: "unknown" }])
    assert.ok(planMpeg2Conversion(source, undefined, { ...automatic, ...change }).blockingReasons.length > 0);
  const controlled = planMpeg2Conversion(source, undefined, { ...automatic, maxWidth: 320, bitRateBps: 1000000, frameRateFps: 15, quality: "higher" });
  assert.deepEqual(controlled.blockingReasons, []);
  assert.match(controlled.streams[0].detail, /1 Mbps.*320px no-upscale.*15 fps no-upconvert.*higher quantizer/);
  assert.deepEqual(planMpeg2Conversion(inspection([{ ...stream("video", "HEVC"), width: 1919 }]), undefined,
    { ...automatic, maxWidth: 320 }).blockingReasons, [], "Explicit resizing can handle an odd source without undisclosed cropping");
  assert.match(planMpeg2Conversion(source, { codec: "aac" }).blockingReasons.join(" "), /audio re-encoding settings are not implemented/);
  for (const codec of ["H.264/AVC", "HEVC/H.265", "MPEG-4 Part 2", "MPEG-2 Video", "Theora", "VP8", "VP9", "H.263", "VP3"])
    assert.deepEqual(planMpeg2Conversion(inspection([stream("video", codec)])).blockingReasons, [], codec);
});

test("automatic fallback never selects a private or pending encoding candidate even if it can parse the source", async () => {
  const { privateQualificationProfiles } = await import("../lib/capability-registry.ts");
  const candidate = privateQualificationProfiles.find(profile => profile.id === "mkv-to-mp4-mpeg2"); assert.ok(candidate);
  for (const unpublished of [candidate, { ...candidate, public: true }, { ...candidate, automatedTestStatus: "passed" }]) {
    const selected = profile("mkv-to-mp4"), source = inspection([stream("video", "VP9"), stream("audio", "AAC")]);
    const result = selectAutomaticMediaProfile(selected, [unpublished], source, 65536);
    assert.equal(result.changed, false); assert.equal(result.profile.id, selected.id);
  }
});

test("MP4 stream-copy plan distinguishes copied, excluded, and rejecting streams", () => {
  const plan = planMediaConversion(
    profile("mkv-to-mp4"),
    inspection([
      stream("video", "H.264/AVC"),
      stream("audio", "AAC"),
      stream("subtitle", "ASS subtitle"),
    ]),
  );
  assert.ok(plan);
  assert.deepEqual(
    plan.streams.map(({ action }) => action),
    ["copy", "copy", "exclude"],
  );

  const rejected = planMediaConversion(
    profile("mkv-to-mp4"),
    inspection([stream("video", "VP9"), stream("audio", "AAC")]),
  );
  assert.ok(rejected);
  assert.equal(rejected.streams[0].action, "reject");
  assert.match(rejected.streams[0].detail, /reject/i);
  assert.equal(rejected.blockingReasons.length, 1);
});

test("ISO subtitle sample framing is not mistaken for a compatible raw subtitle packet", () => {
  const source = inspection([
    stream("video", "H.264/AVC"),
    stream("audio", "AAC"),
    { ...stream("subtitle", "MPEG-4 Timed Text subtitle (tx3g)"), isoSubtitleSampleEntry: "tx3g" },
    { ...stream("subtitle", "ISO-BMFF WebVTT subtitle (wvtt)"), isoSubtitleSampleEntry: "wvtt" },
    { ...stream("subtitle", "ISO-BMFF XML subtitle (stpp)"), isoSubtitleSampleEntry: "stpp" },
  ]);
  for (const format of ["mp4", "mov", "3gp"]) {
    const matroska = planMediaConversion(profile(format + "-to-mkv"), source);
    assert.deepEqual(matroska.streams.map(row => row.action), ["copy", "copy", "reject", "verify", "verify"]);
    assert.equal(matroska.blockingReasons.length, 1);
    assert.match(matroska.streams[2].detail, /cannot copy this MPEG-4 Timed Text track/);
    for (const destination of ["flv", "mpeg-ts"]) {
      const plan = planMediaConversion(profile(format + "-to-" + destination), source);
      assert.deepEqual(plan.streams.map(row => row.action), ["copy", "copy", "exclude", "exclude", "exclude"]);
      assert.deepEqual(plan.blockingReasons, []);
    }
  }
  const nativeMatroska = inspection([stream("video", "H.264/AVC"), stream("subtitle", "WebVTT subtitle")]);
  assert.deepEqual(planMediaConversion(profile("mp4-to-mkv"), nativeMatroska).streams.map(row => row.action), ["copy", "copy"]);
});

test("AVI to 3GP candidate copies compatible video and explicitly excludes MP3", () => {
  const candidate = {
    id: "avi-to-3gp",
    input: "avi",
    output: "3gp",
    engine: "ffmpeg-remux",
    route: "stream-copy",
    browserRequirements: [],
    cpuClass: "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [],
    fidelityLimitations: [],
    maxTestedBytes: null,
    automatedTestStatus: "pending",
    public: false,
  };
  const accepted = planMediaConversion(
    candidate,
    inspection([
      stream("video", "MPEG-4 Part 2"),
      stream("audio", "MP3"),
    ]),
  );
  assert.ok(accepted);
  assert.deepEqual(
    accepted.streams.map(({ action }) => action),
    ["copy", "exclude"],
  );
  assert.deepEqual(accepted.blockingReasons, []);
  assert.match(accepted.streams[1].detail, /explicitly excluded/i);

  const h264 = planMediaConversion(
    candidate,
    inspection([stream("video", "H.264/AVC"), stream("audio", "AAC")]),
  );
  assert.ok(h264);
  assert.deepEqual(
    h264.streams.map(({ action }) => action),
    ["copy", "copy"],
  );

  const rejected = planMediaConversion(
    candidate,
    inspection([stream("video", "MPEG-2 Video"), stream("audio", "MP3")]),
  );
  assert.ok(rejected);
  assert.deepEqual(
    rejected.streams.map(({ action }) => action),
    ["reject", "exclude"],
  );
});

test("AVI to MOV candidate copies compatible video and explicitly excludes MP3", () => {
  const candidate = {
    id: "avi-to-mov",
    input: "avi",
    output: "mov",
    engine: "ffmpeg-remux",
    route: "stream-copy",
    browserRequirements: [],
    cpuClass: "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [],
    fidelityLimitations: [],
    maxTestedBytes: null,
    automatedTestStatus: "pending",
    public: false,
  };
  const accepted = planMediaConversion(
    candidate,
    inspection([
      stream("video", "MPEG-4 Part 2"),
      stream("audio", "MP3"),
    ]),
  );
  assert.ok(accepted);
  assert.deepEqual(
    accepted.streams.map(({ action }) => action),
    ["copy", "exclude"],
  );
  assert.deepEqual(accepted.blockingReasons, []);
  assert.match(accepted.streams[1].detail, /explicitly excluded/i);

  const h264 = planMediaConversion(
    candidate,
    inspection([stream("video", "H.264/AVC"), stream("audio", "AAC")]),
  );
  assert.ok(h264);
  assert.deepEqual(
    h264.streams.map(({ action }) => action),
    ["copy", "copy"],
  );

  const rejected = planMediaConversion(
    candidate,
    inspection([stream("video", "MPEG-2 Video"), stream("audio", "MP3")]),
  );
  assert.ok(rejected);
  assert.deepEqual(
    rejected.streams.map(({ action }) => action),
    ["reject", "exclude"],
  );
});

test("AVI to MPEG-TS candidate packet-copies compatible video and audio", () => {
  const candidate = {
    id: "avi-to-mpeg-ts",
    input: "avi",
    output: "mpeg-ts",
    engine: "ffmpeg-remux",
    route: "stream-copy",
    browserRequirements: [],
    cpuClass: "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [],
    fidelityLimitations: [],
    maxTestedBytes: null,
    automatedTestStatus: "pending",
    public: false,
  };
  const accepted = planMediaConversion(
    candidate,
    inspection([
      stream("video", "MPEG-4 Part 2"),
      stream("audio", "MP3"),
    ]),
  );
  assert.ok(accepted);
  assert.deepEqual(
    accepted.streams.map(({ action }) => action),
    ["copy", "copy"],
  );
  assert.deepEqual(accepted.blockingReasons, []);

  const h264 = planMediaConversion(
    candidate,
    inspection([stream("video", "H.264/AVC"), stream("audio", "AAC")]),
  );
  assert.ok(h264);
  assert.deepEqual(
    h264.streams.map(({ action }) => action),
    ["copy", "copy"],
  );

  const rejected = planMediaConversion(
    candidate,
    inspection([stream("video", "MPEG-2 Video"), stream("audio", "MP3")]),
  );
  assert.ok(rejected);
  assert.deepEqual(
    rejected.streams.map(({ action }) => action),
    ["reject", "copy"],
  );
});

test("AVI to FLV candidate packet-copies H.264 video and MP3 audio", () => {
  const candidate = {
    id: "avi-to-flv",
    input: "avi",
    output: "flv",
    engine: "ffmpeg-remux",
    route: "stream-copy",
    browserRequirements: [],
    cpuClass: "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [],
    fidelityLimitations: [],
    maxTestedBytes: null,
    automatedTestStatus: "pending",
    public: false,
  };
  const accepted = planMediaConversion(
    candidate,
    inspection([stream("video", "H.264/AVC"), stream("audio", "MP3")]),
  );
  assert.ok(accepted);
  assert.deepEqual(
    accepted.streams.map(({ action }) => action),
    ["copy", "copy"],
  );
  assert.deepEqual(accepted.blockingReasons, []);

  const aac = planMediaConversion(
    candidate,
    inspection([stream("video", "H.264/AVC"), stream("audio", "AAC")]),
  );
  assert.ok(aac);
  assert.deepEqual(
    aac.streams.map(({ action }) => action),
    ["copy", "copy"],
  );

  const rejected = planMediaConversion(
    candidate,
    inspection([
      stream("video", "MPEG-4 Part 2"),
      stream("audio", "MP3"),
    ]),
  );
  assert.ok(rejected);
  assert.deepEqual(
    rejected.streams.map(({ action }) => action),
    ["reject", "copy"],
  );
});

test("Matroska plan copies certified subtitle codecs and rejects unsupported audio", () => {
  const plan = planMediaConversion(
    profile("mp4-to-mkv"),
    inspection([
      stream("video", "H.264/AVC"),
      stream("subtitle", "WebVTT subtitle"),
      stream("audio", "AC-3"),
    ]),
  );
  assert.ok(plan);
  assert.deepEqual(
    plan.streams.map(({ action }) => action),
    ["copy", "copy", "reject"],
  );
});

test("lossless audio extraction selects only the first matching codec", () => {
  const plan = planMediaConversion(
    profile("mkv-to-mp3"),
    inspection([
      stream("video", "H.264/AVC"),
      stream("audio", "AAC"),
      stream("audio", "MP3"),
      stream("audio", "MP3"),
    ]),
  );
  assert.ok(plan);
  assert.deepEqual(
    plan.streams.map(({ action }) => action),
    ["exclude", "exclude", "copy", "exclude"],
  );
});

test("raw AAC reports only the first AAC trim loss; M4A maps both languages and skips independently", () => {
  const raw = profile("mkv-to-aac"), m4a = profile("mkv-to-m4a");
  const en = { ...stream("audio", "AAC"), languageTag: "en", codecDelayNs: 21333333 };
  const fr = { ...stream("audio", "AAC"), languageTag: "fr", sampleRateHz: 44100, codecDelayNs: 23219955 };
  const source = inspection([stream("video", "HEVC"), en, fr]);
  const before = planMediaConversion(raw, source), after = planMediaConversion(m4a, source);
  assert.deepEqual(before.streams.map(s => s.action), ["exclude", "copy", "exclude"]);
  assert.deepEqual(after.streams.map(s => s.action), ["exclude", "copy", "copy"]);
  assert.match(before.streams[1].presentationNotes.join(" "), /en\..*cannot carry.*21\.333 ms/);
  assert.deepEqual(before.streams[2].presentationNotes, ["Source language: fr."]);
  assert.match(after.streams[2].presentationNotes.join(" "), /fr\..*23\.220 ms.*M4A/);
  assert.equal(planMediaBatch(raw, [source, source]).trimChanges, 2);
  assert.equal(planMediaBatch(m4a, [source, source]).trimChanges, 0);
  assert.ok(before.streams[1].dropsAudioTrim && !before.streams[2].dropsAudioTrim);
});

test("M4A switch requires a genuine benefit and compatible inspected audio across the entire batch", () => {
  const raw = profile("mkv-to-aac"), m4a = profile("mkv-to-m4a"), aac = stream("audio", "AAC");
  const plain = inspection([aac]), two = inspection([aac, aac]);
  const offer = (second, size = 2048, candidate = m4a, selected = raw) =>
    m4aCopyAlternative(selected, [candidate], [plain, second], [{ size: 20 }, { size }]);
  assert.equal(offer(plain), null);
  assert.equal(offer(two, m4a.maxTestedBytes), m4a);
  assert.equal(offer(inspection([{ ...aac, codecDelayNs: 105375000 }])), m4a);
  for (const file of [inspection([stream("video", "HEVC")]), inspection([aac, stream("audio", "MP3")]),
    inspection(Array(33).fill(aac)), { ...two, streams: undefined }]) assert.equal(offer(file), null);
  for (const patch of [{ sampleRateHz: null }, { codecDelayNs: 1000000001 }, { codecDelayNs: 1 }]) {
    const bad = inspection([aac, { ...aac, codecDelayNs: 20000000, ...patch }]);
    assert.equal(offer(bad), null);
    assert.match(planMediaConversion(m4a, bad).blockingReasons.join(" "), /AAC timing/);
  }
  for (const invalid of [0, NaN, Infinity, m4a.maxTestedBytes + 1]) assert.equal(offer(two, invalid), null);
  for (const patch of [{ public: false }, { publicationHold: {} }, { automatedTestStatus: "failed" }])
    assert.equal(offer(two, 20, { ...m4a, ...patch }), null);
  assert.equal(offer(two, 20, m4a, profile("mp4-to-aac")), null);
  assert.equal(m4aCopyAlternative(raw, [m4a], [two], []), null);
});

test("M4A stream copy includes every AAC stream and rejects incompatible audio", () => {
  const plan = planMediaConversion(
    profile("mkv-to-m4a"),
    inspection([
      stream("video", "H.264/AVC"),
      stream("audio", "AAC"),
      stream("audio", "AAC"),
      stream("audio", "Opus"),
    ]),
  );
  assert.ok(plan);
  assert.deepEqual(
    plan.streams.map(({ action }) => action),
    ["exclude", "copy", "copy", "reject"],
  );
  assert.equal(plan.blockingReasons.length, 1);
});

test("missing required extraction codec is a preflight blocker", () => {
  const plan = planMediaConversion(
    profile("mkv-to-mp3"),
    inspection([stream("video", "H.264/AVC"), stream("audio", "AAC")]),
  );
  assert.ok(plan);
  assert.equal(plan.streams[1].action, "reject");
  assert.match(plan.blockingReasons.join(" "), /requires MP3 audio/);
});

test("OGV video conversion re-encodes video and copies first Vorbis audio", () => {
  const plan = planMediaConversion(
    profile("ogv-to-webm-vp9"),
    inspection([
      stream("video", "Theora"),
      stream("audio", "Vorbis"),
      stream("subtitle", "Text subtitle"),
    ]),
  );
  assert.ok(plan);
  assert.deepEqual(
    plan.streams.map(({ action }) => action),
    ["re-encode", "copy", "exclude"],
  );
  assert.match(plan.streams[0].detail, /VP9/);
});

test("AVI to OGV plans genuine Theora encoding and explicit audio exclusion", () => {
  const plan = planMediaConversion(
    profile("avi-to-ogv"),
    inspection([
      stream("video", "MPEG-4 Part 2"),
      stream("audio", "MP3"),
    ]),
  );
  assert.ok(plan);
  assert.deepEqual(
    plan.streams.map(({ action }) => action),
    ["re-encode", "exclude"],
  );
  assert.match(plan.streams[0].detail, /Theora/);
  assert.match(plan.streams[0].detail, /640px no-upscale/);
  assert.match(plan.streams[0].detail, /quality-based VBR/);
  assert.match(plan.streams[1].detail, /excludes audio/);
});

test("video plan discloses codec, width, bitrate, frame-rate, and quality controls", () => {
  const plan = planMediaConversion(
    profile("mkv-to-webm"),
    inspection([stream("video", "H.264/AVC")]),
    undefined,
    {
      codec: "vp9",
      maxWidth: 480,
      bitRateBps: 1_000_000,
      frameRateFps: 24,
      quality: "higher",
    },
  );
  assert.ok(plan);
  assert.match(plan.streams[0].detail, /VP9/);
  assert.match(plan.streams[0].detail, /480px/);
  assert.match(plan.streams[0].detail, /1000 kb\/s/);
  assert.match(plan.streams[0].detail, /24 fps cap/);
  assert.match(plan.streams[0].detail, /higher-visual-quality/);
});

test("audio re-encode plan converts only the first audio stream", () => {
  const plan = planMediaConversion(
    profile("mkv-to-flac"),
    inspection(
      [
        stream("video", "H.264/AVC"),
        stream("audio", "AAC"),
        stream("audio", "Opus"),
      ],
      ["container title", "stream language"],
    ),
  );
  assert.ok(plan);
  assert.deepEqual(
    plan.streams.map(({ action }) => action),
    ["exclude", "re-encode", "exclude"],
  );
  assert.match(plan.streams[1].detail, /losslessly encodes/);
  assert.match(plan.metadataSummary, /container title/);
});

test("MP3 plan discloses the native custom bitrate, rate, and layout", () => {
  const plan = planMediaConversion(
    profile("wav-to-mp3"),
    inspection([stream("audio", "PCM")]),
    {
      codec: "mp3",
      compression: "lossy",
      bitRateBps: 256_000,
      sampleRateHz: 44_100,
      channels: 1,
      quality: "balanced",
    },
  );
  assert.ok(plan);
  assert.match(plan.streams[0].detail, /256 kb\/s/);
  assert.match(plan.streams[0].detail, /44,100 Hz/);
  assert.match(plan.streams[0].detail, /mono/);
});

test("compatible WebM copy accepts AV1, VP8, and VP9 and excludes incompatible streams", () => {
  const plan = planMediaConversion(
    profile("mkv-to-webm-av1"),
    inspection([
      stream("video", "AV1"),
      stream("audio", "Opus"),
      stream("audio", "AAC"),
    ]),
  );
  assert.ok(plan);
  assert.deepEqual(
    plan.streams.map(({ action }) => action),
    ["copy", "copy", "exclude"],
  );

  for (const codec of ["VP8", "VP9"]) {
    const compatiblePlan = planMediaConversion(
      profile("mkv-to-webm-av1"),
      inspection([stream("video", codec), stream("audio", "Vorbis")]),
    );
    assert.ok(compatiblePlan);
    assert.deepEqual(
      compatiblePlan.streams.map(({ action }) => action),
      ["copy", "copy"],
      codec,
    );
    assert.deepEqual(compatiblePlan.blockingReasons, [], codec);
  }

  const blocked = planMediaConversion(
    profile("mkv-to-webm-av1"),
    inspection([stream("video", "H.264/AVC"), stream("audio", "Opus")]),
  );
  assert.ok(blocked);
  assert.equal(blocked.streams[0].action, "reject");
  assert.match(blocked.streams[0].detail, /not AV1, VP8, or VP9/);
});

test("IVF extraction copies only the first AV1, VP8, or VP9 video and blocks incompatible sources", () => {
  for (const [input, codec] of [
    ["mkv", "AV1"],
    ["webm", "VP8"],
    ["webm", "VP9"],
  ]) {
    const accepted = planMediaConversion(
      profile(`${input}-to-ivf`),
      inspection([
        stream("video", codec),
        stream("audio", "Opus"),
        stream("video", "VP9"),
        stream("subtitle", "WebVTT"),
      ]),
    );
    assert.ok(accepted);
    assert.deepEqual(
      accepted.streams.map(({ action }) => action),
      ["copy", "exclude", "exclude", "exclude"],
      `${input} ${codec}`,
    );
    assert.deepEqual(accepted.blockingReasons, [], `${input} ${codec}`);
    assert.match(accepted.streams[0].detail, /compressed|byte-for-byte/i);
    assert.match(accepted.streams[1].detail, /explicitly excluded/i);
  }

  const blocked = planMediaConversion(
    profile("mkv-to-ivf"),
    inspection([stream("video", "H.264/AVC"), stream("video", "VP9")]),
  );
  assert.ok(blocked);
  assert.deepEqual(
    blocked.streams.map(({ action }) => action),
    ["reject", "exclude"],
  );
  assert.match(
    blocked.blockingReasons.join(" "),
    /first video stream is not AV1, VP8, or VP9/i,
  );

  const audioOnly = planMediaConversion(
    profile("webm-to-ivf"),
    inspection([stream("audio", "Opus")]),
  );
  assert.ok(audioOnly);
  assert.match(audioOnly.blockingReasons.join(" "), /requires a video stream/i);
});

test("IVF input routes plan direct compatible packet copies", () => {
  const ivfProfile = (id, output) => ({
    id,
    input: "ivf",
    output,
    engine: "ffmpeg-remux",
    route: "stream-copy",
    browserRequirements: [],
    cpuClass: "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [],
    fidelityLimitations: [],
    maxTestedBytes: null,
    automatedTestStatus: "pending",
    public: false,
  });
  for (const [id, codec] of [
    ["ivf-to-webm", "AV1"],
    ["ivf-to-webm", "VP8"],
    ["ivf-to-mkv", "VP9"],
  ]) {
    const plan = planMediaConversion(
      ivfProfile(id, id === "ivf-to-webm" ? "webm-av1" : "mkv"),
      inspection([stream("video", codec)]),
    );
    assert.ok(plan);
    assert.deepEqual(plan.streams.map(({ action }) => action), ["copy"], `${id} ${codec}`);
    assert.deepEqual(plan.blockingReasons, [], `${id} ${codec}`);
  }

  const blocked = planMediaConversion(
    ivfProfile("ivf-to-webm", "webm-av1"),
    inspection([stream("video", "H.264/AVC")]),
  );
  assert.ok(blocked);
  assert.equal(blocked.streams[0].action, "reject");
  assert.match(blocked.blockingReasons.join(" "), /incompatible/i);
});

test("compatible OGV copy packet-copies Theora and Vorbis and rejects a non-Theora primary video", () => {
  const ogvProfile = {
    id: "mkv-to-ogv",
    input: "mkv",
    output: "ogv",
    engine: "ffmpeg-remux",
    route: "stream-copy",
    browserRequirements: [],
    cpuClass: "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [],
    fidelityLimitations: [],
    maxTestedBytes: null,
    automatedTestStatus: "pending",
    public: false,
  };
  const compatible = planMediaConversion(
    ogvProfile,
    inspection([
      stream("video", "Theora"),
      stream("audio", "Vorbis"),
      stream("audio", "AAC"),
      stream("subtitle", "ASS subtitle"),
    ]),
  );
  assert.ok(compatible);
  assert.deepEqual(
    compatible.streams.map(({ action }) => action),
    ["copy", "copy", "exclude", "exclude"],
  );
  assert.deepEqual(compatible.blockingReasons, []);

  const blocked = planMediaConversion(
    ogvProfile,
    inspection([stream("video", "H.264/AVC"), stream("audio", "Vorbis")]),
  );
  assert.ok(blocked);
  assert.equal(blocked.streams[0].action, "reject");
  assert.match(blocked.streams[0].detail, /first video stream is not Theora/);

  const audioOnly = planMediaConversion(
    ogvProfile,
    inspection([stream("audio", "Vorbis")]),
  );
  assert.ok(audioOnly);
  assert.match(audioOnly.blockingReasons.join(" "), /requires a video stream/);
});

test("bounded AVI copy accepts MPEG-4 Part 2 or MPEG-2 plus MP3 and rejects incompatible video", () => {
  const aviProfile = {
    id: "mkv-to-avi",
    input: "mkv",
    output: "avi",
    engine: "ffmpeg-remux",
    route: "stream-copy",
    browserRequirements: [],
    cpuClass: "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [],
    fidelityLimitations: [],
    maxTestedBytes: null,
    automatedTestStatus: "pending",
    public: false,
  };
  const compatible = planMediaConversion(
    aviProfile,
    inspection([
      stream("video", "MPEG-4 Part 2"),
      stream("audio", "MP3"),
      stream("subtitle", "ASS subtitle"),
    ]),
  );
  assert.ok(compatible);
  assert.deepEqual(
    compatible.streams.map(({ action }) => action),
    ["copy", "copy", "exclude"],
  );
  assert.deepEqual(compatible.blockingReasons, []);

  const compatibleMpeg2 = planMediaConversion(
    aviProfile,
    inspection([stream("video", "MPEG-2 Video"), stream("audio", "MP3")]),
  );
  assert.ok(compatibleMpeg2);
  assert.deepEqual(
    compatibleMpeg2.streams.map(({ action }) => action),
    ["copy", "copy"],
  );
  assert.deepEqual(compatibleMpeg2.blockingReasons, []);

  const blocked = planMediaConversion(
    aviProfile,
    inspection([stream("video", "H.264/AVC"), stream("audio", "MP3")]),
  );
  assert.ok(blocked);
  assert.equal(blocked.streams[0].action, "reject");

  const incompatibleAudio = planMediaConversion(
    aviProfile,
    inspection([stream("video", "MPEG-4 Part 2"), stream("audio", "AAC")]),
  );
  assert.ok(incompatibleAudio);
  assert.deepEqual(
    incompatibleAudio.streams.map(({ action }) => action),
    ["copy", "exclude"],
  );
  assert.deepEqual(incompatibleAudio.blockingReasons, []);

  const audioOnly = planMediaConversion(
    aviProfile,
    inspection([stream("audio", "MP3")]),
  );
  assert.ok(audioOnly);
  assert.match(audioOnly.blockingReasons.join(" "), /requires a video stream/);
});

test("automatic generic WebM selection prefers compatible copy but respects an explicit VP9 encode", () => {
  const candidates = conversionProfiles.filter(
    (candidate) => candidate.input === "mkv",
  );
  const source = inspection([stream("video", "VP8"), stream("audio", "Opus")]);
  const automatic = selectAutomaticMediaProfile(
    profile("mkv-to-webm"),
    candidates,
    source,
    65536,
  );
  assert.equal(automatic.changed, true);
  assert.equal(automatic.profile.id, "mkv-to-webm-av1");
  assert.equal(automatic.profile.route, "stream-copy");
  assert.match(automatic.reason, /without decoding or re-encoding/);

  const explicit = selectAutomaticMediaProfile(
    profile("mkv-to-webm-vp9"),
    candidates,
    source,
    65536,
  );
  assert.equal(explicit.changed, false);
  assert.equal(explicit.profile.id, "mkv-to-webm-vp9");
});

test("automatic media selection keeps a standards-compliant stream copy", () => {
  const selected = profile("mkv-to-mp4");
  const choice = selectAutomaticMediaProfile(
    selected,
    conversionProfiles.filter((candidate) => candidate.input === "mkv"),
    inspection([stream("video", "H.264/AVC"), stream("audio", "AAC")]),
    65536,
  );
  assert.equal(choice.changed, false);
  assert.equal(choice.profile.id, "mkv-to-mp4");
  assert.deepEqual(
    choice.plan.streams.map(({ action }) => action),
    ["copy", "copy"],
  );
});

test("automatic media selection falls back from incompatible MP4 copy to certified encode", () => {
  const choice = selectAutomaticMediaProfile(
    profile("mkv-to-mp4"),
    conversionProfiles.filter((candidate) => candidate.input === "mkv"),
    inspection([stream("video", "MPEG-2 Video"), stream("audio", "AAC")]),
    65536,
  );
  assert.equal(choice.changed, true);
  assert.equal(choice.profile.id, "mkv-to-mp4-mpeg4");
  assert.deepEqual(
    choice.plan.streams.map(({ action }) => action),
    ["re-encode", "exclude"],
  );
  assert.match(choice.reason, /automatically selected/);
});

test("automatic media selection falls back from incompatible AV1 copy to VP8", () => {
  const choice = selectAutomaticMediaProfile(
    profile("mkv-to-webm-av1"),
    conversionProfiles.filter((candidate) => candidate.input === "mkv"),
    inspection([stream("video", "HEVC"), stream("audio", "AAC")]),
    65536,
  );
  assert.equal(choice.changed, true);
  assert.equal(choice.profile.id, "mkv-to-webm");
  assert.equal(choice.plan.streams[0].action, "re-encode");
});

test("automatic media selection does not choose an uncertified decoder", () => {
  const choice = selectAutomaticMediaProfile(
    profile("mkv-to-mp4"),
    conversionProfiles.filter((candidate) => candidate.input === "mkv"),
    inspection([stream("video", "VP9"), stream("audio", "Opus")]),
    65536,
  );
  assert.equal(choice.changed, false);
  assert.equal(choice.profile.id, "mkv-to-mp4");
  assert.ok(choice.plan.blockingReasons.length > 0);
});

for (const input of ["mkv", "mp4"]) {
  test(input + " → WebM checks the file size in both directions, including the exact maximum", () => {
    const all = publicProfilesFor(input);
    const encoder = profile(input + "-to-webm"), copy = profile(input + "-to-webm-av1");
    const compatible = inspection([stream("video", "VP9"), stream("audio", "Opus")]);
    const other = inspection([stream("video", "HEVC"), stream("audio", "AAC")]);
    for (const [requested, alternative, source] of [[encoder, copy, compatible], [copy, encoder, other]]) {
      const select = bytes => selectAutomaticMediaProfile(requested, all, source, bytes);
      assert.equal(select(alternative.maxTestedBytes).profile.id, alternative.id);
      for (const bytes of [undefined, 0, NaN, -1, 1.5, alternative.maxTestedBytes + 1, 9_510_000_000]) {
        const result = select(bytes);
        assert.equal(result.changed, false);
        assert.equal(result.profile.id, requested.id);
        assert.match(result.reason, /not been verified|No compatible/);
        assert.ok(result.plan.blockingReasons.length);
      }
      const held = { ...alternative, publicationHold: { title: "withheld" } };
      assert.equal(selectAutomaticMediaProfile(requested, [held], source, 1).changed, false);
    }
  });
}

test("automatic selection inventories every current copy-plus-encode destination family", () => {
  const families = new Map();
  for (const candidate of conversionProfiles.filter(
    (profile) => profile.public && profile.engine.startsWith("ffmpeg-"),
  )) {
    const key = `${candidate.input}:${mediaOutputFamily(candidate.output)}`;
    const routes = families.get(key) ?? new Set();
    routes.add(candidate.route);
    families.set(key, routes);
  }
  assert.deepEqual(
    [...families]
      .filter(
        ([, routes]) => routes.has("stream-copy") && routes.has("re-encode"),
      )
      .map(([key]) => key)
      .sort(),
      ["mkv:mp4", "mkv:webm", "mp4:webm"],
  );
});
