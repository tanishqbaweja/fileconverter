// Isolated, source-pinned H.264 ES -> VP8/VP9 WebM. No other demuxers
// or video inputs share the raw timestamp policy.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readWasmMemoryLimits } from "./wasm-memory-limits.mjs";

export const sha = data => createHash("sha256").update(data).digest("hex");
export const wrapperPin = "ae501a2e7b435b246a1056959ae93b7e573f1548b1729171eec5b215e0683068";
export const vpxPin = "7a479a3c66b9f5d5542a4c6a1b7d3768a983b1e5c14c60a9396edc9b649e015c";
export const ffPin = "464beb5e7bf0c311e68b45ae2f04e9cc2af88851abb4082231742a74d97b524c";
export const modes = Object.freeze({ solo: 1 });

export function avcWebmSource(master) {
  assert.equal(sha(master), wrapperPin);
  const section = (start, end) => {
    const i = master.indexOf(start), j = master.indexOf(end, i + 1);
    assert.ok(i >= 0 && j > i);
    return master.slice(i, j);
  };
  let src = section("#include <errno.h>", "static int supported_audio_artwork_codec") +
    section("typedef struct WithinVideoPipeline", "static int within_video_to_mpeg4(");
  const edit = (from, to) => {
    assert.equal(src.split(from).length, 2, from);
    src = src.replace(from, to);
  };
  edit("int requested_quality) {", "int requested_quality, AVRational raw_clock) {");
  edit(section("  const int raw_mpeg_video =", "  result = avformat_find_stream_info"), `  if (!input_format->iformat || strcmp(input_format->iformat->name, "h264")) {
    result = AVERROR_INVALIDDATA;
    goto cleanup;
  }
`);
  edit(section("  AVRational frame_rate = input_stream->avg_frame_rate;", "  const AVRational source_frame_rate = frame_rate;"),
    `  // Integer ratio of SPS time_scale and twice num_units_in_tick.
  // The raw demuxer's avg_frame_rate can be an unrelated default of 25.
  AVRational frame_rate = raw_clock;
  const int64_t expected_ticks = av_rescale_q(1, av_inv_q(raw_clock), input_stream->time_base);
  int64_t packet_number = 0;
  if (expected_ticks <= 0 || input_format->nb_streams != 1 ||
      input_stream->codecpar->codec_id != AV_CODEC_ID_H264) {
    result = AVERROR_INVALIDDATA;
    goto cleanup;
  }
`);
  edit("    av_packet_rescale_ts(pipeline->encoded_packet,", `    // WebM uses a millisecond time base. Calculate both ends from the
    // frame number; repeated rounded 41.67 ms durations would drift.
    const int64_t pts = pipeline->encoded_packet->pts;
    if (pts == AV_NOPTS_VALUE || pts < 0 || pts == INT64_MAX) return AVERROR_INVALIDDATA;
    const int64_t end = av_rescale_q(pts + 1, pipeline->encoder->time_base,
                                    pipeline->output_stream->time_base);
    av_packet_rescale_ts(pipeline->encoded_packet,`);
  edit("    pipeline->encoded_packet->stream_index =", `    if (end <= pipeline->encoded_packet->pts) return AVERROR_INVALIDDATA;
    pipeline->encoded_packet->duration = end - pipeline->encoded_packet->pts;
    pipeline->encoded_packet->stream_index =`);
  edit("  output_stream->time_base = encoder->time_base;", `  output_stream->time_base = encoder->time_base;
  output_stream->avg_frame_rate = frame_rate;
  output_stream->r_frame_rate = frame_rate;`);
  edit("      int64_t media_time =\n          packet_time_us(input_packet, input_stream);", `      if ((input_packet->flags & AV_PKT_FLAG_CORRUPT) ||
          input_packet->duration < expected_ticks - 1 ||
          input_packet->duration > expected_ticks + 1 ||
          input_packet->duration <= 0) {
        within_message(2, "H.264 packet timing conflicts with the progressive sequence clock.");
        result = AVERROR_INVALIDDATA;
        goto cleanup;
      }
      int64_t media_time = av_rescale_q(packet_number++, av_inv_q(raw_clock), AV_TIME_BASE_Q);`);
  edit('The WebM profile normalizes variable frame timing to the "\n            "source average frame rate.',
    'The WebM profile normalizes variable frame timing to the "\n            "progressive H.264 sequence clock.');
  edit("  result = av_write_trailer(output_format);", `  if (!packet_number || !pipeline.next_pts) {
    result = AVERROR_INVALIDDATA;
    goto cleanup;
  }
  result = av_write_trailer(output_format);`);
  return src + `
// Existing nine specialist fields followed by the explicit source clock.
EMSCRIPTEN_KEEPALIVE
int within_remux(int profile, int audio_rate, int sample_rate, int channels,
                 int codec, int width, int bitrate, int cap, int quality,
                 int source_num, int source_den) {
  if ((profile != 5 && profile != 10) || audio_rate || sample_rate || channels ||
      source_den <= 0 || source_num < source_den || source_num > 240LL * source_den)
    return AVERROR(EINVAL);
  return within_video_reencode(profile == 5 ? 1 : 2, 0, codec, width, bitrate,
                               cap, quality, (AVRational){source_num, source_den});
}
`;
}

export function checkAvcWebmBinary(wasm, glue) {
  assert.ok(wasm.length > 500000 && wasm.length <= 8 * 1048576 && WebAssembly.validate(wasm));
  assert.deepEqual(readWasmMemoryLimits(wasm), [
    { imported: true, initialPages: 512, maximumPages: 1536, shared: false },
  ]);
  assert.match(glue, /within_remux/);
  assert.match(glue, /withinBridge/);
  assert.match(glue, /Suspending/);
  assert.ok(!glue.includes("new Worker("));
  assert.ok(!glue.includes("MEMFS"));
}

export function checkAvcWebmComponents(source) {
  const names = [...source.matchAll(/^#define CONFIG_(\w+_(?:ENCODER|DECODER|DEMUXER|MUXER|PROTOCOL)) 1$/gm)]
    .map(m => m[1]).sort();
  assert.deepEqual(names, ["H264_DECODER", "H264_DEMUXER", "LIBVPX_VP8_ENCODER", "LIBVPX_VP9_ENCODER", "WEBM_MUXER"]);
  assert.match(source, /^#define CONFIG_H264_PARSER 1$/m);
  assert.match(source, /^#define CONFIG_VP9_SUPERFRAME_BSF 1$/m);
}
