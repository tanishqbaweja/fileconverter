import type { RemuxBridge } from "../workers/media-remux";

// Only the pinned FFmpeg fragmented muxer. Parse one box at a time,
// forwarding mdat slices directly under the destination's backpressure.
export const ISO_METADATA_BYTES = 128 * 1024;
export type Box = { start: number; end: number; name: string };
interface FragmentEdits {
  movie(bytes: Uint8Array, v: DataView, moov: Box): number;
  fragment?(v: DataView, moof: Box, offset: number): void;
  media?(size: number): void;
  index(v: DataView, mfra: Box, offset: number, growth: number): void;
}

function requireLayout(condition: unknown): asserts condition {
  if (!condition) throw new Error("Cannot safely preserve AAC timing or video timestamps in this fragmented layout.");
}

const type = (v: DataView, start: number) => String.fromCharCode(
  v.getUint8(start + 4), v.getUint8(start + 5), v.getUint8(start + 6), v.getUint8(start + 7),
);

export function* children(v: DataView, parent: Box): Generator<Box> {
  let count = 0;
  for (let start = parent.start + 8; start < parent.end;) {
    requireLayout(++count <= 256 && start + 8 <= parent.end);
    const end = start + v.getUint32(start);
    requireLayout(end >= start + 8 && end <= parent.end);
    yield { start, end, name: type(v, start) };
    start = end;
  }
}

export function child(v: DataView, parent: Box, name: string) {
  let found: Box | undefined;
  for (const b of children(v, parent)) {
    if (b.name !== name) continue;
    requireLayout(!found);
    found = b;
  }
  requireLayout(found);
  return found;
}

function stream(edits: FragmentEdits) {
  const scratch = new Uint8Array(ISO_METADATA_BYTES);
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
        edits.media?.(mediaLeft);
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
        growth = edits.movie(scratch, view, box);
        expected = "moof";
      } else if (name === "moof") {
        for (const part of children(view, box)) {
          if (part.name !== "traf") continue;
          const tfhd = child(view, part, "tfhd");
          requireLayout(tfhd.start + 16 <= tfhd.end && (view.getUint32(tfhd.start + 8) & 0x020001) === 0x020000);
        }
        edits.fragment?.(view, box, consumed - end);
        expected = "mdat";
      } else {
        edits.index(view, box, consumed - end, growth);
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

export function withFragmentEdits(bridge: RemuxBridge, edits: FragmentEdits): RemuxBridge {
  const filter = stream(edits);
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
