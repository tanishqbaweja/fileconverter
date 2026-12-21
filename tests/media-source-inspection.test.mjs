import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { open, readFile } from "node:fs/promises";
import test from "node:test";

import {
  inspectMediaSource,
  MAX_AVI_INSPECTION_BYTES,
  MAX_FLV_INSPECTION_BYTES,
  MAX_IVF_INSPECTION_BYTES,
  MAX_ISO_BMFF_INSPECTION_BYTES,
  MAX_MATROSKA_INSPECTION_BYTES,
  MAX_MPEG_TS_INSPECTION_BYTES,
  MAX_OGG_INSPECTION_BYTES,
  MAX_OGV_INSPECTION_BYTES,
  MAX_MP3_INSPECTION_BYTES,
} from "../lib/media-source-inspection.ts";

function wavBlob({
  dataBytes = 2 * 1024 * 1024,
  channels = 2,
  sampleRate = 44_100,
  bitsPerSample = 16,
} = {}) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + dataBytes, 4);
  header.write("WAVEfmt ", 8, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  const blockAlign = (channels * bitsPerSample) / 8;
  header.writeUInt32LE(sampleRate * blockAlign, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(dataBytes, 40);
  return new Blob([header, new Uint8Array(dataBytes)], { type: "audio/wav" });
}

function trackingBlob(blob) {
  const reads = [];
  return {
    get size() {
      return blob.size;
    },
    slice(start = 0, end = blob.size, type = "") {
      reads.push([start, Math.min(end, blob.size)]);
      return blob.slice(start, end, type);
    },
    reads,
  };
}

async function trackedFixture(extension) {
  return trackedNamedFixture(`audio-source.${extension}`);
}

async function trackedNamedFixture(name) {
  const bytes = await readFile(new URL(`../fixtures/media/${name}`, import.meta.url));
  return trackingBlob(new Blob([bytes]));
}

test("bounded WAV inspection reports real PCM stream fields", async () => {
  const source = trackingBlob(wavBlob());
  const result = await inspectMediaSource(source, "wav");
  assert.ok(result);
  assert.equal(result.container, "RIFF/WAVE");
  assert.equal(result.codec, "PCM");
  assert.equal(result.sampleRateHz, 44_100);
  assert.equal(result.channels, 2);
  assert.equal(result.channelLayout, "Stereo");
  assert.equal(result.bitsPerSample, 16);
  assert.equal(result.bitrateBps, 1_411_200);
  assert.ok(Math.abs(result.durationSeconds - 11.8886) < 0.001);
  assert.equal(result.inspectedBytes, 44);
  assert.deepEqual(source.reads, [
    [0, 12],
    [12, 20],
    [20, 36],
    [36, 44],
  ]);
});

test("bounded WAV inspection rejects a renamed non-WAVE payload", async () => {
  await assert.rejects(
    inspectMediaSource(new Blob(["not a wave file"]), "wav"),
    /valid RIFF\/RF64 WAVE header/,
  );
});

test("bounded MP3 inspection parses a genuine MPEG-1 Layer III frame", async () => {
  const bytes = new Uint8Array(160_000);
  bytes.set([0xff, 0xfb, 0x90, 0x00], 0);
  bytes.set([0xff, 0xfb, 0x90, 0x00], 417);
  const source = trackingBlob(new Blob([bytes], { type: "audio/mpeg" }));
  const result = await inspectMediaSource(source, "mp3");
  assert.ok(result);
  assert.equal(result.container, "MPEG audio");
  assert.equal(result.codec, "MPEG-1 Layer III (MP3)");
  assert.equal(result.sampleRateHz, 44_100);
  assert.equal(result.channels, 2);
  assert.equal(result.bitrateBps, 128_000);
  assert.ok(Math.abs(result.durationSeconds - 10) < 0.001);
  assert.equal(result.inspectedBytes, 4234);
  assert.equal(result.maximumInspectionBytes, MAX_MP3_INSPECTION_BYTES);
  assert.deepEqual(source.reads, [
    [0, 10],
    [0, 4_096],
    [159_872, 160_000],
  ]);
});

test("MP3 inspection rejects an isolated sync word without a second frame", async () => {
  const bytes = new Uint8Array(8_000);
  bytes.set([0xff, 0xfb, 0x90, 0x00], 0);
  await assert.rejects(
    inspectMediaSource(new Blob([bytes]), "mp3"),
    /frame sequence is not structurally consistent/,
  );
});

test("MP3 inspection reads only the ID3 padding header before seeking to audio", async () => {
  const tagBytes = 8_192;
  const bytes = new Uint8Array(32_000);
  bytes.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0x40, 0], 0);
  bytes.set([0xff, 0xfb, 0x90, 0x00], 10 + tagBytes);
  bytes.set([0xff, 0xfb, 0x90, 0x00], 10 + tagBytes + 417);
  const source = trackingBlob(new Blob([bytes]));
  const result = await inspectMediaSource(source, "mp3");
  assert.ok(result);
  assert.deepEqual(result.metadataSignals, ["ID3v2.4 tag"]);
  assert.deepEqual(source.reads, [
    [0, 10],
    [10, 20],
    [8_202, 12_298],
    [31_872, 32_000],
  ]);
  assert.equal(result.inspectedBytes, 4244);
});

