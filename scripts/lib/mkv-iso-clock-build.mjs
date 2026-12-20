// Isolate MKV timing changes from all released wrappers.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { makeMkvExactAacMovSource } from "../../media/ffmpeg/mkv-exact-aac-timeline-candidate.mjs";
import { h264StartupPrefixSha256 } from "../../media/ffmpeg/mkv-h264-startup-candidate.mjs";
import { makeHevcKnownDtsPrefix } from "../../media/ffmpeg/mkv-hevc-known-dts-candidate.mjs";
import { readWasmMemoryLimits } from "./wasm-memory-limits.mjs";

const sha = data => createHash("sha256").update(data).digest("hex");
export function isoMuxer(base, patch) {
  const { generated } = makeMkvExactAacMovSource(base, patch);
  const old = "const int exact_aac_priming = mov->mode == MODE_MP4 &&";
  assert.equal(generated.split(old).length, 2);
  return generated.replace(old, "const int exact_aac_priming = (mov->mode == MODE_MOV || mov->mode == MODE_3GP) &&");
}

// QuickTime supports a user-data atom per track. Carry FFmpeg's existing
// role mapping in that atom, alongside the track title. This is metadata
// interoperability, not a promise that a player enforces the source flag.
// Never synthesize a role, change stream types or touch sample data.
export function hevcMovRoles(muxer) {
  assert.equal(sha(muxer), "424350fe672bb231f05dc6f619f286b82d6d1cca60dbeffcd33c1bdd65623619");
  const old = "    if (mov->mode & MODE_MP4) {\n        if ((ret = mov_write_track_kinds(pb_buf, st)) < 0)\n            return ret;";
  const replacement = "    if (mov->mode & (MODE_MP4|MODE_MOV)) {\n" +
    "        if ((ret = mov_write_track_kinds(pb_buf, st)) < 0) {\n" +
    "            ffio_free_dyn_buf(&pb_buf);\n            return ret;\n        }";
  assert.equal(muxer.split(old).length, 2);
  const result = muxer.replace(old, replacement);
  assert.equal(result.replace(replacement, old), muxer);
  return result;
}

