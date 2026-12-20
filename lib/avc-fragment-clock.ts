import type { RemuxBridge } from "../workers/media-remux";
import { avcCopyClock } from "./elementary-video-inspection.ts";
import { child, children, ISO_METADATA_BYTES, withFragmentEdits, type Box } from "./fragmented-iso-output.ts";

function check(value: unknown): asserts value {
  if (!value) throw new Error("Cannot safely reconstruct H.264 timing. Use a progressive stream with one clock and no picture reordering.");
}

function movieClock(v: DataView, movie: Box) {
  const track = child(v, movie, "trak");
  check(!Array.from(children(v, track)).some(b => b.name === "edts"));
  const mdia = child(v, track, "mdia"), mdhd = child(v, mdia, "mdhd");
  const handler = child(v, mdia, "hdlr");
  check(handler.start + 20 <= handler.end && v.getUint32(handler.start + 16) === 0x76696465);
  const table = child(v, child(v, mdia, "minf"), "stbl");
  const stsd = child(v, table, "stsd");
  check(stsd.start + 16 <= stsd.end && v.getUint32(stsd.start + 12) === 1);
  const sample = child(v, { ...stsd, start: stsd.start + 8 }, "avc1");
  // The fixed VisualSampleEntry fields precede the AVC configuration.
  const config = child(v, { ...sample, start: sample.start + 78 }, "avcC");
  const at = config.start + 8;
  check(at + 9 <= config.end && v.getUint8(at) === 1 && (v.getUint8(at + 5) & 31) === 1);
  const length = v.getUint16(at + 6);
  check(length > 1 && length <= 4096 && at + 8 + length <= config.end && (v.getUint8(at + 8) & 0x9f) === 7);
  const clock = avcCopyClock(new Uint8Array(v.buffer, v.byteOffset + at + 9, length - 1));
  check(clock);

  // Preserve the muxer's time base if the cadence is exact. Otherwise
  // use the VUI scale (e.g. 60000/2002); never round each duration.
  check(mdhd.end >= mdhd.start + 32 && v.getUint32(mdhd.start + 8) === 0);
  const scale = v.getUint32(mdhd.start + 20);
  check(scale && v.getUint32(mdhd.start + 24) === 0);
  const product = scale * clock.ticks;
  if (Number.isSafeInteger(product) && product % clock.scale === 0) return product / clock.scale;
  v.setUint32(mdhd.start + 20, clock.scale);
  return clock.ticks;
}

// The raw demuxer's avg_frame_rate may be the default 25, even when
// its parser reports 24 fps durations. Do not use those synthesized DTS.
// This filter is for a single video stream, one trun per moof, with no
// composition offsets. Keep every mdat and all byte positions unchanged.
export function withAvcFragmentClock(bridge: RemuxBridge): RemuxBridge {
  // One 19-byte tfra entry per fragment must fit the same metadata bound.
  const max = Math.floor((ISO_METADATA_BYTES - 48) / 19);
  const offsets = new Float64Array(max), firstFrames = new Uint32Array(max);
  let ticks = 0, frames = 0, fragments = 0, mediaBytes = 0;
  return withFragmentEdits(bridge, {
    movie(_, v, moov) {
      ticks = movieClock(v, moov);
      check(Number.isSafeInteger(ticks) && ticks > 0 && ticks <= 0xffffffff);
      return 0;
    },
    fragment(v, moof, offset) {
      check(fragments < max && ticks > 0);
      const traf = child(v, moof, "traf"), tfhd = child(v, traf, "tfhd");
      const tfdt = child(v, traf, "tfdt"), trun = child(v, traf, "trun");
      // default-base-is-moof + default duration, size and flags.
      check(tfhd.end - tfhd.start === 28 && v.getUint32(tfhd.start + 8) === 0x020038 &&
        v.getUint32(tfhd.start + 12) === 1);
      v.setUint32(tfhd.start + 16, ticks);
      const defaultSize = v.getUint32(tfhd.start + 20);
      check(tfdt.end - tfdt.start === 20 && v.getUint32(tfdt.start + 8) === 0x01000000);
      v.setBigUint64(tfdt.start + 12, BigInt(frames) * BigInt(ticks));
      check(trun.end - trun.start >= 20);
      const flags = v.getUint32(trun.start + 8), count = v.getUint32(trun.start + 12);
      check((flags & ~0x705) === 0 && (flags & 1) && count > 0 && count <= 65536);
      check(v.getInt32(trun.start + 16) === moof.end + 8);
      let pos = trun.start + 20 + (flags & 4 ? 4 : 0);
      const stride = 4 * (Number(!!(flags & 256)) + Number(!!(flags & 512)) + Number(!!(flags & 1024)));
      check(pos + count * stride === trun.end && frames + count <= 0xffffffff);
      mediaBytes = 0;
      for (let i = 0; i < count; i++) {
        if (flags & 256) { v.setUint32(pos, ticks); pos += 4; }
        const size = flags & 512 ? v.getUint32(pos) : defaultSize;
        check(size > 0);
        mediaBytes += size;
        if (flags & 512) pos += 4;
        if (flags & 1024) pos += 4;
      }
      offsets[fragments] = offset;
      firstFrames[fragments++] = frames;
      frames += count;
    },
    media(size) { check(size === mediaBytes); },
    index(v, mfra) {
      const tfra = child(v, mfra, "tfra"), end = child(v, mfra, "mfro");
      check(fragments && end.end === mfra.end && end.end - end.start === 16 &&
        v.getUint32(end.start + 12) === mfra.end);
      check(tfra.end - tfra.start === 24 + fragments * 19 &&
        v.getUint32(tfra.start + 8) === 0x01000000 && v.getUint32(tfra.start + 12) === 1 &&
        !v.getUint32(tfra.start + 16) && v.getUint32(tfra.start + 20) === fragments);
      for (let i = 0, pos = tfra.start + 24; i < fragments; i++, pos += 19) {
        check(v.getBigUint64(pos + 8) === BigInt(offsets[i]) && v.getUint16(pos + 16) === 257 &&
          v.getUint8(pos + 18) === 1);
        v.setBigUint64(pos, BigInt(firstFrames[i]) * BigInt(ticks));
      }
    },
  });
}