function leadingId3(version, frames, flags = 0) {
  const sync = (view, off, n) => {
    for (let i = off + 3; i >= off; i--) { view[i] = n & 127; n >>>= 7; }
  };
  const header = Buffer.alloc(10); header.write("ID3"); header[3] = version; header[5] = flags;
  const chunks = [header], headers = [];
  let offset = 10;
  for (const [id, size, formatFlags = 0, declared = size] of frames) {
    const frame = Buffer.alloc(10); frame.write(id);
    if (version === 3) frame.writeUInt32BE(declared, 4);
    else sync(frame, 4, declared);
    frame[9] = formatFlags;
    chunks.push(frame, Buffer.alloc(size));
    headers.push([offset, offset + 10]);
    offset += 10 + size;
  }
  sync(header, 6, offset - 10);
  if (flags === 0x10 && version === 4) {
    const footer = Buffer.from(header); footer.write("3DI"); chunks.push(footer); offset += 10;
  }
  return { chunks, headers, offset };
}

test("leading MP3 and ADTS ID3 scan reports text and artwork without reading any frame payload or moving the audio start", async () => {
  const mp3 = Buffer.alloc(9000);
  for (const pos of [0, 417]) mp3.set([0xff, 0xfb, 0x90, 0], pos);
  const aac = await readFile(new URL("../fixtures/media/audio-source.aac", import.meta.url));
  for (const [format, audio] of [["mp3", mp3], ["aac", aac]]) for (const version of [3, 4]) {
    const { chunks, headers, offset } = leadingId3(version, [["APIC", 65537], ["TALB", 127], ["PRIV", 11]]);
    const source = trackingBlob(new Blob([...chunks, audio]));
    const result = await inspectMediaSource(source, format);
    assert.deepEqual(result.metadataSignals.slice(0, 3), [
      `ID3v2.${version} tag`, "ID3 text frames (values not read)", "ID3 artwork frame (not decoded)",
    ]);
    assert.deepEqual(source.reads.filter(([start]) => start < offset), [[0, 10], ...headers]);
    assert.equal(source.reads[4][0], offset);
    assert.equal(result.inspectedBytes, source.reads.reduce((sum, [start, end]) => sum + end - start, 0));
    assert.ok(result.inspectedBytes <= (format === "mp3" ? 4874 : 874));
  }
});

test("leading ID3 scan reports unsupported or truncated layouts and stops at a bounded number of headers", async () => {
  const audio = await readFile(new URL("../fixtures/media/audio-source.aac", import.meta.url));
  const cases = [
    [leadingId3(4, [["APIC", 30]], 0x80), 1, /plain ID3/],
    [leadingId3(4, [["APIC", 30]], 0x10), 1, /plain ID3/],
    [leadingId3(4, [["APIC", 30, 0x02]]), 2, /unsupported flags/],
    [leadingId3(3, [["TIT2", 2], ["APIC", 30, 0, 999]]), 3, /malformed/],
    [leadingId3(4, [...Array.from({ length: 64 }, () => ["PRIV", 1]), ["APIC", 30]]), 65, /64 frame headers/],
  ];
  for (const [{ chunks, offset }, expected, note] of cases) {
    const source = trackingBlob(new Blob([...chunks, audio]));
    const r = await inspectMediaSource(source, "aac");
    assert.equal(r.metadataSignals.length, 1);
    assert.match(r.metadataSignals[0], /^ID3v2.[34] tag$/);
    assert.ok(r.notes.some(message => note.test(message)));
    assert.equal(source.reads.filter(([start]) => start < offset).length, expected);
    assert.ok(source.reads.slice(expected).every(([start, end]) => start >= offset && end - start === 7));
    assert.equal(r.maximumInspectionBytes, 874);
  }
});

test("bounded FLAC inspection reads STREAMINFO and metadata headers only", async () => {
  const source = await trackedFixture("flac");
  const result = await inspectMediaSource(source, "flac");
  assert.ok(result);
  assert.equal(result.container, "Native FLAC");
  assert.equal(result.codec, "FLAC");
  assert.equal(result.durationSeconds, 4);
  assert.equal(result.sampleRateHz, 48_000);
  assert.equal(result.channels, 1);
  assert.equal(result.bitsPerSample, 16);
  assert.deepEqual(result.metadataSignals, ["Vorbis comments"]);
  assert.equal(result.inspectedBytes, 50);
  assert.ok(source.reads.every(([start, end]) => end - start <= 34));
});

