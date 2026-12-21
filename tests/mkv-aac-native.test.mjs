import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { aacCopySource, checkAacComponents, heapBytes } from "../scripts/lib/mkv-aac-native.mjs";

test("Matroska audio specialist only dispatches to the two retained packet copy profiles", async () => {
  const master = await readFile("media/ffmpeg/within_remux.c", "utf8");
  const source = aacCopySource(master);
  assert.equal(createHash("sha256").update(source).digest("hex"), "30d32e8d5367306a77242a6e4d846e224f9810d17ef5318932fddf885d0075f9");
  assert.match(source, /profile != 2 && profile != 19/);
  assert.doesNotMatch(source, /within_audio_transcode\(|within_video_to_mpeg4\(/);
  assert.match(source, /av_write_trailer[\s\S]*avio_flush\(output_io\);\s+if \(output_io->error < 0\)[\s\S]*within_output_truncate/);
  assert.ok(source.includes("empty_moov+default_base_moof") && source.includes("frag_duration"));
  assert.equal(heapBytes, 24 * 1048576);
  assert.throws(() => aacCopySource(master + " "));
});

test("only Matroska and the required muxers and bitstream filter, no codecs or external protocols", () => {
  const ids = ["MATROSKA_DEMUXER", "ADTS_MUXER", "MP4_MUXER", "MOV_MUXER", "AAC_ADTSTOASC_BSF"];
  const header = ids.map(s => "#define CONFIG_" + s + " 1\n").join("");
  checkAacComponents(header);
  for (const id of ids) assert.throws(() => checkAacComponents(header.replace(id + " 1", id + " 0")));
  for (const extra of ["HEVC_DECODER", "AAC_ENCODER", "HTTP_PROTOCOL", "AVI_MUXER"])
    assert.throws(() => checkAacComponents(header + "#define CONFIG_" + extra + " 1\n"));
});
