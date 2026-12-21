// Pinned AVIO and bounded audio FIFO. No video decoding or encoding.
#include <libavutil/intreadwrite.h>
#include "libavcodec/opus/parse.h"

#define MAX_PACKETS_PER_TRACK 65536
#define MAX_WEBM_PACKET (4 * 1024 * 1024)

static int compatible_webm_track(const AVCodecParameters *p) {
  if (p->codec_type == AVMEDIA_TYPE_VIDEO)
    return p->codec_id == AV_CODEC_ID_VP9 && p->width > 0 && p->width <= 4096 &&
           p->height > 0 && p->height <= 4096 &&
           (p->profile == AV_PROFILE_UNKNOWN || p->profile == AV_PROFILE_VP9_0) &&
           (p->format == AV_PIX_FMT_NONE || p->format == AV_PIX_FMT_YUV420P);
  if (p->codec_type != AVMEDIA_TYPE_AUDIO || p->codec_id != AV_CODEC_ID_OPUS ||
      p->sample_rate != 48000 || p->extradata_size != 19 || !p->extradata)
    return 0;
  const uint8_t *h = p->extradata;
  return !memcmp(h, "OpusHead", 8) && h[8] == 1 && h[18] == 0 &&
         (h[9] == 1 || h[9] == 2) && h[9] == p->ch_layout.nb_channels &&
         AV_RL16(h + 10) == p->initial_padding;
}

// The Opus TOC gives the exact PCM clock. WebM timestamps are often
// rounded to whole milliseconds. Reject discontinuities rather than
// smoothing real gaps; use the exact source trim for the first/last sample.
static int opus_clock(AVPacket *pkt, const AVStream *src, int first,
                      int64_t *next, int *trimmed) {
  OpusPacket packet = {0};
  if (*trimmed || ff_opus_parse_packet(&packet, pkt->data, pkt->size, 0) < 0)
    return AVERROR_INVALIDDATA;
  const int samples = packet.frame_duration * packet.frame_count;
  if (samples < 120 || samples > 5760) return AVERROR_INVALIDDATA;
  size_t len = 0;
  const uint8_t *side = av_packet_get_side_data(pkt, AV_PKT_DATA_SKIP_SAMPLES, &len);
  if (side && len < 10) return AVERROR_INVALIDDATA;
  uint32_t skip = side ? AV_RL32(side) : 0;
  uint32_t discard = side ? AV_RL32(side + 4) : 0;
  if (skip && (!first || skip != src->codecpar->initial_padding)) return AVERROR_INVALIDDATA;
  if (discard >= samples) return AVERROR_INVALIDDATA;
  if (first) *next = -src->codecpar->initial_padding;
  const int64_t pts = av_rescale_q(pkt->pts, src->time_base, (AVRational){1, 48000});
  if (pts < *next - 48 || pts > *next + 48) return AVERROR_INVALIDDATA;
  pkt->pts = pkt->dts = *next;
  pkt->duration = samples;
  *next += samples - discard;
  *trimmed = discard > 0;
  return 0;
}

// VP9 in MP4: one visible picture, possibly preceded by non-displayed
// reference frames in the same indexed superframe. No payload repacking.
static int vp9_sample(const uint8_t *data, unsigned size, int key) {
  const unsigned marker = data[size - 1];
  unsigned frames = 1, width = 0, limit = size;
  if ((marker & 0xe0) == 0xc0) {
    frames = (marker & 7) + 1;
    width = ((marker >> 3) & 3) + 1;
    const unsigned index_size = 2 + frames * width;
    if (size <= index_size || data[size - index_size] != marker) return 0;
    limit -= index_size;
  }
  unsigned offset = 0;
  for (unsigned i = 0; i < frames; ++i) {
    unsigned bytes = size;
    if (width) {
      bytes = 0;
      for (unsigned j = 0; j < width; ++j)
        bytes |= (unsigned)data[limit + 1 + i * width + j] << (8 * j);
    }
    if (!bytes || bytes > limit - offset) return 0;
    const uint8_t *frame = data + offset;
    const int visible = i + 1 == frames;
    if ((frame[0] & 0xfa) != (visible ? 0x82 : 0x80)) return 0;
    const int intra = !(frame[0] & 4);
    if (intra != (key && i == 0)) return 0;
    if (intra && (bytes < 4 || AV_RB24(frame + 1) != 0x498342)) return 0;
    offset += bytes;
  }
  return offset == limit;
}

