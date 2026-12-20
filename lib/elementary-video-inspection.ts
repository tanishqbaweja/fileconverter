import type { MediaSourceInspection, SourceStreamInspection } from "./media-source-inspection";

export const MAX_ELEMENTARY_HEADER_BYTES = 64 * 1024;
const MAX_PARAMETER_BYTES = 4096;
type VideoHeader = { width: number; height: number; frameRate: number | null };
type Format = "h264" | "hevc" | "m2v" | "m4v";

// One prefix, no packet history. Stop at the next start code rather than
// borrowing missing bits from a following picture or parameter set.
function* units(bytes: Uint8Array) {
  let start = -1, count = 0;
  for (let i = 2; i < bytes.length; i++) {
    if (bytes[i] !== 1 || bytes[i - 1] || bytes[i - 2]) continue;
    if (start >= 0) {
      yield bytes.subarray(start, i - 2);
      if (++count === 128) return;
    }
    start = i + 1;
  }
  if (start >= 0) yield bytes.subarray(start);
}

function check(valid: boolean) {
  if (!valid) throw new Error("Invalid or incomplete video header.");
}

function bits(data: Uint8Array, escaped = false) {
  let bytes = data;
  if (escaped) {
    check(data.length <= MAX_PARAMETER_BYTES);
    const buffer = new Uint8Array(data.length);
    let size = 0;
    for (let i = 0; i < data.length; i++) {
      if (i >= 2 && data[i] === 3 && data[i - 1] === 0 && data[i - 2] === 0) {
        check(data[i + 1] <= 3);
        continue;
      }
      buffer[size++] = data[i];
    }
    bytes = buffer.subarray(0, size);
  }
  let position = 0;
  function read(count: number): number {
    check(count >= 0 && count <= 32 && position + count <= bytes.length * 8);
    let value = 0;
    for (let n = 0; n < count; n++, position++)
      value = value * 2 + ((bytes[position >>> 3] >>> (7 - (position & 7))) & 1);
    return value;
  }
  function ue(maximum = 65535) {
    let zeros = 0;
    while (!read(1)) check(++zeros <= (maximum > 65535 ? 31 : 16));
    const value = 2 ** zeros - 1 + read(zeros);
    check(value <= maximum);
    return value;
  }
  return { read, ue, marker: () => check(read(1) === 1), bytes, position: () => position };
}

function size(width: number, height: number, frameRate: number | null = null): VideoHeader {
  check(width > 0 && height > 0 && width <= 65535 && height <= 65535);
  return { width, height, frameRate };
}

function hevcSps(payload: Uint8Array): VideoHeader {
  const { read, ue } = bits(payload, true);
  read(4); // VPS id
  const sublayers = read(3);
  check(sublayers <= 6);
  read(1);
  // profile_tier_level: 88 profile/constraint bits and an 8-bit level.
  read(32); read(32); read(32);
  const flags = [];
  for (let i = 0; i < sublayers; i++) flags.push(read(2));
  if (sublayers) check(read(2 * (8 - sublayers)) === 0);
  for (const flag of flags) {
    if (flag & 2) { read(32); read(32); read(24); }
    if (flag & 1) read(8);
  }
  ue(15);
  let chroma = ue(3);
  if (chroma === 3 && read(1)) chroma = 0;
  let width = ue(), height = ue();
  if (read(1)) {
    width -= (ue() + ue()) * (chroma === 1 || chroma === 2 ? 2 : 1);
    height -= (ue() + ue()) * (chroma === 1 ? 2 : 1);
  }
  ue(8); ue(8); ue(12); // bit depths and picture order count
  return size(width, height);
}

