import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { isoSource, checkComponents, heapBytes } from "../scripts/lib/mkv-iso-clock-build.mjs";

const read = file => readFile(new URL("../media/ffmpeg/" + file, import.meta.url), "utf8");
test("MOV and 3GP specialist preserves known clocks and only infers verified startup DTS", async () => {
  const master = await read("within_remux.c"), prefix = await read("h264-startup-prefix.inc");
  const source = isoSource(master, prefix);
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
test("only H264 probing, Matroska demux and MOV/3GP mux are linked", () => {
  const config = ["H264_DECODER", "MATROSKA_DEMUXER", "MOV_MUXER", "TGP_MUXER"].map(k => "#define CONFIG_" + k + " 1\n").join("");
  checkComponents(config);
  for (const other of ["HTTP_PROTOCOL", "H264_ENCODER", "AAC_ENCODER", "HEVC_DECODER", "MP4_MUXER"])
    assert.throws(() => checkComponents(config + "#define CONFIG_" + other + " 1\n"));
});