test("bounded AIFF inspection decodes COMM's 80-bit sample rate", async () => {
  const source = await trackedFixture("aiff");
  const result = await inspectMediaSource(source, "aiff");
  assert.ok(result);
  assert.equal(result.container, "AIFF");
  assert.equal(result.codec, "PCM (big-endian)");
  assert.equal(result.durationSeconds, 4);
  assert.equal(result.bitrateBps, 768_000);
  assert.equal(result.sampleRateHz, 48_000);
  assert.equal(result.channelLayout, "Mono");
  assert.equal(result.bitsPerSample, 16);
  assert.deepEqual(result.metadataSignals, ["Name"]);
  assert.equal(result.inspectedBytes, 54);
  assert.ok(source.reads.every(([start, end]) => end - start <= 22));
});

test("bounded AAC inspection estimates ADTS facts from 32 frame headers", async () => {
  const source = await trackedFixture("aac");
  const result = await inspectMediaSource(source, "aac");
  assert.ok(result);
  assert.equal(result.container, "ADTS");
  assert.equal(result.codec, "AAC LC");
  assert.ok(Math.abs(result.durationSeconds - 4.0282) < 0.0001);
  assert.equal(result.bitrateBps, 268_195);
  assert.equal(result.sampleRateHz, 48_000);
  assert.equal(result.channelLayout, "Stereo");
  assert.equal(result.inspectedBytes, 234);
  assert.ok(source.reads.every(([start, end]) => end - start <= 10));
});

test("renamed payloads are rejected by FLAC, AIFF, and AAC inspection", async () => {
  const payload = new Blob([new Uint8Array(1_024)]);
  await assert.rejects(inspectMediaSource(payload, "flac"), /FLAC signature/);
  await assert.rejects(inspectMediaSource(payload, "aiff"), /AIFF\/AIFC header/);
  await assert.rejects(inspectMediaSource(payload, "aac"), /valid ADTS/);
});

test("bounded Ogg inspection distinguishes genuine Vorbis and Opus", async () => {
  const vorbisSource = await trackedFixture("ogg");
  const vorbis = await inspectMediaSource(vorbisSource, "ogg");
  assert.ok(vorbis);
  assert.equal(vorbis.container, "Ogg");
  assert.equal(vorbis.codec, "Vorbis");
  assert.equal(vorbis.durationSeconds, 4);
  assert.equal(vorbis.bitrateBps, 96_000);
  assert.equal(vorbis.sampleRateHz, 48_000);
  assert.equal(vorbis.channelLayout, "Mono");
  assert.deepEqual(vorbis.metadataSignals, ["Vorbis identification", "Ogg text comments declared (values not shown)"]);
  assert.equal(vorbis.inspectedBytes, 9_036);

  const opusSource = await trackedFixture("opus");
  const opus = await inspectMediaSource(opusSource, "opus");
  assert.ok(opus);
  assert.equal(opus.container, "Ogg");
  assert.equal(opus.codec, "Opus");
  assert.equal(opus.durationSeconds, 4);
  assert.equal(opus.bitrateBps, 155_362);
  assert.equal(opus.sampleRateHz, 48_000);
  assert.equal(opus.channelLayout, "Mono");
  assert.deepEqual(opus.metadataSignals, ["OpusHead", "Ogg text comments declared (values not shown)"]);
  assert.equal(opus.inspectedBytes, 67_726);
  assert.ok(opusSource.reads.every(([start, end]) => end - start <= 66 * 1_024));
});

test("demuxed Vorbis/Opus attached pictures are declared without exposing any values", async () => {
  for (const [name, format, codec, bytes] of [["vorbis", "ogg", "Vorbis", 9681], ["opus", "opus", "Opus", 67991]]) {
    const source = await trackedNamedFixture(`audio-source-${name}-artwork.${format}`);
    const r = await inspectMediaSource(source, format);
    assert.equal(r.codec, codec);
    assert.deepEqual(r.metadataSignals.slice(1), ["Ogg text comments declared (values not shown)", "Ogg picture tag declared (not decoded)"]);
    assert.equal(r.inspectedBytes, bytes);
    assert.equal(r.maximumInspectionBytes, MAX_OGG_INSPECTION_BYTES);
    assert.ok(!JSON.stringify(r).includes("Within artwork title"));
    assert.ok(source.reads.every(([start, end]) => start > 0 || end < source.size));
  }
});