// Also used on the browser encoder's own SPS. Retain the bit position of
// the timing flag so that an output adapter need not duplicate this parser.
export function inspectAvcSps(payload: Uint8Array) {
  const reader = bits(payload, true);
  const { read, ue } = reader;
  const profile = read(8);
  check((read(8) & 3) === 0);
  read(8);
  ue(31);
  let chroma = 1;
  if ([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135, 144].includes(profile)) {
    chroma = ue(3);
    const separate = chroma === 3 && read(1);
    ue(6); ue(6); read(1);
    if (read(1)) {
      for (let i = 0; i < (chroma === 3 ? 12 : 8); i++) {
        if (!read(1)) continue;
        let scale = 8;
        for (let j = 0; j < (i < 6 ? 16 : 64) && scale; j++) {
          const code = ue(256);
          const delta = code & 1 ? (code + 1) / 2 : -code / 2;
          scale = (scale + delta + 256) % 256;
        }
      }
    }
    if (separate) chroma = 0;
  } else check([66, 77, 88].includes(profile));
  ue(12);
  const order = ue(2);
  if (order === 0) ue(12);
  if (order === 1) {
    read(1); ue(); ue();
    const cycles = ue(255);
    for (let i = 0; i < cycles; i++) ue();
  }
  ue(16); read(1);
  let width = (ue(4095) + 1) * 16;
  const rows = ue(4095) + 1;
  const frameOnly = read(1);
  let height = rows * 16 * (2 - frameOnly);
  if (!frameOnly) read(1);
  read(1);
  if (read(1)) {
    width -= (ue() + ue()) * (chroma === 1 || chroma === 2 ? 2 : 1);
    height -= (ue() + ue()) * (chroma === 1 ? 2 : 1) * (2 - frameOnly);
  }
  let rate: number | null = null;
  let cadence: { scale: number; ticks: number; fixed: boolean } | null = null;
  let timingBit: number | null = null;
  if (read(1)) { // VUI: report only an explicitly fixed progressive cadence.
    if (read(1) && read(8) === 255) read(32);
    if (read(1)) read(1);
    if (read(1)) { read(4); if (read(1)) read(24); }
    if (read(1)) { ue(5); ue(5); }
    timingBit = reader.position();
    if (read(1)) {
      const units = read(32), scale = read(32), fixed = read(1);
      if (frameOnly && units && scale) {
        cadence = { scale, ticks: 2 * units, fixed: Boolean(fixed) };
        if (fixed) rate = scale / (2 * units);
      }
    }
  }
  return { header: size(width, height, rate), profile, frameOnly, timingBit, reader, cadence, order };
}

// A progressive VUI time base gives a nominal cadence, not proof of
// constant presentation intervals. Do not report a nominal rate as fixed.
export function avcCopyClock(sps: Uint8Array) {
  return avcClock(sps, true);
}

function avcClock(sps: Uint8Array, copying: boolean) {
  const { cadence, order, reader } = inspectAvcSps(sps);
  if (!cadence || cadence.scale < cadence.ticks || cadence.scale > 240 * cadence.ticks ||
      cadence.scale > 0x7fffffff) return null;
  const { read, ue } = reader;
  const hrd = () => {
    if (!read(1)) return false;
    const count = ue(31) + 1;
    read(8);
    for (let i = 0; i < count; i++) { ue(0xfffffffe); ue(0xfffffffe); read(1); }
    read(20);
    return true;
  };
  const nal = hrd(), vcl = hrd();
  if (nal || vcl) read(1);
  if (read(1)) return null; // pic_struct could change the cadence per picture
  if (read(1)) {
    read(1); ue(16); ue(16); ue(16); ue(16);
    const reorder = ue(16);
    if (copying && reorder !== 0) return null;
    ue(16);
  } else if (copying && order !== 2) return null;
  reader.marker();
  return cadence;
}

// Unlike packet copy, the decoder returns pictures in presentation order.
// Pass a reduced rational through the native ABI, never a rounded UI rate.
export async function avcEncoderClock(file: Blob): Promise<[number, number]> {
  const bytes = new Uint8Array(await file.slice(0, MAX_ELEMENTARY_HEADER_BYTES).arrayBuffer());
  const first = bytes.findIndex(byte => byte !== 0);
  if (first >= 2 && bytes[first] === 1) {
    for (const unit of units(bytes)) {
      if ((unit[0] & 0x9f) !== 7 || !(unit[0] & 0x60)) continue;
      const clock = avcClock(unit.subarray(1), false);
      if (!clock) break;
      let a = clock.scale, b = clock.ticks;
      while (b) [a, b] = [b, a % b];
      return [clock.scale / a, clock.ticks / a];
    }
  }
  throw new Error("Raw H.264 needs a progressive sequence clock for WebM. Choose a timestamped container instead.");
}

export function annexBHeader(bytes: Uint8Array, format: "h264" | "hevc"): VideoHeader | null {
  try {
    for (const unit of units(bytes.subarray(0, MAX_ELEMENTARY_HEADER_BYTES))) {
      if (format === "h264" && (unit[0] & 0x9f) === 7 && (unit[0] & 0x60))
        return inspectAvcSps(unit.subarray(1)).header;
      // Base-layer HEVC sequence parameter set, temporal_id_plus1 = 1.
      if (format === "hevc" && unit[0] === 0x42 && unit[1] === 1)
        return hevcSps(unit.subarray(2));
    }
  } catch { return null; }
  return null;
}

