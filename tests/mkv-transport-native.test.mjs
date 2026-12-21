import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { transportSource, nativeBuffering, checkTransportComponents } from "../scripts/lib/mkv-transport-native.mjs";

test("packet vs buffered TS differs only in the native flush setting, never the final barriers", async () => {
  const master = await readFile("media/ffmpeg/within_remux.c", "utf8");
  const clock = await readFile("media/ffmpeg/h264-startup-prefix.inc", "utf8");
  const control = transportSource(master, clock, "packet");
  const buffered = transportSource(master, clock, "buffered");
  assert.equal(buffered.replace(nativeBuffering, ""), control);
  assert.equal(createHash("sha256").update(buffered).digest("hex"), "5fb9efd20aaea74910baf719ddd062e97fe8b72738d3e3a9e3411c4d10d3a74b");
  assert.match(control, /if \(profile != 24 \|\| audio_bit_rate/);
  assert.match(control, /within_h264_startup_dts\(count, par->video_delay/);
  assert.match(control, /av_write_trailer[\s\S]*avio_flush\(output_io\);\s+if \(output_io->error < 0\)[\s\S]*within_output_truncate[\s\S]*within_output_flush/);
  assert.throws(() => transportSource(master, clock, "any"));
  assert.throws(() => transportSource(master + " ", clock, "buffered"));
});

test("only the required transport muxers and Matroska demuxer, no encoders or protocols", () => {
  const names = ["ADTS_MUXER", "LATM_MUXER", "MATROSKA_DEMUXER", "MPEGTS_MUXER", "HEVC_PARSER", "AAC_PARSER", "HEVC_MP4TOANNEXB_BSF"];
  const header = names.map(name => "#define CONFIG_" + name + " 1\n").join("");
  checkTransportComponents(header);
  for (const name of names) assert.throws(() => checkTransportComponents(header.replace(name + " 1", name + " 0")));
  for (const extra of ["HEVC_DECODER", "H264_ENCODER", "HTTP_PROTOCOL", "MOV_MUXER"])
    assert.throws(() => checkTransportComponents(header + "#define CONFIG_" + extra + " 1\n"));
});