test("bounded AMR inspection reports raw NB and 3GP-contained WB honestly", async () => {
  const narrowSource = await trackedFixture("amr");
  const narrow = await inspectMediaSource(narrowSource, "amr");
  assert.ok(narrow);
  assert.equal(narrow.container, "AMR-NB storage");
  assert.equal(narrow.codec, "AMR-NB");
  assert.ok(Math.abs(narrow.durationSeconds - 4.02) < 0.0001);
  assert.equal(narrow.bitrateBps, 12_200);
  assert.equal(narrow.sampleRateHz, 8_000);
  assert.equal(narrow.channelLayout, "Mono");
  assert.equal(narrow.inspectedBytes, 6_441);

  const wideSource = await trackedNamedFixture("amr-wb-source.awb");
  const wide = await inspectMediaSource(wideSource, "amr-wb");
  assert.ok(wide);
  assert.equal(wide.container, "3GP / ISO-BMFF");
  assert.equal(wide.codec, "AMR-WB");
  assert.equal(wide.durationSeconds, 10.24);
  assert.equal(wide.bitrateBps, 23_850);
  assert.equal(wide.sampleRateHz, 16_000);
  assert.equal(wide.channelLayout, "Mono");
  assert.equal(wide.inspectedBytes, 280);
});

test("bounded ISO-BMFF inspection handles AAC and fragmented ALAC M4A", async () => {
  const aacSource = await trackedFixture("m4a");
  const aac = await inspectMediaSource(aacSource, "m4a");
  assert.ok(aac);
  assert.equal(aac.container, "M4A / ISO-BMFF");
  assert.equal(aac.codec, "AAC");
  assert.ok(Math.abs(aac.durationSeconds - 4.021333) < 0.000001);
  assert.equal(aac.bitrateBps, 125_324);
  assert.equal(aac.sampleRateHz, 48_000);
  assert.equal(aac.channelLayout, "Mono");
  assert.equal(aac.streams[0].languageTag, "eng");
  assert.deepEqual(aac.metadataSignals, [
    "User metadata box",
    "Declared languages of inspected tracks: stream 1: eng",
  ]);
  assert.equal(aac.inspectedBytes, 1_130);
  assert.equal(aac.chapters, undefined);
  assert.deepEqual(aacSource.reads.at(-1), [64469, 64477]);

  const alacSource = await trackedNamedFixture("audio-source-alac.m4a");
  const alac = await inspectMediaSource(alacSource, "m4a");
  assert.ok(alac);
  assert.equal(alac.container, "M4A / ISO-BMFF");
  assert.equal(alac.codec, "ALAC");
  assert.equal(alac.durationSeconds, 4);
  assert.equal(alac.bitrateBps, 533_680);
  assert.equal(alac.sampleRateHz, 48_000);
  assert.equal(alac.channelLayout, "Stereo");
  assert.equal(alac.bitsPerSample, 16);
  assert.equal(alac.streams[0].languageTag, "eng");
  assert.equal(alac.inspectedBytes, 788);
  assert.deepEqual(alacSource.reads.at(-1), [601, 609]);
  assert.ok(alacSource.reads.every(([start, end]) => end - start <= 396));
});

test("bounded ISO-BMFF inspection reports genuine MOV and 3GP video plus audio tracks", async () => {
  for (const [name, format, container, inspectedBytes, audioLanguage] of [
    ["quicktime-source.mov", "mov", "QuickTime / MOV", 1_852, "en"],
    ["mobile-video-source.3gp", "3gp", "3GP / ISO-BMFF", 1_850, "eng"],
  ]) {
    const source = await trackedNamedFixture(name);
    const result = await inspectMediaSource(source, format);
    assert.ok(result);
    assert.equal(result.mediaType, "video");
    assert.equal(result.container, container);
    assert.equal(result.codec, "H.264/AVC");
    assert.equal(result.width, 640);
    assert.equal(result.height, 360);
    assert.ok(Math.abs(result.durationSeconds - 3.999) < 0.000001);
    assert.ok(Math.abs(result.frameRate - 24.006) < 0.001);
    assert.equal(result.bitrateBps, 1_740_889);
    assert.equal(result.streams.length, 2);
    assert.deepEqual(result.streams[0].isoVideoPresentation, { pixelAspect: [1, 1] });
    assert.deepEqual(result.streams.map((stream) => stream.mediaType), [
      "video",
      "audio",
    ]);
    const audio = result.streams[1];
    assert.equal(audio.codec, "AAC");
    assert.equal(audio.durationSeconds, 4.011);
    assert.equal(audio.bitrateBps, 125_008);
    assert.equal(audio.sampleRateHz, 48_000);
    assert.equal(audio.channelLayout, "Mono");
    assert.deepEqual(result.streams.map(({ languageTag }) => languageTag), [undefined, audioLanguage]);
    assert.equal(result.inspectedBytes, inspectedBytes);
    assert.equal(result.chapters, undefined);
    assert.equal(result.inspectedBytes, source.reads.reduce((n, [a,b]) => n + b - a, 0));
    assert.equal(result.maximumInspectionBytes, MAX_ISO_BMFF_INSPECTION_BYTES);
    assert.ok(result.inspectedBytes < 2_000);
    assert.ok(source.reads.every(([start, end]) => end - start <= 756));
  }

  const mp4Route = await inspectMediaSource(
    await trackedNamedFixture("mobile-video-source.3gp"),
    "mp4",
  );
  assert.equal(mp4Route?.codec, "H.264/AVC");
});

