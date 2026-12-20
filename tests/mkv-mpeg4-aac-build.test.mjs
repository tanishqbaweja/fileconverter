import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { specialistSource, heapBytes, checkBinary } from "../scripts/lib/mkv-mpeg4-aac-build.mjs";

const master = await readFile(new URL("../media/ffmpeg/within_remux.c", import.meta.url), "utf8");
const source = specialistSource(master);
test("single-vector B-frame variants share timing, AAC and the identical two-frame bound", () => {
  const fast = specialistSource(master, "bframes"), rd = specialistSource(master, "bframesrd");
  assert.equal(specialistSource(master, "bidir").replace("  encoder->flags |= AV_CODEC_FLAG_4MV;\n", ""), fast);
  assert.equal(rd.replace("  encoder->mb_decision = FF_MB_DECISION_RD;\n", ""), fast);
  assert.notEqual(rd, fast);
  assert.match(fast, /encoder->max_b_frames = 2;/);
  assert.doesNotMatch(rd, /AV_CODEC_FLAG_4MV|encoder->trellis/);
});
test("motion comparison varies only B-picture depth; decoded source types cannot override it", () => {
  const motion = specialistSource(master, "motion"), bidir = specialistSource(master, "bidir");
  assert.equal(bidir.replace("encoder->max_b_frames = 2;", "encoder->max_b_frames = 0;"), motion);
  assert.notEqual(motion, bidir);
  assert.equal(motion.replace("  encoder->flags |= AV_CODEC_FLAG_4MV;\n", "")
    .replace("    frame_to_encode->pict_type = AV_PICTURE_TYPE_NONE;\n    frame_to_encode->flags &= ~AV_FRAME_FLAG_KEY;\n", ""), source);
  assert.match(bidir, /frame_to_encode->pts = av_rescale_q\(source_pts/);
  assert.match(bidir, /write_video_packets\(&pipeline, NULL\)/);
});
test("both private block-decision variants keep the exact AAC, timing and video configuration", () => {
  const rd = specialistSource(master, "rd"), trellis = specialistSource(master, "trellis");
  assert.equal(rd.replace("  encoder->mb_decision = FF_MB_DECISION_RD;\n", ""), source);
  assert.equal(trellis.replace("  encoder->trellis = 1;\n", ""), rd);
  assert.notEqual(source, rd);
  assert.notEqual(rd, trellis);
  assert.throws(() => specialistSource(master, "unknown"));
});
test("private video+AAC wrapper is deterministic and pinned to an unmodified release source", () => {
  assert.equal(createHash("sha256").update(source).digest("hex"), "8b2c5f853d71702182f3bd67e46ff376f6039ca0199b13d4c8d00d5b57f5aca6");
  assert.throws(() => specialistSource(master + "\n"));
  assert.match(source, /profile != 4 \|\| audio_bit_rate/);
  assert.match(source, /codec_id != AV_CODEC_ID_HEVC &&\s+input_stream->codecpar->codec_id != AV_CODEC_ID_H264/);
  assert.match(source, /output_stream->disposition = input_stream->disposition/);
  assert.match(source, /av_packet_side_data_new\(&output_stream->codecpar->coded_side_data/);
  assert.match(source, /frame_to_encode->pts = av_rescale_q\(source_pts/);
});
test("copy every AAC stream with an edit, not a packet duration equal to multi-packet priming", () => {
  assert.match(source, /destination->codecpar->initial_padding = \(int\)skip/);
  assert.match(source, /mp4_audio_map\[index\] = destination->index/);
  assert.doesNotMatch(source, /input_packet->duration = exact_priming/);
  assert.match(source, /frag_keyframe\+delay_moov\+default_base_moof/);
  assert.match(source, /max_interleave_delta = AV_TIME_BASE/);
  assert.match(source, /"frag_size", "1048576"/);
  assert.match(source, /copy_chapters\(output_format, input_format\)/);
});
test("64 MiB relink keeps the byte-exact B + RD encoder source and rejects invalid modules", () => {
  assert.equal(heapBytes, 64 * 1048576);
  assert.equal(createHash("sha256").update(specialistSource(master, "bframesrd")).digest("hex"),
    "38ef7bf93d1c4493c79cdd3d117f31d764a5b01587ebc412a6f89d09bd299889");
  assert.throws(() => checkBinary(Buffer.from("0061736d01000000", "hex"), ""));
});
