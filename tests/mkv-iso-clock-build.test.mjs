import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { isoSource, checkBinary, checkComponents, heapBytes, hevcHeapBytes } from "../scripts/lib/mkv-iso-clock-build.mjs";
import { createHash } from "node:crypto";
import { chapterMuxer, chapterSource } from "../scripts/lib/mkv-avc-chapters-build.mjs";
import { avcMp4Source, avcProbeSource, checkAvcMp4Components, hevcMp4Source, checkHevcMp4Components } from "../scripts/lib/mkv-avc-mp4-build.mjs";

const read = file => readFile(new URL("../media/ffmpeg/" + file, import.meta.url), "utf8");
test("private AVC chapter writer bounds the MP4 chapter list and retains packet timing", async () => {
  const master = await read("within_remux.c"), prefix = await read("h264-startup-prefix.inc");
  const source = chapterSource(master, prefix);
  assert.equal(createHash("sha256").update(source).digest("hex"), "bc67f1fc0d2f2d79251a76dd4ec218084cb4bb615bc67f6c9ecb815a5f42ce85");
  assert.throws(() => chapterMuxer("wrong source"));
  for (const check of ["nb_chapters > 255", "av_strnlen(title->value, 256) > 255", "av_utf8_decode(",
    "c->start != chapter_end_ns", "c->end % 1000000", "c->end <= c->start", "av_dict_count(c->metadata) != 1",
    "initial_padding = (int)skip", "frag_keyframe+delay_moov+default_base_moof", "MP4 chapter copy failed"])
    assert.ok(source.includes(check), check);
  assert.doesNotMatch(source, /excluded from this MP4 remux profile/);
  assert.match(avcMp4Source(master, prefix), /excluded from this MP4 remux profile/);
});
test("private HEVC MP4 only: preserve existing clocks and AAC trim without a video decoder or encoder",async()=>{
  const wrapper = hevcMp4Source(await read("within_remux.c"),await read("h264-startup-prefix.inc"));
  assert.equal(createHash("sha256").update(wrapper).digest("hex"),"d487aa05d9087c6f5b09326ac70f5eeeea1a4a725c6dc634a28462c9e6f10cda");
  for (const literal of ["if (profile != 1 || audio_bit_rate","if (s->codecpar->codec_id != AV_CODEC_ID_HEVC)",
    "return stream->codecpar->codec_id == AV_CODEC_ID_HEVC;","if (profile == 1) {\n    const unsigned int prefix_stream_count",
    "within_h264_startup_dts(count, par->video_delay", "output_stream->codecpar->initial_padding = (int)skip;",
    "if (output_io->error < 0)", "frag_keyframe+delay_moov+default_base_moof", "AVFMT_AVOID_NEG_TS_DISABLED"])
    assert.ok(wrapper.includes(literal),literal);
  assert.doesNotMatch(wrapper,/packet_frame_rate|within_video_reencode|within_audio_transcode/);
  const header=["AAC_ADTSTOASC_BSF","VP9_SUPERFRAME_BSF","HEVC_PARSER","AAC_PARSER","AC3_PARSER",
    "MATROSKA_DEMUXER","MOV_MUXER","MP4_MUXER"].map(s=>"#define CONFIG_"+s+" 1\n").join("");
  checkHevcMp4Components(header);
  for (const extra of ["FILE_PROTOCOL","HEVC_DECODER","HEVC_ENCODER","H264_PARSER","AAC_DECODER","HTTP_PROTOCOL"])
    assert.throws(()=>checkHevcMp4Components(header+"#define CONFIG_"+extra+" 1\n"));
  assert.throws(()=>checkHevcMp4Components(header.replace("MP4_MUXER 1","MP4_MUXER 0")));
});