export function isoSource(master, prefix, hevc = false) {
  assert.equal(sha(master), "ae501a2e7b435b246a1056959ae93b7e573f1548b1729171eec5b215e0683068");
  assert.equal(sha(prefix), h264StartupPrefixSha256);
  if (hevc) prefix = makeHevcKnownDtsPrefix(Buffer.from(prefix)).generated;
  const start = master.indexOf("EMSCRIPTEN_KEEPALIVE\nint within_remux(");
  const end = master.indexOf("static int within_audio_transcode(");
  assert.ok(start > end && end > 0);
  let source = master.slice(0, end) + '#include "h264-startup-dts.h"\n' + master.slice(start);
  const replace = (before, after) => {
    assert.equal(source.split(before).length, 2, before.slice(0, 80));
    source = source.replace(before, () => after);
  };
  const section = (first, last, after) => {
    const i = source.indexOf(first), j = source.indexOf(last, i);
    assert.ok(i >= 0 && j > i);
    replace(source.slice(i, j), after);
  };
  section("  if (profile == 3 || profile == 6", "  if (input.size <= 0)", `
  if ((profile != 25 && profile != 26) || audio_bit_rate || audio_sample_rate ||
      audio_channels || audio_codec || audio_compression || audio_quality ||
      video_codec || video_max_width || video_bit_rate || video_frame_rate || video_quality)
    return AVERROR(EINVAL);
`);
  replace("  input_format->probesize = 2 * 1024 * 1024;",
    "  input_format->max_streams = 32;\n  input_format->probesize = 2 * 1024 * 1024;");
  replace("  if (inspect_stream_info) {", "  if (container_threegp_output || container_mov_output || inspect_stream_info) {");
  replace("    result = avformat_find_stream_info(input_format, NULL);", `    unsigned stream_count = input_format->nb_streams;
    if (!stream_count || stream_count > 32) { result = AVERROR_INVALIDDATA; goto cleanup; }
    AVDictionary *opts[32] = {0};
    for (unsigned i = 0; i < stream_count; i++) {
      AVStream *s = input_format->streams[i];
      if (s->codecpar->codec_type == AVMEDIA_TYPE_VIDEO && !(s->disposition & AV_DISPOSITION_ATTACHED_PIC)) {
        if (s->codecpar->codec_id != AV_CODEC_ID_H264) { result = AVERROR_INVALIDDATA; break; }
        result = av_dict_set(&opts[i], "threads", "1", 0);
        if (result < 0) break;
      }
    }
    if (result >= 0) result = avformat_find_stream_info(input_format, opts);
    for (unsigned i = 0; i < stream_count; i++) av_dict_free(&opts[i]);`);
  section("  if (container_mpegts_output || container_mov_output) {\n    int video_streams_remaining",
    "#ifdef WITHIN_OGV_COPY\n  int ivf_video_stream_index",
    prefix.replace("if (profile == 1)", "if (profile == 25 || profile == 26)") + "\n");
  replace('"frag_keyframe+empty_moov+default_base_moof", 0);',
    `"frag_keyframe+delay_moov+default_base_moof", 0);
    output_format->avoid_negative_ts = AVFMT_AVOID_NEG_TS_DISABLED;
    av_dict_set(&muxer_options, "use_editlist", "1", 0);
    av_dict_set(&muxer_options, "frag_size", "4194304", 0);
    av_dict_set(&muxer_options, "frag_duration", "5000000", 0);`);
  section("    AVRational packet_frame_rate = input_stream->avg_frame_rate;", "    last_dts[input_index] = packet->dts;", `
    if ((packet->flags & AV_PKT_FLAG_CORRUPT) || packet->pts == AV_NOPTS_VALUE ||
        packet->dts == AV_NOPTS_VALUE || packet->pts < packet->dts ||
        (last_dts[input_index] != AV_NOPTS_VALUE && packet->dts <= last_dts[input_index])) {
      within_message(2, "Cannot preserve invalid or missing input timestamps.");
      result = AVERROR_INVALIDDATA;
      goto cleanup;
    }
    /* Preserve demuxer-declared AAC priming at sample precision before
       handing the first selected AAC packet to the delayed ISO muxer.
       last_dts is per input stream and is still unset here on its first packet. */
    if (input_stream->codecpar->codec_id == AV_CODEC_ID_AAC &&
        last_dts[input_index] == AV_NOPTS_VALUE) {
      size_t skip_size = 0;
      const uint8_t *skip_data = av_packet_get_side_data(
          packet, AV_PKT_DATA_SKIP_SAMPLES, &skip_size);
      const int rate = input_stream->codecpar->sample_rate;
      const int header_padding = input_stream->codecpar->initial_padding;
      if ((skip_data && skip_size < 10) || rate <= 0 ||
          header_padding < 0 || header_padding > rate) {
        within_message(2, "AAC priming metadata is malformed or exceeds the bounded one-second limit.");
        av_packet_unref(packet);
        result = AVERROR_INVALIDDATA;
        goto cleanup;
      }
      const uint32_t skip = skip_data ? read_little_endian_uint32(skip_data)
                                      : (uint32_t)header_padding;
      if (skip > (uint32_t)rate ||
          (header_padding > 0 && skip != (uint32_t)header_padding)) {
        within_message(2, "AAC priming metadata conflicts or exceeds the bounded one-second limit.");
        av_packet_unref(packet);
        result = AVERROR_INVALIDDATA;
        goto cleanup;
      }
      output_stream->codecpar->initial_padding = (int)skip;
    }
`);
  if (hevc) {
    // MOV only. Read the validated reorder depth from HEVC SPS headers,
    // never synthesize a nominal frame clock or allocate decoded frames.
    replace("if ((profile != 25 && profile != 26) ||", "if (profile != 26 ||");
    replace("if (profile == 25 || profile == 26) {", "if (profile == 26) {");
    replace("if (s->codecpar->codec_id != AV_CODEC_ID_H264)", "if (s->codecpar->codec_id != AV_CODEC_ID_HEVC)");
    replace('        result = av_dict_set(&opts[i], "threads", "1", 0);\n        if (result < 0) break;',
      "        /* Decoder-free header parser; no codec options. */");
  }
  replace("  avio_flush(output_io);", `  avio_flush(output_io);
  if (output_io->error < 0) { result = output_io->error; goto cleanup; }`);
  return source;
}

export function checkComponents(header, hevc = false) {
  const enabled = [...header.matchAll(/^#define CONFIG_(\w+_(?:DECODER|ENCODER|DEMUXER|MUXER|PROTOCOL)) 1$/gm)]
    .map(match => match[1]);
  if (hevc) {
    assert.deepEqual(enabled.sort(), ["MATROSKA_DEMUXER", "MOV_MUXER"]);
    assert.match(header, /^#define CONFIG_HEVC_PARSER 1$/m);
    assert.match(header, /^#define CONFIG_AAC_PARSER 1$/m);
  } else assert.deepEqual(enabled.sort(), ["H264_DECODER", "MATROSKA_DEMUXER", "MOV_MUXER", "TGP_MUXER"]);
}

export const heapBytes = 32 * 1048576;
export const hevcHeapBytes = 24 * 1048576;
export function checkBinary(wasm, glue, hevc = false) {
  const pages = (hevc ? hevcHeapBytes : heapBytes) / 65536;
  assert.deepEqual(readWasmMemoryLimits(wasm), [{
    imported: true, initialPages: pages, maximumPages: pages, shared: false,
  }]);
  assert.ok(WebAssembly.validate(wasm));
  assert.ok(glue.includes("WebAssembly.Suspending") && glue.includes("WebAssembly.promising"));
}