function isoBox(type, ...contents) {
  const payload = Buffer.concat(contents);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(payload.byteLength + 8);
  header.write(type, 4, 4, "ascii");
  return Buffer.concat([header, payload]);
}

const presentationMatrix = [0, -65536, 0, 65536, 0, 0, 0, 0, 0x4000_0000];
function isolatedPresentation({ version = 0, matrix = presentationMatrix, extensions = [], duplicateTrackHeader = false, entryCount = 1 } = {}) {
  const header = Buffer.alloc(version === 1 ? 96 : 84);
  header[0] = version;
  matrix.forEach((value, index) => header.writeInt32BE(value, (version === 1 ? 52 : 40) + index * 4));
  const trackHeader = isoBox("tkhd", header);
  const handler = Buffer.alloc(12);
  handler.write("vide", 8, 4, "ascii");
  const sample = Buffer.alloc(78);
  sample.writeUInt16BE(640, 24);
  sample.writeUInt16BE(360, 26);
  const count = Buffer.alloc(8);
  count.writeUInt32BE(entryCount, 4);
  const description = isoBox("stsd", count, isoBox("avc1", sample, ...extensions));
  const movie = isoBox("moov", isoBox("trak", trackHeader, ...(duplicateTrackHeader ? [trackHeader] : []),
    isoBox("mdia", isoBox("hdlr", handler), isoBox("minf", isoBox("stbl", description)))));
  return trackingBlob(new Blob([isoBox("ftyp", Buffer.from("isom")), movie]));
}

const aspect4by3 = isoBox("pasp", Buffer.from([0, 0, 0, 4, 0, 0, 0, 3]));
const nclx709 = isoBox("colr", Buffer.from([110, 99, 108, 120, 0, 1, 0, 1, 0, 1, 128]));

test("ISO presentation describes both tkhd versions, aspect, and explicit color range without reading codec data", async () => {
  for (const version of [0, 1]) {
    const source = isolatedPresentation({ version, extensions: [isoBox("avcC", Buffer.alloc(65_536)), aspect4by3, nclx709] });
    const result = await inspectMediaSource(source, "mp4");
    assert.deepEqual(result.streams[0].isoVideoPresentation, { rotation: 90, pixelAspect: [4, 3],
      color: { primaries: 1, transfer: 1, matrix: 1, range: "full" } });
    assert.ok(result.inspectedBytes < 512);
    assert.equal(result.inspectedBytes, source.reads.reduce((sum, [start, end]) => sum + end - start, 0));
    assert.ok(source.reads.every(([start, end]) => end - start <= 36));
  }
});

test("ISO presentation does not infer range from nclc or a rotation from a reflected matrix", async () => {
  const nclc = isoBox("colr", Buffer.from([110, 99, 108, 99, 0, 9, 0, 16, 0, 9]));
  const source = isolatedPresentation({ matrix: [-65536, 0, 0, 0, 65536, 0, 0, 0, 0x4000_0000], extensions: [nclc] });
  const result = await inspectMediaSource(source, "mov");
  assert.deepEqual(result.streams[0].isoVideoPresentation, { rotation: "other", color: { primaries: 9, transfer: 16, matrix: 9 } });
});

test("duplicate, malformed, over-budget, and multi-entry presentation declarations do not suppress the base stream", async () => {
  const invalidChild = Buffer.from([0, 0, 0, 1, 102, 114, 101, 101, 0]);
  const zeroAspect = isoBox("pasp", Buffer.from([0, 0, 0, 1, 0, 0, 0, 0]));
  for (const options of [
    { duplicateTrackHeader: true, extensions: [aspect4by3, aspect4by3, nclx709, nclx709] },
    { duplicateTrackHeader: true, extensions: [aspect4by3, nclx709, invalidChild] },
    { duplicateTrackHeader: true, extensions: [zeroAspect] },
    { duplicateTrackHeader: true, extensions: [aspect4by3, ...Array.from({ length: 24 }, () => isoBox("free"))] },
    { duplicateTrackHeader: true, entryCount: 2, extensions: [aspect4by3, nclx709] },
  ]) {
    const result = await inspectMediaSource(isolatedPresentation(options), "mp4");
    assert.equal(result.streams[0].codec, "H.264/AVC");
    assert.equal(result.streams[0].isoVideoPresentation, undefined);
  }
});

