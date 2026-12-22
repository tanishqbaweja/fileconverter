import { ebmlVint } from "./media-source-inspection.ts";

// This is a conversion-time gate for the private chapter writer, separate
// from the 64 KiB UI scout. Never trust the scout to validate a timeline.
// Matroska element IDs: https://www.matroska.org/technical/elements.html
const CHAPTERS = 0x1043a770, SEEK = 0x114d9b74, TAGS = 0x1254c367;
const CLUSTER = 0x1f43b675, VOID = 0xec, CRC = 0xbf;
const LEVEL_ONE = new Set([CHAPTERS, SEEK, TAGS, CLUSTER, VOID, CRC,
  0x1549a966, 0x1654ae6b, 0x1c53bb6b, 0x1941a469]);
const KiB = 1024;
export const CHAPTER_READ_LIMIT = 256 * KiB;

function requireSimple(valid: unknown): asserts valid {
  if (!valid) throw new Error("Cannot verify simple MKV chapters for MP4. Use a single visible, unordered edition with enabled, flat chapters, one title per chapter and consecutive whole-millisecond times.");
}

function header(bytes: Uint8Array, at: number, available: number) {
  const id = ebmlVint(bytes, at, false);
  requireSimple(id?.value != null && id.length <= 4);
  const size = ebmlVint(bytes, at + id.length, true);
  requireSimple(size?.value != null);
  const width = id.length + size.length;
  requireSimple(size.value <= available - width);
  return { id: id.value, width, length: size.value };
}

// Depth is determined only by the caller; unknown children never recurse.
function* fields(bytes: Uint8Array, repeat?: number) {
  const seen = new Set<number>();
  let count = 0;
  for (let at = 0; at < bytes.length;) {
    requireSimple(++count <= 512);
    const {id,width,length} = header(bytes,at,bytes.length-at);
    const payload = bytes.subarray(at+width,at+width+length);
    at += width + length;
    if (id === VOID) continue;
    requireSimple(id === repeat || !seen.has(id));
    seen.add(id);
    if (id === CRC) { requireSimple(length === 4); continue; }
    yield { id, payload };
  }
}

function uint(bytes: Uint8Array) {
  requireSimple(bytes.length >= 1 && bytes.length <= 8);
  let n = 0;
  for (const b of bytes) n = n * 256 + b;
  requireSimple(Number.isSafeInteger(n));
  return n;
}

function uid(bytes: Uint8Array) {
  requireSimple(bytes.length >= 1 && bytes.length <= 8);
  let value = BigInt(0);
  for (const b of bytes) value = value * BigInt(256) + BigInt(b);
  requireSimple(value > BigInt(0));
  return value;
}

function checkDisplay(bytes: Uint8Array) {
  let titled = false;
  for (const {id,payload} of fields(bytes)) {
    if (id === 0x85) {
      requireSimple(payload.length > 0 && payload.length <= 255 && !payload.includes(0));
      try { new TextDecoder("utf-8",{fatal:true}).decode(payload); }
      catch { requireSimple(false); }
      titled = true;
    } else {
      // MP4 chapter text here carries no chapter-language metadata.
      requireSimple(id === 0x437c && payload.length === 3 &&
        payload[0] === 117 && payload[1] === 110 && payload[2] === 100);
    }
  }
  requireSimple(titled);
}

export function inspectSimpleChapters(bytes: Uint8Array) {
  requireSimple(bytes.length <= 128 * KiB);
  const ids = new Set<bigint>();
  let endNs = 0;
  for (const edition of fields(bytes)) {
    requireSimple(edition.id === 0x45b9);
    for (const {id,payload} of fields(edition.payload,0xb6)) {
      if (id === 0x45bc) { uid(payload); continue; }
      if (id === 0x45db) { requireSimple(uint(payload) <= 1); continue; }
      if (id === 0x45bd || id === 0x45dd) { requireSimple(uint(payload) === 0); continue; }
      requireSimple(id === 0xb6 && ids.size < 255);
      let start: number | undefined, end: number | undefined, key: bigint | undefined;
      let display = false;
      for (const field of fields(payload)) {
        switch (field.id) {
          case 0x73c4: key = uid(field.payload); break;
          case 0x91: start = uint(field.payload); break;
          case 0x92: end = uint(field.payload); break;
          case 0x98: requireSimple(uint(field.payload) === 0); break;
          case 0x4598: requireSimple(uint(field.payload) === 1); break;
          case 0x80: checkDisplay(field.payload); display = true; break;
          default: requireSimple(false); // nested, linked, restricted or unknown
        }
      }
      requireSimple(key !== undefined && !ids.has(key) && display);
      requireSimple(start === endNs && end !== undefined && end > start &&
        end % 1000000 === 0 && end / 1000000 <= 0x7fffffff);
      ids.add(key);
      endNs = end;
    }
  }
  requireSimple(ids.size > 0);
  return {count: ids.size, endMs: endNs / 1000000};
}

