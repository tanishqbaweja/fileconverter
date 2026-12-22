// Private extension: same AVC/AAC payload and fragment rules, bounded
// chapter metadata before the header, never an extra pass over the file.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { exactAacMovSha256 } from "../../media/ffmpeg/mkv-exact-aac-timeline-candidate.mjs";
import { avcMp4Source } from "./mkv-avc-mp4-build.mjs";

function once(source, before, after) {
  assert.equal(source.split(before).length, 2, before.slice(0,80));
  const result = source.replace(before, () => after);
  assert.equal(result.replace(after, () => before), source);
  return result;
}

// The QuickTime text track writer must propagate every packet failure.
// Keep both timed text and the Nero chapter list. Neither changes A/V.
export function chapterMuxer(source) {
  assert.equal(createHash("sha256").update(source).digest("hex"), exactAacMovSha256);
  return once(source, "            ff_mov_write_packet(s, pkt);\n            av_freep(&pkt->data);",
    `            ret = ff_mov_write_packet(s, pkt);
            av_freep(&pkt->data);
            if (ret < 0) {
                av_packet_unref(pkt);
                return ret;
            }`);
}

export function chapterSource(master, prefix) {
  let source = avcMp4Source(master, prefix);
  const start = source.indexOf("  if (input_format->nb_chapters > 0 && !matroska_output) {");
  const stop = source.indexOf("  }\n  result = avformat_alloc_output_context2(", start);
  assert.ok(start > 0 && stop > start);
  source = once(source, source.slice(start, stop + 3), `  // Matroska chapter times use nanoseconds. QuickTime uses the same
  // 1 kHz clock as our movie. Don't round, truncate a title, collapse
  // gaps, or silently write only the first 255 entries in chpl.
  if (input_format->nb_chapters > 255) {
    within_message(2, "MP4 supports at most 255 chapters in this profile.");
    result = AVERROR(ENOBUFS);
    goto cleanup;
  }
  int64_t chapter_end_ns = 0;
  for (unsigned i = 0; i < input_format->nb_chapters; ++i) {
    const AVChapter *c = input_format->chapters[i];
    const AVDictionaryEntry *title = av_dict_get(c->metadata, "title", NULL, 0);
    if (!title || av_dict_count(c->metadata) != 1 ||
        !title->value[0] || av_strnlen(title->value, 256) > 255 ||
        c->time_base.num != 1 || c->time_base.den != 1000000000 ||
        c->start != chapter_end_ns || c->end <= c->start ||
        c->end % 1000000 || c->end / 1000000 > INT32_MAX) {
      within_message(2, "MP4 chapters need consecutive millisecond ranges from zero, titles of 1 to 255 UTF-8 bytes and no extra chapter tags.");
      result = AVERROR_INVALIDDATA;
      goto cleanup;
    }
    const uint8_t *p = (const uint8_t *)title->value, *limit = p + strlen(title->value);
    while (p < limit) {
      int32_t code;
      if (av_utf8_decode(&code, &p, limit, 0) < 0) {
        within_message(2, "A chapter title is not valid UTF-8.");
        result = AVERROR_INVALIDDATA;
        goto cleanup;
      }
    }
    chapter_end_ns = c->end;
  }`);
  source = once(source, "#include <libavutil/avutil.h>", "#include <libavutil/avutil.h>\n#include <libavutil/avstring.h>");
  source = once(source, `  if (matroska_output) {
    result = copy_chapters(output_format, input_format);
    if (result < 0) {
      report_av_error("Matroska chapter copy failed", result);`, `  if (input_format->nb_chapters) {
    result = copy_chapters(output_format, input_format);
    if (result < 0) {
      report_av_error("MP4 chapter copy failed", result);`);
  return once(source, '    av_dict_set(&muxer_options, "use_editlist", "1", 0);',
    `    av_dict_set(&muxer_options, "use_editlist", "1", 0);
    result = av_dict_set(&muxer_options, "movie_timescale", "1000", 0);
    if (result < 0) goto cleanup;`);
}