test("bounded Matroska inspection reports complex tracks and metadata", async () => {
  const source = await trackedNamedFixture("complex-remux-source.mkv");
  const result = await inspectMediaSource(source, "mkv");
  assert.ok(result);
  assert.equal(result.mediaType, "video");
  assert.equal(result.container, "Matroska");
  assert.equal(result.codec, "H.264/AVC");
  assert.equal(result.durationSeconds, 4.031);
  assert.equal(result.bitrateBps, 1_549_966);
  assert.equal(result.width, 640);
  assert.equal(result.height, 360);
  assert.ok(Math.abs(result.frameRate - 24) < 0.000001);
  assert.deepEqual(result.streams.map((stream) => stream.mediaType), [
    "video",
    "audio",
    "audio",
    "subtitle",
  ]);
  assert.equal(result.streams[1].codec, "AAC");
  assert.equal(result.streams[1].sampleRateHz, 48_000);
  assert.equal(result.streams[1].channelLayout, "Mono");
  assert.equal(result.streams[3].codec, "SubRip subtitle");
  assert.deepEqual(result.chapters, { kind: "matroska" });
  assert.deepEqual(result.streams[0].matroskaVideoPresentation, {
    color: { matrix: 1, transfer: 1, primaries: 1, range: "limited" }, rotation: 90,
  });
  assert.deepEqual(result.streams.map(({ languageTag }) => languageTag), [
    undefined, "eng", "spa", "fra",
  ]);
  assert.deepEqual(result.metadataSignals, [
    "Title",
    "Chapters",
    "Attachments",
    "Tags",
    "Declared languages of inspected tracks: stream 2: eng; stream 3: spa; stream 4: fra",
  ]);
  assert.equal(result.inspectedBytes, 4096);
  assert.deepEqual(source.reads, [[0, 4096]]);
});

test("bounded WebM inspection reports genuine VP9 and Opus tracks", async () => {
  const source = await trackedNamedFixture("webm-source.webm");
  const result = await inspectMediaSource(source, "webm");
  assert.ok(result);
  assert.equal(result.container, "WebM");
  assert.equal(result.codec, "VP9");
  assert.equal(result.durationSeconds, 2.008);
  assert.equal(result.bitrateBps, 379_084);
  assert.equal(result.width, 320);
  assert.equal(result.height, 180);
  assert.ok(Math.abs(result.frameRate - 24) < 0.000001);
  assert.deepEqual(result.streams.map((stream) => stream.codec), ["VP9", "Opus"]);
  assert.deepEqual(result.streams[0].matroskaVideoPresentation, { color: { range: "limited" } });
  assert.deepEqual(result.streams.map(({ languageTag }) => languageTag), [undefined, "eng"]);
  assert.equal(result.streams[1].sampleRateHz, 48_000);
  assert.equal(result.streams[1].channelLayout, "Mono");
  assert.equal(result.inspectedBytes, 4096);
  assert.deepEqual(source.reads, [[0, 4096]]);
});

const protectedMkvUrl = new URL("../test.mkv", import.meta.url);

test(
  "protected multi-gigabyte Matroska inspection reads at most 64 KiB",
  {
    skip: existsSync(protectedMkvUrl)
      ? false
      : "test.mkv is an intentionally untracked local stress fixture",
  },
  async () => {
    const handle = await open(protectedMkvUrl, "r");
    const stat = await handle.stat();
    const reads = [];
    const source = {
      size: stat.size,
      slice(start = 0, end = stat.size) {
        const boundedEnd = Math.min(end, stat.size);
        reads.push([start, boundedEnd]);
        return {
          async arrayBuffer() {
            const buffer = Buffer.alloc(boundedEnd - start);
            const { bytesRead } = await handle.read(
              buffer,
              0,
              buffer.byteLength,
              start,
            );
            assert.equal(bytesRead, buffer.byteLength);
            return buffer.buffer.slice(
              buffer.byteOffset,
              buffer.byteOffset + buffer.byteLength,
            );
          },
        };
      },
    };
    try {
      const result = await inspectMediaSource(source, "mkv");
      assert.ok(result);
      assert.equal(result.container, "Matroska");
      assert.equal(result.codec, "HEVC/H.265");
      assert.equal(result.durationSeconds, 12_340.096);
      assert.equal(result.width, 1_920);
      assert.equal(result.height, 804);
      assert.ok(Math.abs(result.frameRate - 24) < 0.000001);
      assert.deepEqual(result.streams.map((stream) => stream.mediaType), [
        "video",
        "audio",
        "subtitle",
      ]);
      assert.equal(result.streams[1].codec, "AAC");
      assert.equal(result.streams[1].sampleRateHz, 48_000);
      assert.equal(result.streams[1].channels, 6);
      assert.equal(result.inspectedBytes, reads.reduce((sum, [start, end]) => sum + end - start, 0));
      assert.ok(result.inspectedBytes <= MAX_MATROSKA_INSPECTION_BYTES);
      assert.ok(reads.slice(2).length >= 2 && reads.slice(2).every(([start, end]) => start > 2 ** 31 && end - start <= 8));
      assert.ok(result.metadataSignals.includes("Indexed attachments header"));
      assert.deepEqual(result.matroskaAttachments, [{ kind: "PNG", bytes: 25923 }]);
      assert.ok(result.inspectedBytes < 17 * 1024);
      assert.ok(reads.length <= 24);
      assert.ok(!result.metadataSignals.some(signal => /chapters/i.test(signal)));
      assert.ok(result.metadataSignals.includes("Indexed tags header"));
    } finally {
      await handle.close();
    }
  },
);

