// Private HEVC/AAC Matroska → TS. Reuse the tested decoder-free SPS
// and known-DTS startup path. The release wrapper and assets are untouched.
import assert from "node:assert/strict";
import { isoSource } from "./mkv-iso-clock-build.mjs";

export const nativeBuffering = "  output_format->flush_packets = 0;\n";
export const transportArms = ["packet", "buffered"];

export function transportSource(master, prefix, arm) {
  assert.ok(transportArms.includes(arm));
  let source = isoSource(master, prefix, true);
  function replace(before, after) {
    assert.equal(source.split(before).length, 2, before);
    source = source.replace(before, () => after);
  }
  replace("if (profile != 26 || audio_bit_rate", "if (profile != 24 || audio_bit_rate");
  replace("if (profile == 26) {\n    const unsigned int prefix_stream_count",
    "if (profile == 24) {\n    const unsigned int prefix_stream_count");
  // No ISO-specific edit lists or AAC track overrides in transport streams.
  const begin = source.indexOf("    /* Preserve demuxer-declared AAC priming");
  const end = source.indexOf("    last_dts[input_index] = packet->dts;", begin);
  assert.ok(begin > 0 && end > begin);
  source = source.slice(0, begin) + source.slice(end);
  // Only suppress early flush markers. Keep explicit trailer flush,
  // error propagation, bounded callback sizes and final truncate/flush.
  if (arm === "buffered") replace("  output_format->pb = output_io;\n", "  output_format->pb = output_io;\n" + nativeBuffering);
  return source;
}

export function checkTransportComponents(header) {
  const enabled = Array.from(header.matchAll(/^#define CONFIG_(\w+_(?:DECODER|ENCODER|DEMUXER|MUXER|PROTOCOL)) 1$/gm), m => m[1]);
  assert.deepEqual(enabled.sort(), ["ADTS_MUXER", "LATM_MUXER", "MATROSKA_DEMUXER", "MPEGTS_MUXER"]);
  for (const required of ["HEVC_PARSER", "AAC_PARSER", "HEVC_MP4TOANNEXB_BSF"])
    assert.ok(header.split("\n").includes("#define CONFIG_" + required + " 1"), required);
}
