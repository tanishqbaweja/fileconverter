// Private, H.264 probe only. Reuse the audited AVIO and audio FIFO code.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readWasmMemoryLimits } from "./wasm-memory-limits.mjs";

export function audioHelpers(master) {
  assert.equal(createHash("sha256").update(master).digest("hex"),
    "ae501a2e7b435b246a1056959ae93b7e573f1548b1729171eec5b215e0683068");
  const boundary = master.indexOf("static int within_audio_transcode(");
  assert.ok(boundary > 0);
  let source = master.slice(0, boundary);
  const edit = (before, after) => {
    assert.equal(source.split(before).length, 2, before);
    source = source.replace(before, () => after);
  };
  edit("  int64_t next_pts;", "  int64_t next_pts;\n  int64_t decoded_samples;");
  edit("    av_packet_rescale_ts(pipeline->encoded_packet,",
    `    // FLAC can signal a final STREAMINFO update without an audio block.
    if (!pipeline->encoded_packet->size) {
      av_packet_unref(pipeline->encoded_packet);
      continue;
    }
    av_packet_rescale_ts(pipeline->encoded_packet,`);
  edit("av_interleaved_write_frame(pipeline->output_format,", "av_write_frame(pipeline->output_format,");
  const anchor = "  AVFrame *input = pipeline->decoded_frame;";
  edit(anchor, anchor + `
  if (input->pts == AV_NOPTS_VALUE || input->nb_samples <= 0 ||
      input->sample_rate != pipeline->encoder->sample_rate ||
      input->format != pipeline->decoder->sample_fmt ||
      av_channel_layout_compare(&input->ch_layout, &pipeline->encoder->ch_layout))
    return AVERROR_INVALIDDATA;
  int64_t timestamp = av_rescale_q(input->pts, pipeline->decoder->pkt_timebase,
                                    pipeline->encoder->time_base);
  if (timestamp < 0 || timestamp > INT64_MAX / 2) return AVERROR_INVALIDDATA;
  if (!pipeline->decoded_samples) pipeline->next_pts = timestamp;
  int64_t expected = pipeline->next_pts + av_audio_fifo_size(pipeline->fifo);
  // Permit Matroska millisecond rounding, never silently bridge gaps.
  if (llabs(timestamp - expected) > (input->sample_rate + 499) / 500)
    return AVERROR_INVALIDDATA;
  pipeline->decoded_samples += input->nb_samples;`);
  return source;
}

export function checkComponents(header) {
  const allowed = ["AAC_DECODER", "H264_DECODER", "FLAC_ENCODER", "MATROSKA_DEMUXER", "MOV_DEMUXER", "MATROSKA_MUXER"];
  const enabled = [...header.matchAll(/^#define CONFIG_(\w+_(?:DECODER|ENCODER|DEMUXER|MUXER|PROTOCOL)) 1$/gm)]
    .map(match => match[1]);
  assert.deepEqual(enabled.sort(), allowed.sort());
}

export const heapBytes = 32 * 1048576;
export function checkBinary(wasm, glue) {
  assert.deepEqual(readWasmMemoryLimits(wasm), [{
    imported: true, initialPages: heapBytes / 65536, maximumPages: heapBytes / 65536, shared: false,
  }]);
  assert.ok(WebAssembly.validate(wasm));
  assert.ok(glue.includes("WebAssembly.Suspending") && glue.includes("WebAssembly.promising"));
}
