// Private profile 41. The build supplies the existing pinned custom AVIO,
// artwork/chapter helpers, audio resampler, fixed FIFO and packet encoder.
// H.264 decoding is limited to startup inspection; copy all video packets.
#include "within_video_flac_helpers.h"
#include "h264-startup-dts.h"

#define TRY(call, label) do { result = (call); if (result < 0) { \
  report_av_error(label, result); goto cleanup; } } while (0)
#define REQUIRE(test, label) do { if (!(test)) { within_message(2, label); \
  result = AVERROR_INVALIDDATA; goto cleanup; } } while (0)

static void free_custom_io(AVIOContext **io) {
  if (*io) {
    av_freep(&(*io)->buffer);
    avio_context_free(io);
  }
}

static AVIOContext *new_custom_io(void *opaque, int writing) {
  uint8_t *buffer = av_malloc(WITHIN_AVIO_BUFFER_SIZE);
  if (!buffer) return NULL;
  AVIOContext *io = avio_alloc_context(buffer, WITHIN_AVIO_BUFFER_SIZE, writing,
      opaque, writing ? NULL : input_read, writing ? output_write : NULL,
      writing ? output_seek : input_seek);
  if (!io) av_free(buffer);
  return io;
}

EMSCRIPTEN_KEEPALIVE
int within_remux(int profile, int audio_bit_rate, int audio_sample_rate,
                 int audio_channels, int audio_codec, int audio_compression,
                 int audio_quality, int video_codec, int video_max_width,
                 int video_bit_rate, int video_frame_rate, int video_quality) {
  if (profile != 41 || audio_bit_rate || audio_sample_rate || audio_channels ||
      audio_codec || audio_compression || audio_quality || video_codec ||
      video_max_width || video_bit_rate || video_frame_rate || video_quality ||
      within_has_sync_input() || within_has_sync_output()) return AVERROR(EINVAL);
  int result = 0, audio = -1, video = -1, covers = 0;
  int64_t artwork_bytes = 0, frames = 0, last_dts = AV_NOPTS_VALUE;
  AVFormatContext *in = NULL, *out = NULL;
  AVIOContext *src = NULL, *dst = NULL;
  WithinInput input = {.size = (int64_t)within_input_size()};
  WithinOutput output = {0};
  WithinAudioPipeline a = {0};
  AVPacket *p = NULL;
  AVPacket **prefetched_packets = NULL;
  int prefetched_packet_count = 0, prefetched_packet_capacity = 0, next_prefetched = 0;
  AVDictionary *probe[32] = {0};
  AVDictionary *options = NULL;
  REQUIRE(input.size > 0, "Empty media file.");
  src = new_custom_io(&input, 0);
  in = avformat_alloc_context();
  REQUIRE(src && in, "Bounded input allocation failed.");
  in->pb = src;
  in->flags |= AVFMT_FLAG_CUSTOM_IO;
  in->probesize = 2 * 1024 * 1024;
  in->max_analyze_duration = 2 * AV_TIME_BASE;
  in->max_streams = 32;
  TRY(avformat_open_input(&in, NULL, NULL, NULL), "Container probe failed");
  REQUIRE(in->nb_streams && in->nb_streams <= 32, "Invalid stream count.");
  for (unsigned i = 0; i < in->nb_streams; ++i)
    if (in->streams[i]->codecpar->codec_id == AV_CODEC_ID_H264)
      TRY(av_dict_set(&probe[i], "threads", "1", 0), "Probe settings");
  TRY(avformat_find_stream_info(in, probe), "Stream inspection failed");
  REQUIRE(in->nb_streams && in->nb_streams <= 32 && in->nb_chapters <= 1024,
          "Too many source tracks or chapters.");
  TRY(avformat_alloc_output_context2(&out, NULL, "matroska", NULL), "Matroska allocation failed");
  REQUIRE(out, "No Matroska muxer.");
  // Keep one-to-one stream indices. Fail the whole request instead of
  // dropping unrepresentable tracks or assuming an attachment is video.
  for (unsigned i = 0; i < in->nb_streams; ++i) {
    AVStream *s = in->streams[i], *t = avformat_new_stream(out, NULL);
    AVCodecParameters *par = s->codecpar;
    REQUIRE(t && t->index == (int)i, "Stream allocation failed.");
    t->time_base = s->time_base;
    t->disposition = s->disposition;
    TRY(av_dict_copy(&t->metadata, s->metadata, 0), "Stream tags");
    if (s->disposition & AV_DISPOSITION_ATTACHED_PIC) {
      REQUIRE(bounded_audio_artwork_stream(s) && ++covers <= WITHIN_MATROSKA_ARTWORK_MAX_IMAGES &&
              (artwork_bytes += s->attached_pic.size) <= WITHIN_MATROSKA_ARTWORK_MAX_TOTAL_BYTES,
              "Unsupported or oversized attached picture.");
      TRY(avcodec_parameters_copy(t->codecpar, par), "Cover properties");
      TRY(configure_matroska_artwork_attachment(t, s, covers), "Cover attachment");
      continue;
    }
    if (par->codec_type == AVMEDIA_TYPE_AUDIO) {
      REQUIRE(audio < 0 && par->codec_id == AV_CODEC_ID_AAC, "Requires exactly one AAC audio track.");
      audio = (int)i;
      continue;
    }
    if (par->codec_type == AVMEDIA_TYPE_VIDEO) {
      REQUIRE(video < 0 && (par->codec_id == AV_CODEC_ID_H264 || par->codec_id == AV_CODEC_ID_HEVC) &&
              par->extradata_size > 0 && par->width > 0 && par->height > 0,
              "Requires one H.264 or HEVC video with configuration data.");
      video = (int)i;
      t->sample_aspect_ratio = s->sample_aspect_ratio;
      t->avg_frame_rate = s->avg_frame_rate;
    } else {
      REQUIRE(par->codec_type == AVMEDIA_TYPE_SUBTITLE && par->codec_id == AV_CODEC_ID_SUBRIP,
              "Only UTF-8 SubRip subtitle tracks and bounded picture attachments are supported.");
    }
    TRY(avcodec_parameters_copy(t->codecpar, par), "Track properties");
    t->codecpar->codec_tag = 0;
  }
  REQUIRE(audio >= 0 && video >= 0, "A video track and an AAC track are required.");
  TRY(copy_chapters(out, in), "Chapter copy");
  TRY(av_dict_copy(&out->metadata, in->metadata, 0), "Container metadata");
  AVFormatContext *input_format = in;
  int stream_map[32];
  for (unsigned i = 0; i < in->nb_streams; ++i) stream_map[i] = (int)i;
  // The pinned prefix keeps all tracks in order, changing only missing
  // startup DTS validated against the first known DTS and observed PTS.
#include "video-flac-startup.inc"
  const AVCodec *decode = avcodec_find_decoder(AV_CODEC_ID_AAC);
  const AVCodec *encode = avcodec_find_encoder(AV_CODEC_ID_FLAC);
  REQUIRE(decode && encode, "Required AAC or FLAC codec unavailable.");
  a.decoder = avcodec_alloc_context3(decode);
  a.encoder = avcodec_alloc_context3(encode);
  REQUIRE(a.encoder && a.decoder, "Codec allocation failed.");
  TRY(avcodec_parameters_to_context(a.decoder, in->streams[audio]->codecpar), "AAC settings");
  a.decoder->pkt_timebase = in->streams[audio]->time_base;
  a.decoder->thread_count = 1;
  TRY(avcodec_open2(a.decoder, decode, NULL), "AAC initialization");
  REQUIRE(a.decoder->sample_rate >= 8000 && a.decoder->sample_rate <= 48000 &&
          a.decoder->ch_layout.nb_channels >= 1 && a.decoder->ch_layout.nb_channels <= 8 &&
          a.decoder->ch_layout.order == AV_CHANNEL_ORDER_NATIVE,
          "Requires AAC with an explicit speaker layout and 8–48 kHz sample rate.");
  TRY(av_channel_layout_copy(&a.encoder->ch_layout, &a.decoder->ch_layout), "Speaker layout");
  a.encoder->time_base = (AVRational){1, a.decoder->sample_rate};
  a.encoder->sample_rate = a.decoder->sample_rate;
  a.encoder->sample_fmt = AV_SAMPLE_FMT_S16;
  a.encoder->flags |= AV_CODEC_FLAG_GLOBAL_HEADER | AV_CODEC_FLAG_BITEXACT;
  a.encoder->compression_level = 0;
  a.encoder->thread_count = 1;
  TRY(avcodec_open2(a.encoder, encode, NULL), "FLAC initialization");
  a.output_frame_samples = a.encoder->frame_size;
  REQUIRE(a.output_frame_samples > 0 && a.output_frame_samples <= 8192, "Invalid FLAC block size.");
  a.output_stream = out->streams[audio];
  a.output_format = out;
  a.output_stream->time_base = a.encoder->time_base;
  TRY(avcodec_parameters_from_context(a.output_stream->codecpar, a.encoder), "FLAC parameters");
  TRY(swr_alloc_set_opts2(&a.resampler, &a.encoder->ch_layout, a.encoder->sample_fmt,
      a.encoder->sample_rate, &a.decoder->ch_layout, a.decoder->sample_fmt,
      a.decoder->sample_rate, 0, NULL), "PCM conversion");
  TRY(swr_init(a.resampler), "PCM initialization");
  a.fifo = av_audio_fifo_alloc(a.encoder->sample_fmt, a.encoder->ch_layout.nb_channels,
                               WITHIN_AUDIO_FIFO_MAX_SAMPLES);
  a.decoded_frame = av_frame_alloc();
  a.converted_frame = av_frame_alloc();
  a.encoded_packet = av_packet_alloc();
  p = av_packet_alloc();
  REQUIRE(a.fifo && a.decoded_frame && a.converted_frame && a.encoded_packet && p,
          "Frame or packet allocation failed.");

  dst = new_custom_io(&output, 1);
  REQUIRE(dst, "Bounded output allocation failed.");
  out->pb = dst;
  out->flags |= AVFMT_FLAG_CUSTOM_IO | AVFMT_FLAG_BITEXACT;
  out->avoid_negative_ts = AVFMT_AVOID_NEG_TS_DISABLED;
  TRY(av_dict_set(&options, "live", "1", 0), "Matroska streaming");
  TRY(av_dict_set(&options, "cluster_time_limit", "2000", 0), "Cluster time");
  TRY(av_dict_set(&options, "cluster_size_limit", "2097152", 0), "Cluster size");
  TRY(avformat_write_header(out, &options), "Matroska header");
  REQUIRE(!av_dict_count(options), "Unsupported Matroska options.");
  within_message(1, "Video is copied. AAC is decoded to 16-bit PCM and encoded as FLAC. No seek index or container duration is written.");


  for (;;) {
    if (next_prefetched < prefetched_packet_count)
      av_packet_move_ref(p, prefetched_packets[next_prefetched++]);
    else if ((result = av_read_frame(in, p)) < 0) break;
    if (within_is_cancelled()) { result = AVERROR_EXIT; goto cleanup; }
    int i = p->stream_index;
    REQUIRE(i >= 0 && i < (int)out->nb_streams && !(p->flags & AV_PKT_FLAG_CORRUPT) &&
            p->size <= 4194304, "Unexpected, corrupt or oversized media packet.");
    AVStream *s = in->streams[i];
    if (s->disposition & AV_DISPOSITION_ATTACHED_PIC) {
      av_packet_unref(p);
      continue;
    }
    if (i == audio) {
      TRY(drain_audio_decoder(&a, p), "AAC decode or FLAC encode");
    } else {
      REQUIRE(p->pts != AV_NOPTS_VALUE, "Missing presentation timestamp.");
      if (i == video) {
        REQUIRE(p->dts > last_dts && p->pts >= p->dts, "Invalid video decode order.");
        last_dts = p->dts;
        if (!(frames++ % 128)) {
          within_progress((double)input.position, (double)output.size,
            (double)packet_time_us(p, s), (double)in->duration,
            (double)emscripten_get_heap_size());
        }
      } else if (p->dts == AV_NOPTS_VALUE) {
        p->dts = p->pts;
      }
      av_packet_rescale_ts(p, s->time_base, out->streams[i]->time_base);
      p->pos = -1;
      TRY(av_write_frame(out, p), "Packet copy");
    }
    av_packet_unref(p);
  }
  REQUIRE(result == AVERROR_EOF && frames && !src->error, "Incomplete video read.");
  TRY(drain_audio_decoder(&a, NULL), "AAC drain");
  TRY(flush_audio_resampler(&a), "PCM drain");
  TRY(drain_audio_fifo(&a, 1), "Audio FIFO drain");
  TRY(write_audio_packets(&a, NULL), "FLAC drain");
  REQUIRE(a.decoded_samples > 0, "No audio samples.");
  TRY(av_write_trailer(out), "Matroska finalization");
  avio_flush(dst);
  TRY(dst->error, "Destination error");
  REQUIRE(output.size > 0, "No output bytes.");
  TRY(within_output_truncate((double)output.size), "Destination length");
  TRY(within_output_flush(), "Destination flush");
  result = 0;
cleanup:
  for (int i = 0; i < 32; ++i) av_dict_free(&probe[i]);
  for (int i = 0; i < prefetched_packet_count; ++i) av_packet_free(&prefetched_packets[i]);
  av_free(prefetched_packets);
  av_packet_free(&p);
  av_packet_free(&a.encoded_packet);
  av_frame_free(&a.decoded_frame);
  av_frame_free(&a.converted_frame);
  if (a.fifo) av_audio_fifo_free(a.fifo);
  swr_free(&a.resampler);
  avcodec_free_context(&a.decoder);
  avcodec_free_context(&a.encoder);
  av_dict_free(&options);
  if (out) { out->pb = NULL; avformat_free_context(out); }
  if (in) { in->pb = NULL; avformat_close_input(&in); }
  free_custom_io(&dst);
  free_custom_io(&src);
  return result;
}
