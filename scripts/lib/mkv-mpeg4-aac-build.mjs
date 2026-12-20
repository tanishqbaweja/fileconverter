// Private MKV -> MPEG-4 Part 2 + copied AAC. Keep the public wrapper untouched.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { makeVpxTimelineSource } from "../../media/ffmpeg/vpx-aac-candidate.mjs";
import { readWasmMemoryLimits } from "./wasm-memory-limits.mjs";

// Private single-pass MPEG-4 uses a 60 kHz presentation clock, not frame
// numbers. The generic controller's PTS / fps assigns 2,500 seconds of
// bits per second at 24 fps. Only change budgeting, never packet clocks.
export function rateControlClock(file, source) {
  const edits = {
    "ratecontrol.h": ["97f0043f1a4789c40dd2d4519c10f21cbfa413186a4c7f143f1f8f1be15e6b49",
      "typedef struct RateControlContext{",
      "typedef struct RateControlContext{\n    int within_clock_started;\n    int64_t within_clock_origin;"],
    "ratecontrol.c": ["2911bd4cc03b67017d59c1e53b8264bf1a7de5c2f369b3a9af3e0efcbb8f6085",
      "        else\n            wanted_bits_double = m->bit_rate * (double)dts_pic->f->pts / fps;",
      `        else {
            if (!rcc->within_clock_started) {
                rcc->within_clock_origin = dts_pic->f->pts;
                rcc->within_clock_started = 1;
            }
            const double elapsed_ticks = (double)dts_pic->f->pts - rcc->within_clock_origin;
            wanted_bits_double = m->bit_rate * FFMAX(0.0, elapsed_ticks) * av_q2d(s->c.avctx->time_base);
        }`],
  };
  assert.ok(Object.hasOwn(edits, file));
  const [parent, before, after] = edits[file];
  assert.equal(createHash("sha256").update(source).digest("hex"), parent);
  assert.equal(source.split(before).length, 2);
  return source.replace(before, () => after);
}

export function specialistSource(master, decisions = "simple") {
  assert.ok(["simple", "rd", "trellis", "motion", "bidir", "bframes", "bframesrd"].includes(decisions));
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
  if (["motion", "bidir", "bframes", "bframesrd"].includes(decisions)) {
    // Do not hand HEVC's own picture-type schedule to MPEG-4. Its runs of
    // B pictures can exceed the encoder's bounded reorder allowance. Set
    // only frame-header hints, never the pixels or presentation clock.
    replace("    result = write_video_packets(pipeline, frame_to_encode);",
      `    frame_to_encode->pict_type = AV_PICTURE_TYPE_NONE;
    frame_to_encode->flags &= ~AV_FRAME_FLAG_KEY;
    result = write_video_packets(pipeline, frame_to_encode);`);
    const fourVectors = decisions === "motion" || decisions === "bidir";
    replace("  encoder->max_b_frames = 0;",
      (fourVectors ? "  encoder->flags |= AV_CODEC_FLAG_4MV;\n" : "") +
      (decisions === "bframesrd" ? "  encoder->mb_decision = FF_MB_DECISION_RD;\n" : "") +
      "  encoder->max_b_frames = " + (decisions === "motion" ? 0 : 2) + ";");
  } else if (decisions !== "simple") {
    replace("  encoder->max_b_frames = 0;",
      "  encoder->max_b_frames = 0;\n  encoder->mb_decision = FF_MB_DECISION_RD;" +
      (decisions === "trellis" ? "\n  encoder->trellis = 1;" : ""));
  }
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

// Relink only the B-frame + RD winner, keeping frame and queue bounds.
// A smaller fixed heap must still pass exact output and original startup.
export const heapBytes = 64 * 1048576;
export function checkBinary(wasm, glue) {
  assert.deepEqual(readWasmMemoryLimits(wasm), [{
    imported: true, initialPages: heapBytes / 65536, maximumPages: heapBytes / 65536, shared: false,
  }]);
  assert.ok(WebAssembly.validate(wasm));
  assert.ok(glue.includes("WebAssembly.Suspending") && glue.includes("WebAssembly.promising"));
}