test("private high-rate AVC probe changes one byte ceiling, never heap, time or timestamp rules", async () => {
  const master = await read("within_remux.c"), prefix = await read("h264-startup-prefix.inc");
  const probe = avcProbeSource(master, prefix);
  assert.match(probe, /input_format->probesize = 5000000;/);
  assert.equal(probe.replace("probesize = 5000000;", "probesize = 2 * 1024 * 1024;"), avcMp4Source(master, prefix));
  assert.match(probe, /max_analyze_duration = 2 \* AV_TIME_BASE/);
  assert.match(probe, /Cannot preserve invalid or missing input timestamps/);
  assert.equal(heapBytes, 32 * 1048576);
});
test("H.264-only MP4 specialist retains timing, rejects HEVC and has no encoder or protocol", async () => {
  const source = avcMp4Source(await read("within_remux.c"), await read("h264-startup-prefix.inc"));
  assert.equal(createHash("sha256").update(source).digest("hex"),
    "49150996b6f415d4490929e9915102ba33574d4ab8725e18d50d98eee6770d7b");
  for (const literal of ["if (profile != 1 || audio_bit_rate", "if (profile == 1) {",
    "if (s->codecpar->codec_id != AV_CODEC_ID_H264)", "output_stream->codecpar->initial_padding = (int)skip;",
    "if (output_io->error < 0)", "frag_keyframe+delay_moov+default_base_moof", "AVFMT_AVOID_NEG_TS_DISABLED"])
    assert.ok(source.includes(literal), literal);
  const config = ["H264_DECODER", "MATROSKA_DEMUXER", "MOV_MUXER", "MP4_MUXER", "AAC_ADTSTOASC_BSF",
    "AC3_PARSER", "AAC_PARSER", "H264_PARSER", "VP9_SUPERFRAME_BSF"].map(k => "#define CONFIG_" + k + " 1\n").join("");
  checkAvcMp4Components(config);
  for (const key of ["TGP_MUXER", "HEVC_PARSER", "AAC_ENCODER", "FILE_PROTOCOL", "HTTP_PROTOCOL", "MOV_DEMUXER"])
    assert.throws(() => checkAvcMp4Components(config + "#define CONFIG_" + key + " 1\n"));
});
test("shipped MKV ISO writer matches the complete tested H.264 build, with neither HEVC nor a mutable run ID", async () => {
  const asset = n => readFile(new URL("../public/engines/mkv-iso/" + n, import.meta.url));
  const manifest = JSON.parse(await asset("build-manifest.json"));
  const control = JSON.parse(await readFile(new URL("../evidence/2026-12-20T19-11-45-653Z-mkv-iso-aac.json", import.meta.url))).staged.build;
  for (const k of ["config", "link", "files", "wrapper", "muxer", "header", "heapBytes"])
    assert.deepEqual(manifest[k], control[k], k);
  assert.deepEqual(manifest.profiles, ["mkv-to-mov", "mkv-to-3gp"]);
  assert.ok(!manifest.run && !manifest.head && !manifest.shared && !manifest.growth);
  assert.doesNotMatch(manifest.config.join(" "), /--enable-(?:gpl|nonfree|version3)|hevc/);
  for (const [name, pin] of Object.entries(manifest.files)) {
    const bytes = await asset(name);
    assert.equal(bytes.length, pin.bytes);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), pin.sha256);
  }
  checkBinary(await asset("within-mkv-iso-clock.wasm"), (await asset("within-mkv-iso-clock.mjs")).toString());
  checkComponents((await asset("config_components.h")).toString());
});
test("MOV and 3GP specialist preserves known clocks and only infers verified startup DTS", async () => {
  const master = await read("within_remux.c"), prefix = await read("h264-startup-prefix.inc");
  const source = isoSource(master, prefix);
  assert.equal(createHash("sha256").update(source).digest("hex"), "2dc784257137d33a2d598f551b96de775825b3d9c93eb13233e11196a70e6987");
  assert.throws(() => isoSource(master + " ", prefix));
  assert.throws(() => isoSource(master, prefix + " "));
  assert.match(source, /profile != 25 && profile != 26/);
  assert.match(source, /profile == 25 \|\| profile == 26/);
  assert.match(source, /within_h264_startup_dts\(/);
  assert.match(source, /initial_padding = \(int\)skip/);
  assert.match(source, /frag_keyframe\+delay_moov\+default_base_moof/);
  assert.doesNotMatch(source, /packet_frame_rate|within_video_reencode|within_audio_transcode/);
  assert.match(source, /output_io->error/);
  assert.equal(heapBytes, 32 * 1048576);
});
test("HEVC MOV specialist admits only profile 26, reads the bounded SPS reorder depth and links no decoder", async () => {
  const source = isoSource(await read("within_remux.c"), await read("h264-startup-prefix.inc"), true);
  assert.match(source, /if \(profile != 26 \|\| audio_bit_rate/);
  assert.match(source, /s->codecpar->codec_id != AV_CODEC_ID_HEVC/);
  assert.match(source, /par->codec_id == AV_CODEC_ID_HEVC\) &&/);
  assert.match(source, /within_h264_startup_dts\(count, par->video_delay/);
  assert.match(source, /initial_padding = \(int\)skip/);
  assert.doesNotMatch(source, /packet_frame_rate|within_video_reencode|within_audio_transcode/);
  const config = ["HEVC_PARSER", "AAC_PARSER", "MATROSKA_DEMUXER", "MOV_MUXER"].map(k => "#define CONFIG_" + k + " 1\n").join("");
  checkComponents(config, true);
  assert.throws(() => checkComponents(config.replace("HEVC_PARSER", "H264_PARSER"), true));
  for (const key of ["HEVC_DECODER", "AAC_DECODER", "TGP_MUXER", "H264_ENCODER", "HTTP_PROTOCOL"])
    assert.throws(() => checkComponents(config + "#define CONFIG_" + key + " 1\n", true));
  assert.equal(hevcHeapBytes, 25165824);
});
test("only H264 probing, Matroska demux and MOV/3GP mux are linked", () => {
  const config = ["H264_DECODER", "MATROSKA_DEMUXER", "MOV_MUXER", "TGP_MUXER"].map(k => "#define CONFIG_" + k + " 1\n").join("");
  checkComponents(config);
  for (const other of ["HTTP_PROTOCOL", "H264_ENCODER", "AAC_ENCODER", "HEVC_DECODER", "MP4_MUXER"])
    assert.throws(() => checkComponents(config + "#define CONFIG_" + other + " 1\n"));
});
