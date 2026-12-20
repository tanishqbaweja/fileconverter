import type { RemuxBridge } from "../workers/media-remux";
import type { MediaSourceInspection } from "./media-source-inspection";

// This is an output filter for the pinned FFmpeg fragmented M4A muxer,
// not an arbitrary MP4 parser. Never retain a media payload or a fragment
// history. Relative moof offsets stay valid; absolute tfra offsets move.
export const M4A_METADATA_BYTES = 128 * 1024;
const EDIT_BYTES = 36;
const MAX_TRACKS = 32;
type Box = { start: number; end: number; name: string };
type Track = { sampleRate: number; delayNs: number };

function requireLayout(condition: unknown): asserts condition {
  if (!condition) throw new Error("Cannot safely preserve AAC timing in this M4A layout.");
}

export function m4aTracks(source: MediaSourceInspection | null): Track[] {
  const audio = source?.streams?.filter(s => s.mediaType === "audio") ?? [];
  if (!audio.some(s => s.codecDelayNs)) return [];
  requireLayout(audio.length <= MAX_TRACKS);
  return audio.map(s => {
    const sampleRate = s.sampleRateHz, delayNs = s.codecDelayNs ?? 0;
    requireLayout(s.codec === "AAC" && sampleRate && Number.isSafeInteger(sampleRate) && sampleRate > 0 &&
      Number.isSafeInteger(delayNs) && delayNs >= 0 && delayNs <= 1_000_000_000);
    return { sampleRate, delayNs };
  });
}

const type = (v: DataView, start: number) => String.fromCharCode(
  v.getUint8(start + 4), v.getUint8(start + 5), v.getUint8(start + 6), v.getUint8(start + 7),
);

function* children(v: DataView, parent: Box): Generator<Box> {
  let count = 0;
  for (let start = parent.start + 8; start < parent.end;) {
    requireLayout(++count <= 256 && start + 8 <= parent.end);
    const end = start + v.getUint32(start);
    requireLayout(end >= start + 8 && end <= parent.end);
    yield { start, end, name: type(v, start) };
    start = end;
  }
}

function child(v: DataView, parent: Box, name: string) {
  let found: Box | undefined;
  for (const b of children(v, parent)) {
    if (b.name !== name) continue;
    requireLayout(!found);
    found = b;
  }
  requireLayout(found);
  return found;
}

function putEdit(v: DataView, pos: number, samples: number) {
  // One unit-rate edit, extending to the end of the fragments. The media
  // time is in mdhd ticks, never rounded to the movie's millisecond clock.
  v.setUint32(pos, EDIT_BYTES);
  v.setUint32(pos + 4, 0x65647473); // edts
  v.setUint32(pos + 8, 28);
  v.setUint32(pos + 12, 0x656c7374); // elst
  v.setUint32(pos + 16, 0);
  v.setUint32(pos + 20, 1);
  v.setUint32(pos + 24, 0);
  v.setInt32(pos + 28, samples);
  v.setUint32(pos + 32, 0x00010000);
}

function editMovie(bytes: Uint8Array, v: DataView, moov: Box, tracks: readonly Track[]): number {
  const edits: { track: Box; at: number; ticks: number }[] = [];
  let count = 0;
  child(v, moov, "mvex");
  for (const track of children(v, moov)) {
    if (track.name !== "trak") continue;
    const input = tracks[count++];
    requireLayout(input && !Array.from(children(v, track)).some(b => b.name === "edts"));
    const tkhd = child(v, track, "tkhd"), media = child(v, track, "mdia");
    const handler = child(v, media, "hdlr"), mdhd = child(v, media, "mdhd");
    requireLayout(handler.start + 20 <= handler.end && v.getUint32(handler.start + 16) === 0x736f756e); // soun
    requireLayout(mdhd.start + 24 <= mdhd.end && v.getUint8(mdhd.start + 8) <= 1);
    const rateAt = mdhd.start + (v.getUint8(mdhd.start + 8) ? 28 : 20);
    requireLayout(rateAt + 4 <= mdhd.end && input.sampleRate === v.getUint32(rateAt));
    const ticks = Math.round(input.delayNs * input.sampleRate / 1e9);
    if (ticks) edits.push({ track, at: tkhd.end, ticks });
  }
  const growth = edits.length * EDIT_BYTES;
  requireLayout(count === tracks.length && moov.end + growth <= bytes.length);
  let end = moov.end;
  for (const { track, at, ticks } of edits.reverse()) {
    bytes.copyWithin(at + EDIT_BYTES, at, end);
    putEdit(v, at, ticks);
    v.setUint32(track.start, track.end - track.start + EDIT_BYTES);
    end += EDIT_BYTES;
  }
  v.setUint32(0, end);
  return growth;
}

