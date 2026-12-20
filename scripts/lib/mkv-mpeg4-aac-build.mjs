// Private MKV -> MPEG-4 Part 2 + copied AAC. Keep the public wrapper untouched.
import assert from "node:assert/strict";
import { makeVpxTimelineSource } from "../../media/ffmpeg/vpx-aac-candidate.mjs";
import { readWasmMemoryLimits } from "./wasm-memory-limits.mjs";

export function specialistSource(master) {
  const parent = makeVpxTimelineSource(master, { masterSource: true });
  assert.equal(parent.generatedSha256, "447d8d0d2e666dcc489f077babe9f32f8ca360d9bca6f276238f192de3c6df43");
  const entry = parent.generated.indexOf("EMSCRIPTEN_KEEPALIVE\nint within_remux(");
  assert.ok(entry > 0);
  const signature = parent.generated.slice(entry, parent.generated.indexOf(" {", entry));
  let source = parent.generated.slice(0, entry);
  const replace = (before, after) => {
    assert.equal(source.split(before).length, 2, before);
    source = source.replace(before, () => after);
  };
  replace("  output_stream->sample_aspect_ratio = encoder->sample_aspect_ratio;",
    `  output_stream->sample_aspect_ratio = encoder->sample_aspect_ratio;
  output_stream->disposition = input_stream->disposition;
  output_stream->avg_frame_rate = encoder->framerate;
  const AVPacketSideData *matrix = av_packet_side_data_get(
      input_stream->codecpar->coded_side_data, input_stream->codecpar->nb_coded_side_data,
      AV_PKT_DATA_DISPLAYMATRIX);
  if (matrix) {
    if (matrix->size != 9 * sizeof(int32_t)) { result = AVERROR_INVALIDDATA; goto cleanup; }
    AVPacketSideData *dest = av_packet_side_data_new(&output_stream->codecpar->coded_side_data,
        &output_stream->codecpar->nb_coded_side_data, AV_PKT_DATA_DISPLAYMATRIX, matrix->size, 0);
    if (!dest) { result = AVERROR(ENOMEM); goto cleanup; }
    memcpy(dest->data, matrix->data, matrix->size);
  }`);
  replace("      if (avformat_query_codec(output_format->oformat, source->codecpar->codec_id, FF_COMPLIANCE_NORMAL) <= 0) {",
    "      if (source->codecpar->codec_id != AV_CODEC_ID_AAC || source->codecpar->extradata_size <= 0) {");
  // Skip samples can span several access units (5,058 samples on the original).
  // Keep each packet's own duration and PTS. Only the edit represents skip.
  replace("      int64_t exact_priming = 0;\n", "");
  replace(`            // Retain the previously validated sub-millisecond Matroska tick
            // correction only for the matching negative-preroll packet.
            exact_priming = av_rescale_q(skip, (AVRational){1, rate}, destination->time_base);
`, "");
  replace(`      if (exact_priming > 0) {
        input_packet->pts = input_packet->dts = -exact_priming;
        input_packet->duration = exact_priming;
      }
`, "");
  replace("    if (!webm && stream->codecpar->codec_type == AVMEDIA_TYPE_AUDIO) {",
    `    if (stream->codecpar->codec_type == AVMEDIA_TYPE_VIDEO &&
        !(stream->disposition & AV_DISPOSITION_ATTACHED_PIC)) {
      within_message(2, "Multiple video tracks require a separate encoding route.");
      result = AVERROR(ENOSYS); goto cleanup;
    }
    if (!webm && stream->codecpar->codec_type == AVMEDIA_TYPE_AUDIO) {`);
  replace("  AVStream *input_stream = input_format->streams[video_stream_index];",
    `  AVStream *input_stream = input_format->streams[video_stream_index];
  if (input_stream->codecpar->codec_id != AV_CODEC_ID_HEVC &&
      input_stream->codecpar->codec_id != AV_CODEC_ID_H264) {
    within_message(2, "The private specialist requires H.264 or HEVC video.");
    result = AVERROR(ENOSYS); goto cleanup;
  }`);
  return source + signature + ` {
  if (profile != 4 || audio_bit_rate || audio_sample_rate || audio_channels ||
      audio_codec || audio_compression || audio_quality) return AVERROR(EINVAL);
  return within_video_to_mpeg4(video_codec, video_max_width, video_bit_rate,
                               video_frame_rate, video_quality);
}
`;
}

export const heapBytes = 96 * 1048576;
export function checkBinary(wasm, glue) {
  assert.deepEqual(readWasmMemoryLimits(wasm), [{
    imported: true, initialPages: heapBytes / 65536, maximumPages: heapBytes / 65536, shared: false,
  }]);
  assert.ok(WebAssembly.validate(wasm));
  assert.ok(glue.includes("WebAssembly.Suspending") && glue.includes("WebAssembly.promising"));
}
