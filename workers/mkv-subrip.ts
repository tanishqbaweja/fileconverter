// One forward pass. The input buffer is transferred to the BYOB reader;
// no borrowed view is retained across a refill. Only the chosen track's
// current cue can be copied out of the window.
import { releaseMkvInputReader } from "./mkv-input-reader-lifecycle.ts";

export const SUBRIP_READ_BYTES = 256 * 1024;
export const SUBRIP_WRITE_BYTES = 32 * 1024;
const windowBytes = 8 * 1024 * 1024;
const maxCue = 16 * 1024, maxElements = 8_000_000, maxCues = 1_000_000;

type Runtime = {
  file: Blob;
  track: number;
  signal?: AbortSignal;
  assertActive(): void;
  read(bytes: number): void;
  write(data: Uint8Array<ArrayBuffer>): Promise<void>;
  warn(message: string): void;
};
type Element = { id: number; end: number };
const fail = (reason: string): never => { throw new Error("MKV subtitles: " + reason); };

async function scan(rt: Runtime, read: (offset: number, buffer: Uint8Array<ArrayBuffer>) => Promise<Uint8Array<ArrayBuffer>>) {
  const size = rt.file.size;
  let buffer = new Uint8Array(SUBRIP_READ_BYTES);
  let at = 0, cursor = 0, available = 0, elements = 0;
  const refill = async () => {
    rt.assertActive();
    const data = await read(at, buffer);
    rt.assertActive();
    if (!data.length || data.byteOffset !== 0 ||
        data.buffer.byteLength !== SUBRIP_READ_BYTES || data.length > size - at)
      return fail("short or invalid source read.");
    cursor = 0;
    available = data.length;
    buffer = new Uint8Array(data.buffer);
    rt.read(available);
  };
  const advance = (n: number) => { at += n; cursor += n; };
  const skip = async (end: number) => {
    if (end < at || end > size) fail("element escapes its parent.");
    while (at < end) {
      if (cursor === available) await refill();
      advance(Math.min(available - cursor, end - at));
    }
  };
  const take = async (n: number) => {
    if (n <= 0 || n > maxCue || n > size - at) return fail("invalid field size.");
    if (cursor === available) await refill();
    if (available - cursor >= n) {
      const result = buffer.subarray(cursor, cursor + n);
      advance(n);
      return result;
    }
    const result = new Uint8Array(n);
    for (let i = 0; i < n;) {
      if (cursor === available) await refill();
      const count = Math.min(n - i, available - cursor);
      result.set(buffer.subarray(cursor, cursor + count), i);
      i += count;
      advance(count);
    }
    return result;
  };
  const uint = async (n: number) => {
    if (n > 8) return fail("oversized integer.");
    let value = 0;
    for (const b of await take(n)) value = value * 256 + b;
    return Number.isSafeInteger(value) ? value : fail("integer outside exact range.");
  };
  // A Block track number is a value, not a size: all-one data bits
  // do not indicate an unknown extent there.
  const vint = async (end: number, kind: "id" | "size" | "track") => {
    if (at >= end) return fail("truncated variable integer.");
    if (cursor === available) await refill();
    const first = buffer[cursor];
    advance(1);
    const length = Math.clz32(first) - 23;
    if (!first || (kind === "id" && length > 4) || length - 1 > end - at)
      return fail("invalid element header.");
    const mask = 0x80 >> (length - 1);
    let value = kind === "id" ? first : first & (mask - 1);
    let unknown = value === mask - 1;
    for (let i = 1; i < length; i++) {
      if (cursor === available) await refill();
      const next = buffer[cursor];
      advance(1);
      value = value * 256 + next;
      unknown = unknown && next === 255;
    }
    if (unknown && kind === "size") return -1;
    return Number.isSafeInteger(value) ? value : fail("element too large.");
  };
  const element = async (limit: number, segment = false): Promise<Element> => {
    if (++elements > maxElements) return fail("element count limit exceeded.");
    if (!(elements % 4096)) rt.assertActive();
    const id = await vint(limit, "id"), length = await vint(limit, "size");
    if (length === -1 && segment && id === 0x18538067) return { id, end: limit };
    if (length < 0 || length > limit - at) return fail("unknown or out-of-bounds element size.");
    return { id, end: at + length };
  };
  const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const text = async (end: number) => utf8.decode(await take(end - at));
  const header = await element(size);
  if (header.id !== 0x1a45dfa3) fail("expected an EBML header.");
  let matroska = false;
  while (at < header.end) {
    const child = await element(header.end);
    if (child.id === 0x4282) {
      if (matroska || await text(child.end) !== "matroska") fail("expected one Matroska document.");
      matroska = true;
    } else if (child.id === 0x4285 && await uint(child.end - at) > 4) fail("unsupported document read version.");
    await skip(child.end);
  }
  const segment = await element(size, true);
  if (!matroska || segment.id !== 0x18538067 || size - segment.end > 4096)
    fail("expected a single complete Matroska Segment.");
  let scale = 1000000, delay = 0, defaultDuration = 0;
  let haveInfo = false, haveTracks = false, selected = false;
  const tracks = new Set<number>();
  const parseTrack = async (end: number) => {
    if (tracks.size >= 128) fail("too many tracks.");
    let number = 0, type = 0, codec = "", skipNs = 0, durationNs = 0, unsupported = false;
    const seen = new Set<number>();
    while (at < end) {
      const child = await element(end);
      const length = child.end - at;
      if ([0xd7, 0x83, 0x86, 0x23e383, 0x56aa].includes(child.id)) {
        if (seen.has(child.id)) fail("duplicate track attribute.");
        seen.add(child.id);
        if (child.id === 0xd7) number = await uint(length);
        if (child.id === 0x83) type = await uint(length);
        if (child.id === 0x86) codec = await text(child.end);
        if (child.id === 0x23e383) durationNs = await uint(length);
        if (child.id === 0x56aa) skipNs = await uint(length);
      }
      if ([0x6d80, 0x23314f, 0x537f, 0x63a2, 0xe2, 0x55ee].includes(child.id)) unsupported = true;
      await skip(child.end);
    }
    if (!number || tracks.has(number)) fail("missing or duplicate TrackNumber.");
    tracks.add(number);
    if (number !== rt.track) return;
    if (type !== 17 || codec !== "S_TEXT/UTF8") fail("the selected track is not UTF-8 SubRip.");
    if (unsupported) fail("compressed, encrypted or transformed subtitles are unsupported.");
    selected = true;
    defaultDuration = durationNs;
    delay = skipNs;
  };

  const encoder = new TextEncoder(), output = new Uint8Array(SUBRIP_WRITE_BYTES);
  let used = 0, cues = 0, lastMs = -1;
  const flush = async () => {
    if (!used) return;
    rt.assertActive();
    await rt.write(output.subarray(0, used));
    rt.assertActive();
    used = 0;
  };
  const digits = (n: number) => String(n).padStart(2, "0");
  const clock = (ms: number) => digits(Math.floor(ms / 3600000)) + ":" +
    digits(Math.floor(ms / 60000) % 60) + ":" + digits(Math.floor(ms / 1000) % 60) +
    "," + String(ms % 1000).padStart(3, "0");
  type Cue = { start: number; body: string };
  const emit = async (cue: Cue, duration: number | null) => {
    const length = duration === null ? defaultDuration : duration * scale;
    const start = cue.start * scale - delay, end = start + length;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(length) || !Number.isSafeInteger(end) ||
        start < 0 || length <= 0) fail("missing duration or invalid cue time.");
    const from = Math.round(start / 1e6), to = Math.round(end / 1e6);
    if (from < lastMs || to <= from || to >= 360000000) fail("unordered or unrepresentable SRT time.");
    if (++cues > maxCues) fail("subtitle cue limit exceeded.");
    lastMs = from;
    const data = encoder.encode(cues + "\n" + clock(from) + " --> " + clock(to) + "\n" + cue.body + "\n\n");
    if (used + data.length > output.length) await flush();
    output.set(data, used);
    used += data.length;
  };
  const block = async (end: number, timestamp: number): Promise<Cue | null> => {
    const track = await vint(end, "track");
    if (!tracks.has(track) || end - at < 3) return fail("invalid block header or track.");
    if (track !== rt.track) return null;
    const fields = await take(3);
    if (fields[2] & 0x0e) fail("laced or invisible text is unsupported.");
    const offset = new DataView(fields.buffer, fields.byteOffset, 3).getInt16(0);
    const body = await text(end);
    const lines = body.replaceAll("\r\n", "\n");
    if (lines.split("\n").some(line => !line.trim()) || /[\u0000-\u0008\u000b-\u001f]/u.test(lines) ||
        /^\s*\d+:\d+:\d+[.,]\d+\s*-->/m.test(body)) fail("unsafe or ambiguous SRT cue text.");
    return { start: timestamp + offset, body };
  };
  const group = async (end: number, timestamp: number) => {
    let cue: Cue | null = null, duration: number | null = null, found = false, unsupported = false;
    while (at < end) {
      const child = await element(end);
      if (child.id === 0xa1) {
        if (found) fail("multiple Blocks in a BlockGroup.");
        found = true;
        cue = await block(child.end, timestamp);
      } else if (child.id === 0x9b) {
        if (duration !== null) fail("duplicate BlockDuration.");
        duration = await uint(child.end - at);
      } else if ([0x75a1, 0x75a2, 0xa4, 0x8e, 0xfa].includes(child.id)) unsupported = true;
      await skip(child.end);
    }
    if (!found) fail("missing Block.");
    if (cue && unsupported) fail("unsupported subtitle additions or padding.");
    if (cue) await emit(cue, duration);
  };
  const cluster = async (end: number) => {
    let timestamp = -1;
    while (at < end) {
      const child = await element(end);
      if (child.id === 0xe7) {
        if (timestamp >= 0) fail("duplicate cluster clock.");
        timestamp = await uint(child.end - at);
      } else if (child.id === 0xa0 || child.id === 0xa3) {
        if (timestamp < 0) fail("missing cluster clock.");
        if (child.id === 0xa0) await group(child.end, timestamp);
        else {
          const cue = await block(child.end, timestamp);
          if (cue) await emit(cue, null);
        }
      }
      await skip(child.end);
    }
  };
  while (at < segment.end) {
    const outer = await element(segment.end);
    if (outer.id === 0x1549a966) {
      if (haveInfo) fail("duplicate segment information.");
      haveInfo = true;
      let scaled = false;
      while (at < outer.end) {
        const child = await element(outer.end);
        if (child.id === 0x2ad7b1) {
          if (scaled) fail("ambiguous timestamp scale.");
          scale = await uint(child.end - at);
          if (!scale) fail("zero timestamp scale.");
          scaled = true;
        }
        await skip(child.end);
      }
    } else if (outer.id === 0x1654ae6b) {
      if (haveTracks) fail("duplicate track table.");
      haveTracks = true;
      while (at < outer.end) {
        const child = await element(outer.end);
        if (child.id === 0xae) await parseTrack(child.end);
        await skip(child.end);
      }
    } else if (outer.id === 0x1f43b675) {
      if (!haveInfo || !selected) fail("clock or selected track unavailable before media.");
      await cluster(outer.end);
    } else if (outer.id === 0x18538067 || outer.id === 0x1a45dfa3) fail("linked or concatenated segments are unsupported.");
    await skip(outer.end);
  }
  // Some files have zero fill after the declared Segment. Do not treat
  // padding as media or silently ignore a second document or an unknown tag.
  if (at < size) {
    const tail = await take(size - at);
    if (tail.some(byte => byte !== 0)) fail("unexpected data after the Segment.");
    rt.warn("Zero padding after the Matroska Segment is not part of the subtitles.");
  }
  if (!cues) fail("no usable subtitle cues.");
  await flush();
  return { cues, elements };
}