// Use the decoder's packet skip and discard data, not a shortened
// container duration. ALAC encodes the resulting signed 16-bit samples.
static int setup_alac(WithinAudioPipeline *a, AVStream *src, AVStream *dst, AVFormatContext *out) {
  const AVCodec *dec = avcodec_find_decoder(AV_CODEC_ID_OPUS);
  const AVCodec *enc = avcodec_find_encoder(AV_CODEC_ID_ALAC);
  if (!dec || !enc) return AVERROR(ENOSYS);
  a->decoder = avcodec_alloc_context3(dec);
  a->encoder = avcodec_alloc_context3(enc);
  if (!a->decoder || !a->encoder) return AVERROR(ENOMEM);
  int ret = avcodec_parameters_to_context(a->decoder, src->codecpar);
  if (ret < 0) return ret;
  a->decoder->pkt_timebase = (AVRational){1,48000};
  a->decoder->thread_count = 1;
  if ((ret = avcodec_open2(a->decoder,dec,NULL)) < 0) return ret;
  if (a->decoder->sample_rate != 48000 || a->decoder->ch_layout.nb_channels != src->codecpar->ch_layout.nb_channels)
    return AVERROR_INVALIDDATA;
  if ((ret = av_channel_layout_copy(&a->encoder->ch_layout,&a->decoder->ch_layout)) < 0) return ret;
  a->encoder->time_base = (AVRational){1,48000};
  a->encoder->sample_rate = 48000;
  a->encoder->sample_fmt = AV_SAMPLE_FMT_S16P;
  a->encoder->bits_per_raw_sample = 16;
  a->encoder->flags |= AV_CODEC_FLAG_GLOBAL_HEADER | AV_CODEC_FLAG_BITEXACT;
  a->encoder->thread_count = 1;
  if ((ret = avcodec_open2(a->encoder,enc,NULL)) < 0) return ret;
  a->output_frame_samples = a->encoder->frame_size;
  if (a->output_frame_samples <= 0 || a->output_frame_samples > 8192) return AVERROR_INVALIDDATA;
  a->output_stream = dst;
  a->output_format = out;
  if ((ret = avcodec_parameters_from_context(dst->codecpar,a->encoder)) < 0) return ret;
  if ((ret = swr_alloc_set_opts2(&a->resampler,&a->encoder->ch_layout,a->encoder->sample_fmt,48000,
       &a->decoder->ch_layout,a->decoder->sample_fmt,48000,0,NULL)) < 0) return ret;
  if ((ret = swr_init(a->resampler)) < 0) return ret;
  a->fifo = av_audio_fifo_alloc(a->encoder->sample_fmt,a->encoder->ch_layout.nb_channels,WITHIN_AUDIO_FIFO_MAX_SAMPLES);
  a->decoded_frame = av_frame_alloc();
  a->converted_frame = av_frame_alloc();
  a->encoded_packet = av_packet_alloc();
  return a->fifo && a->decoded_frame && a->converted_frame && a->encoded_packet ? 0 : AVERROR(ENOMEM);
}

