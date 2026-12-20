import type { RemuxBridge } from "../workers/media-remux";
import type { MediaSourceInspection } from "./media-source-inspection";

import { child, children, ISO_METADATA_BYTES, withFragmentEdits, type Box } from "./fragmented-iso-output.ts";

// This is an output filter for the pinned FFmpeg fragmented M4A muxer,
// not an arbitrary MP4 parser. Never retain a media payload or a fragment
// history. Relative moof offsets stay valid; absolute tfra offsets move.
export const M4A_METADATA_BYTES = ISO_METADATA_BYTES;
const EDIT_BYTES = 36;
const MAX_TRACKS = 32;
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

export function withM4aEdits(bridge: RemuxBridge, tracks: readonly Track[]): RemuxBridge {
  if (!tracks.some(track => track.delayNs)) return bridge;
  return withFragmentEdits(bridge, {
    movie: (bytes, v, box) => editMovie(bytes, v, box, tracks),
    index: rebaseIndex,
  });
}