export async function extractMkvSubRip(rt: Runtime) {
  if (!Number.isSafeInteger(rt.file.size) || rt.file.size < 8 ||
      !Number.isInteger(rt.track) || rt.track <= 0 || rt.track > 0xffffffff) return fail("invalid file or TrackNumber.");
  rt.assertActive();
  rt.warn("Only the selected SubRip track is saved. Video, audio, other tracks, attachments, chapters, language and default/forced flags are excluded.");
  rt.warn("Cue numbers are regenerated and timestamps rounded to milliseconds. Text and its line breaks are preserved.");
  let reader: ReadableStreamBYOBReader | undefined;
  let boundary = 0, windows = 0, pendingSince: number | undefined;
  let interrupted: Error | undefined;
  const retire = async () => {
    const owned = reader;
    reader = undefined;
    if (owned) await releaseMkvInputReader(owned, "Subtitle input window closed");
  };
  // Normal cancellation messages must wake a pending read, not just set
  // a flag that the parser would only observe after the read succeeds.
  const interrupt = (reason: Error) => {
    interrupted ??= reason;
    const owned = reader;
    if (!owned) return;
    reader = undefined;
    void owned.cancel(reason).catch(() => {});
    owned.releaseLock();
  };
  const cancel = () => interrupt(new DOMException("Conversion cancelled", "AbortError"));
  rt.signal?.throwIfAborted();
  rt.signal?.addEventListener("abort", cancel, { once: true });
  const timer = setInterval(() => {
    if (pendingSince !== undefined && performance.now() - pendingSince > 15000)
      interrupt(new Error("MKV subtitles: the source stopped responding. Check the drive and try again."));
  }, 1000);
  try {
    const result = await scan(rt, async (offset, buffer) => {
      if (interrupted) throw interrupted;
      if (!reader || offset === boundary) {
        await retire();
        rt.assertActive();
        if (interrupted) throw interrupted;
        boundary = Math.min(offset + windowBytes, rt.file.size);
        reader = rt.file.slice(offset, boundary).stream().getReader({ mode: "byob" });
        windows++;
      }
      pendingSince = performance.now();
      try {
        const limit = Math.min(boundary - offset, buffer.length);
        const { done, value } = await reader.read(buffer.subarray(0, limit));
        if (interrupted) throw interrupted;
        if (done || !value?.length || value.length > limit) return fail("incomplete input window.");
        return value;
      } finally { pendingSince = undefined; }
    });
    return { ...result, windows };
  } catch (error) {
    throw interrupted ?? error;
  } finally {
    clearInterval(timer);
    rt.signal?.removeEventListener("abort", cancel);
    await retire();
  }
}
