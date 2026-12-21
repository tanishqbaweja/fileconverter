import assert from "node:assert/strict";
import { isoSource } from "./mkv-iso-clock-build.mjs";

// The same bounded H.264 probe and DTS prefix as the published MOV/3GP
// specialist, but profile 1 writes the actual FFmpeg MP4 muxer. Never
// accept the HEVC branch of the generic profile, even after probing.
export function avcMp4Source(master, prefix) {
  return mp4Source(master, prefix, false);
}

// HEVC is a separate private parser-only binary. Neither a new branch
// in the release H.264 core nor a relabelled QuickTime stream.
export function hevcMp4Source(master, prefix) {
  return mp4Source(master, prefix, true);
}

function mp4Source(master, prefix, hevc) {
  let source = isoSource(master, prefix, hevc);
  const replace = (before, after) => {
    assert.equal(source.split(before).length, 2, before);
    source = source.replace(before, () => after);
  };
  replace(hevc ? "if (profile != 26 ||" : "if ((profile != 25 && profile != 26) ||", "if (profile != 1 ||");
  const startup = " {\n    const unsigned int prefix_stream_count = input_format->nb_streams;";
  replace((hevc ? "if (profile == 26)" : "if (profile == 25 || profile == 26)") + startup, "if (profile == 1)" + startup);
  replace("if (container_threegp_output || container_mov_output || inspect_stream_info) {",
    "if (profile == 1 || inspect_stream_info) {");
  replace("if (profile != 2 &&\n      stream->codecpar->codec_type == AVMEDIA_TYPE_VIDEO) {\n" +
    "    return stream->codecpar->codec_id == AV_CODEC_ID_H264 ||\n" +
    "           stream->codecpar->codec_id == AV_CODEC_ID_HEVC;",
    "if (profile == 1 && stream->codecpar->codec_type == AVMEDIA_TYPE_VIDEO) {\n" +
    "    return stream->codecpar->codec_id == AV_CODEC_ID_" + (hevc ? "HEVC" : "H264") + ";");
  replace("if (av1_webm_output || matroska_output || container_mpegts_output ||\n      container_threegp_output || container_mov_output ||\n      container_flv_output ||\n      audio_extraction_output) {",
    "if (profile == 1) {");
  return source;
}

// Private high-bitrate qualification. A 2 MiB packet probe can end after
// just three pictures, before libavformat can recover the first DTS. Keep
// the 2 s time cap, 32 MiB fixed heap and all timestamp checks unchanged.
export function avcProbeSource(master, prefix) {
  const source = avcMp4Source(master, prefix);
  const limit = "input_format->probesize = 2 * 1024 * 1024;";
  assert.equal(source.split(limit).length, 2);
  return source.replace(limit, "input_format->probesize = 5000000;");
}

export function checkAvcMp4Components(config) {
  checkMp4Components(config, ["H264_DECODER", "H264_PARSER"]);
}

export function checkHevcMp4Components(config) {
  checkMp4Components(config, ["HEVC_PARSER"]);
}

function checkMp4Components(config, video) {
  const enabled = [...config.matchAll(/^#define CONFIG_(\w+_(?:DECODER|ENCODER|DEMUXER|MUXER|PROTOCOL|PARSER|BSF)) 1$/gm)]
    .map(m => m[1]).sort();
  // MP4 selects its MOV backend; no QuickTime profile is accepted by C.
  // FFmpeg selects the AC-3 parser and VP9 superframe filter internally;
  // neither is an allowed packet-copy codec or an enabled decoder.
  assert.deepEqual(enabled, ["AAC_ADTSTOASC_BSF", "AAC_PARSER", "AC3_PARSER", ...video,
    "MATROSKA_DEMUXER", "MOV_MUXER", "MP4_MUXER", "VP9_SUPERFRAME_BSF"]);
}