test("bounded FLV inspection combines real codec tags and script metadata", async () => {
  const source = await trackedNamedFixture("flash-video-source.flv");
  const result = await inspectMediaSource(source, "flv");
  assert.ok(result);
  assert.equal(result.container, "FLV");
  assert.equal(result.codec, "H.264/AVC");
  assert.equal(result.durationSeconds, 4.031);
  assert.equal(result.width, 640);
  assert.equal(result.height, 360);
  assert.equal(result.frameRate, 24);
  assert.deepEqual(result.streams.map((stream) => stream.codec), ["H.264/AVC", "AAC"]);
  assert.equal(result.streams[1].sampleRateHz, 48_000);
  assert.equal(result.streams[1].channelLayout, "Mono");
  assert.deepEqual(result.metadataSignals, ["Script metadata"]);
  assert.equal(result.inspectedBytes, MAX_FLV_INSPECTION_BYTES);
  assert.deepEqual(source.reads, [[0, MAX_FLV_INSPECTION_BYTES]]);
});

test("bounded MPEG-TS inspection follows PAT/PMT, PES, SPS, and ADTS", async () => {
  const source = await trackedNamedFixture("transport-source.mpegts");
  const result = await inspectMediaSource(source, "mpeg-ts");
  assert.ok(result);
  assert.equal(result.container, "MPEG transport stream");
  assert.equal(result.codec, "H.264/AVC");
  assert.ok(Math.abs(result.durationSeconds - 3.999667) < 0.000001);
  assert.equal(result.width, 640);
  assert.equal(result.height, 360);
  assert.equal(result.frameRate, 24);
  assert.deepEqual(result.streams.map((stream) => stream.codec), ["H.264/AVC", "AAC"]);
  assert.ok(Math.abs(result.streams[1].durationSeconds - 3.967833) < 0.000001);
  assert.equal(result.streams[1].sampleRateHz, 48_000);
  assert.equal(result.streams[1].channelLayout, "Mono");
  assert.deepEqual(result.metadataSignals, ["PAT/PMT program map"]);
  assert.equal(result.inspectedBytes, MAX_MPEG_TS_INSPECTION_BYTES);
  assert.deepEqual(source.reads, [
    [0, 65_536],
    [917_328, 982_864],
  ]);
});

test("directed AVI inspection skips movi while reporting both streams", async () => {
  const source = await trackedNamedFixture("legacy-video-source.avi");
  const result = await inspectMediaSource(source, "avi");
  assert.ok(result);
  assert.equal(result.container, "AVI");
  assert.equal(result.codec, "MPEG-4 Part 2");
  assert.ok(Math.abs(result.durationSeconds - 4.041667) < 0.000001);
  assert.equal(result.bitrateBps, 2_585_725);
  assert.equal(result.width, 640);
  assert.equal(result.height, 360);
  assert.equal(result.frameRate, 24);
  assert.deepEqual(result.streams.map((stream) => stream.codec), [
    "MPEG-4 Part 2",
    "MP3",
  ]);
  assert.equal(result.streams[1].durationSeconds, 4.032);
  assert.equal(result.streams[1].bitrateBps, 192_000);
  assert.equal(result.streams[1].sampleRateHz, 48_000);
  assert.equal(result.streams[1].channelLayout, "Mono");
  assert.deepEqual(result.metadataSignals, ["RIFF INFO metadata"]);
  assert.equal(result.inspectedBytes, 394);
  assert.equal(result.maximumInspectionBytes, MAX_AVI_INSPECTION_BYTES);
  assert.ok(source.reads.every(([start, end]) => end - start <= 56));
  assert.ok(source.reads.some(([start]) => start > 1_000_000));
});