function rebaseIndex(v: DataView, mfra: Box, start: number, growth: number) {
  // FFmpeg emits version 1 tfra with one byte each for traf, trun, sample.
  // Check the exact stride before touching its absolute 64-bit offsets.
  let indices = 0;
  for (const box of children(v, mfra)) {
    if (box.name === "mfro") {
      requireLayout(box.end === mfra.end && box.end - box.start === 16 && v.getUint32(box.start + 12) === mfra.end);
      continue;
    }
    requireLayout(box.name === "tfra" && ++indices <= MAX_TRACKS && box.end - box.start >= 24);
    requireLayout(v.getUint32(box.start + 8) === 0x01000000 && v.getUint32(box.start + 16) === 0);
    const entries = v.getUint32(box.start + 20);
    requireLayout(box.end - box.start === 24 + entries * 19);
    for (let at = box.start + 32; at < box.end; at += 19) {
      const offset = v.getBigUint64(at);
      requireLayout(offset > BigInt(0) && offset < BigInt(start));
      v.setBigUint64(at, offset + BigInt(growth));
    }
  }
  requireLayout(indices && child(v, mfra, "mfro"));
}

function stream(tracks: readonly Track[]) {
  const scratch = new Uint8Array(M4A_METADATA_BYTES);
  const view = new DataView(scratch.buffer);
  let consumed = 0, filled = 0, mediaLeft = 0, growth = 0;
  let expected = "ftyp";
  function* feed(offset: number, bytes: Uint8Array<ArrayBuffer>) {
    requireLayout(offset === consumed && expected !== "finished");
    let pos = 0;
    while (pos < bytes.length) {
      if (mediaLeft) {
        const n = Math.min(bytes.length - pos, mediaLeft);
        mediaLeft -= n;
        consumed += n;
        pos += n;
        yield bytes.subarray(pos - n, pos);
        continue;
      }
      if (filled < 8) {
        const n = Math.min(8 - filled, bytes.length - pos);
        scratch.set(bytes.subarray(pos, pos + n), filled);
        filled += n; pos += n; consumed += n;
        if (filled < 8) break;
      }
      const name = type(view, 0), end = view.getUint32(0);
      requireLayout(end >= 8 && (name === expected || (expected === "moof" && name === "mfra")));
      if (name === "mdat") {
        mediaLeft = end - 8;
        expected = "moof";
        filled = 0;
        yield scratch.subarray(0, 8);
        continue;
      }
      requireLayout(end <= scratch.length);
      const n = Math.min(end - filled, bytes.length - pos);
      scratch.set(bytes.subarray(pos, pos + n), filled);
      filled += n; pos += n; consumed += n;
      if (filled < end) break;
      const box = { name, start: 0, end };
      if (name === "ftyp") expected = "moov";
      else if (name === "moov") {
        growth = editMovie(scratch, view, box, tracks);
        expected = "moof";
      } else if (name === "moof") {
        for (const part of children(view, box)) {
          if (part.name !== "traf") continue;
          const tfhd = child(view, part, "tfhd");
          requireLayout(tfhd.start + 16 <= tfhd.end && (view.getUint32(tfhd.start + 8) & 0x020001) === 0x020000);
        }
        expected = "mdat";
      } else {
        rebaseIndex(view, box, consumed - end, growth);
        expected = "finished";
      }
      filled = 0;
      yield scratch.subarray(0, name === "moov" ? end + growth : end);
    }
  }
  return { feed, finish(size: number) {
    requireLayout(consumed === size && !filled && !mediaLeft && expected === "finished");
    return size + growth;
  } };
}

export function withM4aEdits(bridge: RemuxBridge, tracks: readonly Track[]): RemuxBridge {
  if (!tracks.some(track => track.delayNs)) return bridge;
  const filter = stream(tracks);
  let written = 0;
  const sync = bridge.writeSync;
  // A destination that can request rotation may retry an entire native
  // call. Use its asynchronous path so rotation never replays half a box.
  return {
    ...bridge,
    writeSync: sync && !bridge.rotate ? (offset, source) => {
      for (const part of filter.feed(offset, source)) {
        requireLayout(sync(written, part) === part.length);
        written += part.length;
      }
      return source.length;
    } : undefined,
    async write(offset, source) {
      for (const part of filter.feed(offset, source)) {
        requireLayout(await bridge.write(written, part) === part.length);
        written += part.length;
      }
      return source.length;
    },
    truncateSync: bridge.truncateSync ? size => {
      requireLayout(filter.finish(size) === written);
      bridge.truncateSync!(written);
    } : undefined,
    async truncate(size) {
      requireLayout(filter.finish(size) === written);
      await bridge.truncate(written);
    },
    progress(data) { bridge.progress({ ...data, outputSize: written }); },
  };
}
