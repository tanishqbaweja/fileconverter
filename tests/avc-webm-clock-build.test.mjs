import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { avcWebmSource, checkAvcWebmComponents, sha } from "../scripts/lib/avc-webm-build.mjs";

test("only a verified AVC source clock drives the encoder, capped sampling and millisecond boundaries", async () => {
  const src = await readFile("media/ffmpeg/within_remux.c", "utf8");
  assert.throws(() => avcWebmSource(src + " "));
  const candidate = avcWebmSource(src);
  assert.equal(sha(candidate), "3bcf279d70d9a71895b8b9d78a2be529c18554ae07f9b271faf3d7ad0dbb62bc");
  assert.match(candidate, /AVRational frame_rate = raw_clock;[\s\S]*av_cmp_q\(requested, source_frame_rate\)/);
  assert.doesNotMatch(candidate, /input_stream->avg_frame_rate|packet_time_us\(/);
  assert.match(candidate, /end - pipeline->encoded_packet->pts/);
  assert.match(candidate, /input_packet->duration > expected_ticks \+ 1/);
});

test("no undeclared codecs, containers or protocols", () => {
  const config = ["H264_DECODER", "H264_PARSER", "H264_DEMUXER", "LIBVPX_VP8_ENCODER", "LIBVPX_VP9_ENCODER", "WEBM_MUXER", "VP9_SUPERFRAME_BSF"]
    .map(x => "#define CONFIG_" + x + " 1\n").join("");
  checkAvcWebmComponents(config);
  assert.throws(() => checkAvcWebmComponents(config.replace("VP9_SUPERFRAME_BSF", "OTHER_BSF")));
  assert.throws(() => checkAvcWebmComponents(config + "#define CONFIG_HTTP_PROTOCOL 1\n"));
  assert.throws(() => checkAvcWebmComponents(config.replace("H264_DECODER", "VP8_DECODER")));
});