test("bounded Ogg video inspection reports Theora and Vorbis logical streams", async () => {
  const source = await trackedNamedFixture("theora-video-source.ogv");
  const result = await inspectMediaSource(source, "ogv");
  assert.ok(result);
  assert.equal(result.container, "Ogg");
  assert.equal(result.codec, "Theora");
  assert.equal(result.durationSeconds, 4);
  assert.equal(result.bitrateBps, 1_427_744);
  assert.equal(result.width, 640);
  assert.equal(result.height, 360);
  assert.equal(result.frameRate, 24);
  assert.deepEqual(result.streams.map((stream) => stream.codec), [
    "Theora",
    "Vorbis",
  ]);
  assert.equal(result.streams[1].durationSeconds, 4);
  assert.equal(result.streams[1].bitrateBps, 96_000);
  assert.equal(result.streams[1].sampleRateHz, 48_000);
  assert.equal(result.streams[1].channelLayout, "Mono");
  assert.deepEqual(result.metadataSignals, [
    "Theora identification",
    "Vorbis identification",
  ]);
  assert.equal(result.inspectedBytes, MAX_OGV_INSPECTION_BYTES);
  assert.deepEqual(source.reads, [
    [0, 65_536],
    [646_288, 713_872],
  ]);
});

test("renamed payloads are rejected by Ogg, AMR, and ISO-BMFF inspection", async () => {
  const payload = new Blob([new Uint8Array(1_024)]);
  await assert.rejects(inspectMediaSource(payload, "ogg"), /valid Ogg page header/);
  await assert.rejects(inspectMediaSource(payload, "amr"), /valid AMR signature/);
  await assert.rejects(inspectMediaSource(payload, "m4a"), /no ISO-BMFF ftyp box/);
  await assert.rejects(inspectMediaSource(payload, "mp4"), /no ISO-BMFF ftyp box/);
  await assert.rejects(inspectMediaSource(payload, "mkv"), /valid EBML header/);
  await assert.rejects(inspectMediaSource(payload, "flv"), /valid FLV header/);
  await assert.rejects(
    inspectMediaSource(payload, "mpeg-ts"),
    /valid MPEG transport stream/,
  );
  await assert.rejects(inspectMediaSource(payload, "avi"), /valid RIFF\/AVI header/);
  await assert.rejects(
    inspectMediaSource(payload, "ogv"),
    /Theora identification header|too small to be Ogg video/,
  );
});

test("bounded ASF inspection reports WMA stream rather than container bitrate", async () => {
  const source = await trackedFixture("wma");
  const result = await inspectMediaSource(source, "wma");
  assert.ok(result);
  assert.equal(result.container, "ASF");
  assert.equal(result.codec, "Windows Media Audio 2");
  assert.ok(Math.abs(result.durationSeconds - 4) < 0.000001);
  assert.equal(result.bitrateBps, 320_000);
  assert.equal(result.sampleRateHz, 48_000);
  assert.equal(result.channelLayout, "Stereo");
  assert.deepEqual(result.metadataSignals, [
    "Content description",
    "Extended content description",
  ]);
  assert.equal(result.inspectedBytes, 326);
  assert.ok(source.reads.every(([start, end]) => end - start <= 80));
  await assert.rejects(
    inspectMediaSource(new Blob([new Uint8Array(1_024)]), "wma"),
    /valid ASF header object/,
  );
});

test("bounded IVF inspection validates codec, dimensions, rate, and first frame", async () => {
  for (const [fourcc, codec] of [
    ["AV01", "AV1"],
    ["VP80", "VP8"],
    ["VP90", "VP9"],
  ]) {
    const bytes = Buffer.alloc(144);
    bytes.write("DKIF", 0, "ascii");
    bytes.writeUInt16LE(0, 4);
    bytes.writeUInt16LE(32, 6);
    bytes.write(fourcc, 8, "ascii");
    bytes.writeUInt16LE(640, 12);
    bytes.writeUInt16LE(360, 14);
    bytes.writeUInt32LE(24, 16);
    bytes.writeUInt32LE(1, 20);
    bytes.writeUInt32LE(48, 24);
    bytes.writeUInt32LE(100, 32);
    const source = trackingBlob(new Blob([bytes]));
    const result = await inspectMediaSource(source, "ivf");
    assert.ok(result);
    assert.equal(result.container, "IVF");
    assert.equal(result.codec, codec);
    assert.equal(result.width, 640);
    assert.equal(result.height, 360);
    assert.equal(result.frameRate, 24);
    assert.equal(result.durationSeconds, 2);
    assert.equal(result.streams.length, 1);
    assert.equal(result.inspectedBytes, MAX_IVF_INSPECTION_BYTES);
    assert.deepEqual(source.reads, [[0, MAX_IVF_INSPECTION_BYTES]]);
  }
  await assert.rejects(
    inspectMediaSource(new Blob([new Uint8Array(144)]), "ivf"),
    /supported IVF header/,
  );
});

test("unsupported formats do not pretend to have detailed inspection", async () => {
  assert.equal(await inspectMediaSource(new Blob(["a,b\n1,2\n"]), "csv"), null);
});