function mpeg2Header(bytes: Uint8Array): VideoHeader | null {
  const rates = [0, 24000 / 1001, 24, 25, 30000 / 1001, 30, 50, 60000 / 1001, 60];
  let header: { width: number; height: number; rate: number } | null = null;
  for (const unit of units(bytes)) {
    const { read, marker } = bits(unit.subarray(1));
    if (unit[0] === 0xb3) {
      const width = read(12), height = read(12), aspect = read(4), rate = rates[read(4)];
      check(aspect >= 1 && aspect <= 4 && !!rate);
      read(18); marker(); read(11);
      header = { width, height, rate };
    } else if (header) {
      // Require the MPEG-2 sequence extension; the base header alone
      // cannot distinguish MPEG-1 or describe high dimension bits.
      if (unit[0] !== 0xb5 || read(4) !== 1) return null;
      read(9); check(read(2) !== 0);
      const width = header.width + read(2) * 4096;
      const height = header.height + read(2) * 4096;
      read(12); marker(); read(9);
      const numerator = read(2) + 1, denominator = read(5) + 1;
      return size(width, height, header.rate * numerator / denominator);
    }
  }
  return null;
}

function mpeg4Header(bytes: Uint8Array): VideoHeader | null {
  for (const unit of units(bytes)) {
    if (!unit.length || (unit[0] & 0xf0) !== 0x20) continue;
    const { read, marker } = bits(unit.subarray(1));
    read(1);
    check(read(8) !== 0);
    if (read(1)) read(7);
    if (read(4) === 15) read(16);
    if (read(1)) {
      check(read(2) === 1);
      read(1);
      if (read(1)) {
        for (const length of [15, 15, 15, 14, 15]) { read(length); marker(); }
      }
    }
    check(read(2) === 0); // Rectangular visual object layer only.
    marker();
    const resolution = read(16);
    check(resolution > 0);
    marker();
    const fixed = read(1);
    const increment = fixed ? read(Math.max(1, Math.ceil(Math.log2(resolution)))) : 0;
    if (fixed) check(increment > 0 && increment <= resolution);
    marker(); const width = read(13);
    marker(); const height = read(13);
    marker();
    return size(width, height, fixed ? resolution / increment : null);
  }
  return null;
}

const labels = {
  h264: ["H.264", "Annex B", "H.264 sequence parameter set"],
  hevc: ["HEVC", "Annex B", "HEVC sequence parameter set"],
  m2v: ["MPEG-2 Video", "MPEG-2 elementary", "MPEG-2 sequence header and extension"],
  m4v: ["MPEG-4 Part 2", "MPEG-4 elementary", "MPEG-4 visual object layer"],
} as const;

export async function inspectElementaryVideo(file: Blob, format: Format): Promise<MediaSourceInspection> {
  const [codec, container, signal] = labels[format];
  const length = Math.min(file.size, MAX_ELEMENTARY_HEADER_BYTES);
  const bytes = new Uint8Array(await file.slice(0, length).arrayBuffer());
  let header: VideoHeader | null = null;
  try {
    // A raw start-code stream has no file or container header before the
    // first prefix. Do not identify an MP4 by a start code inside its data.
    const first = bytes.findIndex(byte => byte !== 0);
    if (first >= 2 && bytes[first] === 1)
      header = format === "m2v" ? mpeg2Header(bytes) : format === "m4v" ? mpeg4Header(bytes) : annexBHeader(bytes, format);
  } catch { /* A malformed marker or truncated field is not a verified header. */ }
  if (!header) throw new Error(`Could not confirm a complete ${signal} in the first 64 KiB. Check that the file is raw ${codec} video, not a container.`);
  const stream: SourceStreamInspection = {
    mediaType: "video", codec, ...header, sampleRateHz: null, channels: null,
    channelLayout: null, bitsPerSample: null, durationSeconds: null, bitrateBps: null,
  };
  if (format === "h264") {
    stream.avcCopyFrameRate = null;
    stream.avcEncoderFrameRate = null;
    for (const unit of units(bytes)) {
      if ((unit[0] & 0x9f) !== 7) continue;
      try {
        const encoding = avcClock(unit.subarray(1), false);
        if (encoding) stream.avcEncoderFrameRate = encoding.scale / encoding.ticks;
        const clock = avcCopyClock(unit.subarray(1));
        if (clock) stream.avcCopyFrameRate = clock.scale / clock.ticks;
      } catch { /* Incomplete VUI: keep the clock unavailable. */ }
      break;
    }
  }
  const notes = [
    "Raw video has no container timestamps, audio tracks, chapters or subtitles. The first header does not establish the total duration or average bitrate.",
  ];
  if (format === "hevc") notes.push("The HEVC WebM encoder reconstructs timing at 25 fps. This is not a measured source frame rate.");
  else if (header.frameRate === null) notes.push("No fixed frame rate was confirmed in the header. The engine reconstructs timestamps during conversion.");
  else notes.push("The frame rate is declared by the video header, not measured across the file. The engine reconstructs timestamps.");
  return {
    ...stream, mediaType: "video", container, streams: [stream], metadataSignals: [signal], notes,
    inspectedBytes: bytes.length, maximumInspectionBytes: MAX_ELEMENTARY_HEADER_BYTES,
  };
}