EMSCRIPTEN_KEEPALIVE
int within_remux(int profile, int audio_bit_rate, int audio_sample_rate,
                 int audio_channels, int audio_codec, int audio_compression,
                 int audio_quality, int video_codec, int video_max_width,
                 int video_bit_rate, int video_frame_rate, int video_quality) {
  if (profile != 1 || audio_bit_rate || audio_sample_rate || audio_channels ||
      audio_codec || audio_compression || audio_quality || video_codec || video_max_width ||
      video_bit_rate || video_frame_rate || video_quality) return AVERROR(EINVAL);
  WithinInput input = {.size = (int64_t)within_input_size()};
  WithinOutput output = {0};
  AVFormatContext *in = NULL, *out = NULL;
  AVIOContext *reader = NULL, *writer = NULL;
  uint8_t *ib = NULL, *ob = NULL;
  AVPacket *pkt = NULL;
  WithinAudioPipeline a = {0};
  AVDictionary *options = NULL;
  int result = AVERROR(ENOMEM), video = -1, audio = -1, trimmed = 0;
  int count[2] = {0};
  int64_t next = 0, previous_video = AV_NOPTS_VALUE, media_us = 0;
  if (input.size < 1) return AVERROR_INVALIDDATA;

  in = avformat_alloc_context();
  ib = av_malloc(WITHIN_AVIO_BUFFER_SIZE);
  if (!in || !ib) goto done;
  reader = avio_alloc_context(ib, WITHIN_AVIO_BUFFER_SIZE, 0, &input, input_read, NULL, input_seek);
  if (!reader) goto done;
  ib = NULL;
  in->pb = reader;
  in->flags |= AVFMT_FLAG_CUSTOM_IO | AVFMT_FLAG_IGNIDX;
  in->max_streams = 2;
  in->probesize = 2 * 1024 * 1024;
  in->max_analyze_duration = 2 * AV_TIME_BASE;
  in->max_index_size = 256 * 1024;
  result = avformat_open_input(&in, NULL, av_find_input_format("matroska"), NULL);
  if (result < 0) goto done;
  if (!in->nb_streams || in->nb_streams > 2 || in->nb_chapters) goto unsupported;
  result = avformat_alloc_output_context2(&out, NULL, "mp4", NULL);
  if (result < 0 || !out) goto done;
  result = av_dict_copy(&out->metadata, in->metadata, 0);
  if (result < 0) goto done;
  for (unsigned i = 0; i < in->nb_streams; ++i) {
    AVStream *src = in->streams[i];
    if (!compatible_webm_track(src->codecpar) || (src->disposition & AV_DISPOSITION_ATTACHED_PIC))
      goto unsupported;
    AVStream *dst = avformat_new_stream(out, NULL);
    if (!dst) { result = AVERROR(ENOMEM); goto done; }
    result = avcodec_parameters_copy(dst->codecpar, src->codecpar);
    if (result < 0) goto done;
    dst->codecpar->codec_tag = 0;
    dst->disposition = src->disposition;
    result = av_dict_copy(&dst->metadata, src->metadata, 0);
    if (result < 0) goto done;
    if (src->codecpar->codec_type == AVMEDIA_TYPE_VIDEO) {
      if (video >= 0) goto unsupported;
      video = i;
      dst->time_base = src->time_base;
      dst->avg_frame_rate = src->avg_frame_rate;
      dst->sample_aspect_ratio = src->sample_aspect_ratio;
      dst->codecpar->profile = AV_PROFILE_VP9_0;
      dst->codecpar->format = AV_PIX_FMT_YUV420P;
    } else {
      if (audio >= 0) goto unsupported;
      audio = i;
      dst->time_base = (AVRational){1,48000};
      result = setup_alac(&a,src,dst,out);
      if (result < 0) goto done;
    }
  }
  if (video < 0) goto unsupported;
  result = AVERROR(ENOMEM);
  ob = av_malloc(WITHIN_AVIO_OUTPUT_BUFFER_SIZE);
  if (!ob) goto done;
  writer = avio_alloc_context(ob, WITHIN_AVIO_OUTPUT_BUFFER_SIZE, 1, &output, NULL, output_write, output_seek);
  if (!writer) goto done;
  ob = NULL;
  out->pb = writer;
  out->flags |= AVFMT_FLAG_CUSTOM_IO;
  out->flags &= ~AVFMT_FLAG_AUTO_BSF;
  out->avoid_negative_ts = AVFMT_AVOID_NEG_TS_DISABLED;
  if (av_dict_set(&options,"movie_timescale","48000",0) < 0 ||
      av_dict_set(&options,"use_editlist","1",0) < 0) goto done;
  result = avformat_write_header(out, &options);
  if (result < 0) goto done;
  if (av_dict_count(options) || (audio >= 0 && av_cmp_q(out->streams[audio]->time_base,(AVRational){1,48000})))
    goto unsupported;

  pkt = av_packet_alloc();
  if (!pkt) { result = AVERROR(ENOMEM); goto done; }
  while ((result = av_read_frame(in,pkt)) >= 0) {
    if (within_is_cancelled()) { result = AVERROR_EXIT; goto done; }
    const int i = pkt->stream_index;
    if (i < 0 || i >= 2 || (i != video && i != audio) || in->nb_streams != out->nb_streams ||
        pkt->size < 1 || pkt->size > MAX_WEBM_PACKET || (pkt->flags & AV_PKT_FLAG_CORRUPT) ||
        pkt->pts == AV_NOPTS_VALUE || (pkt->dts != AV_NOPTS_VALUE && pkt->dts != pkt->pts))
      goto unsupported;
    if (count[i] >= MAX_PACKETS_PER_TRACK) {
      within_message(2, "MP4 sample table limit reached (65,536 packets per track).");
      result = AVERROR(ENOBUFS);
      goto done;
    }
    AVStream *src = in->streams[i], *dst = out->streams[i];
    if (i == video) {
      // Profile 0, one displayed VP9 picture per sample. Do not change
      // superframe boundaries or silently substitute another pixel format.
      if (!vp9_sample(pkt->data,pkt->size,!!(pkt->flags & AV_PKT_FLAG_KEY)) || pkt->pts <= previous_video ||
          (!count[i] && (pkt->pts != 0 || !(pkt->flags & AV_PKT_FLAG_KEY))) ||
          (pkt->side_data_elems && av_packet_get_side_data(pkt, AV_PKT_DATA_NEW_EXTRADATA, NULL)))
        goto unsupported;
      previous_video = pkt->pts;
      media_us = av_rescale_q(pkt->pts,src->time_base,AV_TIME_BASE_Q);
      pkt->dts = pkt->pts;
      if (pkt->duration <= 0 && src->avg_frame_rate.num > 0)
        pkt->duration = av_rescale_q(1,av_inv_q(src->avg_frame_rate),src->time_base);
      if (pkt->duration <= 0) goto unsupported;
      av_packet_rescale_ts(pkt,src->time_base,dst->time_base);
    } else if (opus_clock(pkt,src,!count[i],&next,&trimmed) < 0) {
      within_message(2,"Cannot preserve the Opus sample clock, startup skip or end trim.");
      result = AVERROR_INVALIDDATA;
      goto done;
    }
    pkt->pos = -1;
    if (i == audio) {
      // The decoder removes padding via AV_PKT_DATA_SKIP_SAMPLES.
      // Its input duration still describes the complete coded block.
      pkt->time_base = a.decoder->pkt_timebase;
      result = drain_audio_decoder(&a,pkt);
    } else result = av_write_frame(out,pkt);
    av_packet_unref(pkt);
    if (result < 0) goto done;
    count[i]++;
    if (!(count[i] % 32))
      within_progress(input.position,output.size,media_us,in->duration,emscripten_get_heap_size());
  }
  if (result != AVERROR_EOF) goto done;
  if (!count[video] || (audio >= 0 && (!count[audio] || next <= 0))) goto unsupported;
  if (within_is_cancelled()) { result = AVERROR_EXIT; goto done; }
  if (audio >= 0) {
    if ((result=drain_audio_decoder(&a,NULL)) < 0 ||
        (result=flush_audio_resampler(&a)) < 0 ||
        (result=drain_audio_fifo(&a,1)) < 0 ||
        (result=write_audio_packets(&a,NULL)) < 0) goto done;
    if (a.decoded_samples != next || a.next_pts != next) {
      within_message(2,"Decoded Opus length does not match the trimmed sample clock.");
      result = AVERROR_INVALIDDATA;
      goto done;
    }
  }
  result = av_write_trailer(out);
  avio_flush(writer);
  if (result < 0) goto done;
  if (writer->error < 0 || !output.size) { result = AVERROR(EIO); goto done; }
  result = within_output_truncate(output.size);
  if (result >= 0) result = within_output_flush();
  if (result >= 0)
    within_progress(input.size,output.size,media_us,in->duration,emscripten_get_heap_size());
  goto done;

unsupported:
  within_message(2,"This MP4 copy needs timed VP9 Profile 0 and optional mono or stereo Opus.");
  result = AVERROR_INVALIDDATA;
done:
  av_packet_free(&a.encoded_packet);
  av_frame_free(&a.decoded_frame);
  av_frame_free(&a.converted_frame);
  if (a.fifo) av_audio_fifo_free(a.fifo);
  swr_free(&a.resampler);
  avcodec_free_context(&a.decoder);
  avcodec_free_context(&a.encoder);
  av_dict_free(&options);
  av_packet_free(&pkt);
  if (out) { out->pb = NULL; avformat_free_context(out); }
  if (in) { in->pb = NULL; avformat_close_input(&in); }
  if (reader) av_freep(&reader->buffer);
  if (writer) av_freep(&writer->buffer);
  avio_context_free(&reader);
  avio_context_free(&writer);
  av_free(ib);
  av_free(ob);
  if (result < 0 && result != AVERROR_EXIT) report_av_error("WebM MP4 copy failed",result);
  return result;
}
