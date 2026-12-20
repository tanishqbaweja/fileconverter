import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { audioHelpers, checkBinary, checkComponents, heapBytes } from "../scripts/lib/video-flac-build.mjs";

const read = name => readFileSync(new URL("../media/ffmpeg/" + name, import.meta.url), "utf8");
test("video FLAC uses audited bounded IO, no queued interleaver and continuous decoded sample clocks", () => {
  const master = read("within_remux.c");
  const helpers = audioHelpers(master);
  assert.throws(() => audioHelpers(master + " "));
  assert.match(helpers, /llabs\(timestamp - expected\)/);
  assert.match(helpers, /next_pts = timestamp/);
  assert.match(helpers, /av_write_frame\(pipeline->output_format/);
  assert.doesNotMatch(helpers, /av_interleaved_write_frame|within_audio_transcode\(/);
  const wrapper = read("within_video_flac.c");
  assert.match(wrapper, /profile != 41/);
  assert.match(wrapper, /avcodec_find_decoder\(AV_CODEC_ID_AAC\)/);
  assert.match(wrapper, /avcodec_find_encoder\(AV_CODEC_ID_FLAC\)/);
  assert.match(wrapper, /av_write_frame\(out, p\)/);
  assert.match(wrapper, /dst->error/);
  assert.match(wrapper, /within_is_cancelled\(\)/);
  assert.match(wrapper, /avformat_find_stream_info\(in, probe\)/);
  assert.match(wrapper, /video-flac-startup.inc/);
  assert.doesNotMatch(wrapper, /av_guess_frame_rate/);
  assert.doesNotMatch(wrapper, /av_interleaved_write_frame|avcodec_find_decoder\(AV_CODEC_ID_H/);
});
test("video FLAC allows H.264 probe but excludes HEVC decoding, video encoding and protocols", () => {
  const config = ["AAC_DECODER", "H264_DECODER", "FLAC_ENCODER", "MATROSKA_DEMUXER", "MOV_DEMUXER", "MATROSKA_MUXER"]
    .map(name => "#define CONFIG_" + name + " 1\n").join("");
  checkComponents(config);
  for (const other of ["HTTP_PROTOCOL", "HEVC_DECODER", "H264_ENCODER", "HEVC_ENCODER", "MP4_MUXER"]) {
    assert.throws(() => checkComponents(config + "#define CONFIG_" + other + " 1\n"));
  }
  assert.throws(() => checkComponents(config.replace("FLAC_ENCODER", "OPUS_ENCODER")));
  assert.equal(heapBytes, 32 * 1048576);
  assert.throws(() => checkBinary(Buffer.alloc(8), ""));
});