function checkIndex(bytes: Uint8Array, segment: number, targets: Map<number, number>) {
  let found = false;
  for (const entry of fields(bytes,0x4dbb)) {
    requireSimple(entry.id === 0x4dbb);
    let id: number | undefined, position: number | undefined;
    for (const item of fields(entry.payload)) {
      if (item.id === 0x53ab && item.payload.length === 4) id = uint(item.payload);
      else if (item.id === 0x53ac) position = uint(item.payload);
      else requireSimple(false);
    }
    requireSimple(id !== undefined && position !== undefined && id !== SEEK &&
      targets.get(id) === segment + position);
    if (id === CHAPTERS) {
      requireSimple(!found);
      found = true;
    }
  }
  requireSimple(found === targets.has(CHAPTERS));
}

function checkTagTargets(bytes: Uint8Array) {
  for (const tag of fields(bytes,0x7373)) {
    requireSimple(tag.id === 0x7373);
    for (const item of fields(tag.payload,0x67c8)) {
      if (item.id === 0x67c8) continue; // simple tags cannot change the target
      requireSimple(item.id === 0x63c0);
      for (const target of fields(item.payload)) {
        // Reject chapter or edition targets, including alternate title tags.
        requireSimple([0x68ca,0x63ca,0x63c5,0x63c6].includes(target.id));
      }
    }
  }
}

export async function verifyAvcChapterSource(file: Blob, declared: boolean, active: () => void) {
  let inspectedBytes = 0, headers = 0;
  const read = async (offset: number, size: number) => {
    active();
    requireSimple(size > 0 && size <= 128 * KiB && size <= file.size - offset);
    inspectedBytes += size;
    requireSimple(inspectedBytes <= CHAPTER_READ_LIMIT);
    const data = new Uint8Array(await file.slice(offset, offset+size).arrayBuffer());
    active();
    requireSimple(data.length === size);
    return data;
  };
  const next = async (at: number) => {
    requireSimple(++headers <= 8192);
    const remaining = file.size - at;
    const h = header(await read(at,Math.min(12,remaining)),0,remaining);
    return { ...h, start:at+h.width, end:at+h.width+h.length };
  };
  requireSimple(Number.isSafeInteger(file.size) && file.size > 12);
  const ebml = await next(0);
  requireSimple(ebml.id === 0x1a45dfa3);
  const segment = await next(ebml.end);
  requireSimple(segment.id === 0x18538067 && segment.end === file.size);
  const targets = new Map<number, number>();
  let index: Uint8Array | undefined, chapters: ReturnType<typeof inspectSimpleChapters> | undefined;
  let cluster = false;
  for (let at = segment.start; at < segment.end;) {
    const element = await next(at);
    const {id,start,length} = element;
    requireSimple(LEVEL_ONE.has(id));
    if (id === CLUSTER) cluster = true;
    else if (id !== VOID && id !== CRC) {
      requireSimple(!targets.has(id));
      targets.set(id,at);
    }
    if (id === CHAPTERS) {
      requireSimple(!cluster && declared);
      chapters = inspectSimpleChapters(await read(start,length));
    } else if (id === SEEK) {
      requireSimple(!cluster && length <= 8 * KiB);
      index = await read(start,length);
    } else if (id === TAGS && declared) {
      requireSimple(length <= 24 * KiB);
      checkTagTargets(await read(start,length));
    }
    at = element.end;
  }
  requireSimple(cluster && declared === Boolean(chapters));
  if (index) checkIndex(index,segment.start,targets);
  return { inspectedBytes, headers, chapters };
}
