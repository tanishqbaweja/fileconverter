import { annexBHeader, inspectElementaryVideo } from "./elementary-video-inspection.ts";
import { inspectOggCommentDeclarations, MAX_OGG_COMMENT_READ_BYTES } from "./ogg-comment-inspection.ts";

export const MAX_WAV_INSPECTION_BYTES = 256 * 1024;
const MAX_ID3_FRAMES = 64;
const MAX_ID3_FRAME_HEADER_BYTES = MAX_ID3_FRAMES * 10;
export const MAX_MP3_INSPECTION_BYTES = 10 + 4_096 + 128 + MAX_ID3_FRAME_HEADER_BYTES;
export const MAX_FLAC_INSPECTION_BYTES = 256 * 1024;
export const MAX_AIFF_INSPECTION_BYTES = 256 * 1024;
export const MAX_AAC_INSPECTION_BYTES = 10 + 32 * 7 + MAX_ID3_FRAME_HEADER_BYTES;
const MAX_OGG_TAIL_BYTES = 66 * 1024;
export const MAX_OGG_INSPECTION_BYTES =
  27 + 255 + 256 + MAX_OGG_TAIL_BYTES + MAX_OGG_COMMENT_READ_BYTES;
const MAX_AMR_FRAME_WINDOW_BYTES = 8 * 1024;
export const MAX_AMR_INSPECTION_BYTES = 9 + MAX_AMR_FRAME_WINDOW_BYTES;
export const MAX_ISO_BMFF_INSPECTION_BYTES = 64 * 1024;
export const MAX_MATROSKA_INSPECTION_BYTES = 64 * 1024;
const MATROSKA_SCOUT_BYTES = 4 * 1024;
const MATROSKA_SEEK_HEADER_BYTES = 12;
const MATROSKA_METADATA_IDS = new Map([[0x1043a770, "Chapters"], [0x1941a469, "Attachments"], [0x1254c367, "Tags"]]);
export const MAX_FLV_INSPECTION_BYTES = 64 * 1024;
const MPEG_TS_WINDOW_BYTES = 64 * 1024;
const MPEG_TS_ELEMENTARY_PREFIX_BYTES = 32 * 1024;
export const MAX_MPEG_TS_INSPECTION_BYTES = MPEG_TS_WINDOW_BYTES * 2;
export const MAX_AVI_INSPECTION_BYTES = 256 * 1024;
export const MAX_OGV_INSPECTION_BYTES = 64 * 1024 + MAX_OGG_TAIL_BYTES;
export const MAX_ASF_INSPECTION_BYTES = 64 * 1024;
export const MAX_IVF_INSPECTION_BYTES = 44;

const MAX_TRACK_LANGUAGE_BYTES = 63;
const MAX_TRACK_LANGUAGES_IN_SUMMARY = 16;

export interface IsoVideoPresentation {
  /** Only exact right-angle rotations, counterclockwise as in FFprobe. */
  rotation?: 90 | 180 | 270 | "other";
  pixelAspect?: readonly [horizontal: number, vertical: number];
  color?: { primaries: number; transfer: number; matrix: number; range?: "full" | "limited" };
}

export interface MatroskaVideoPresentation {
  croppedSize?: readonly [width: number, height: number];
  displaySize?: { width: number; height: number; unit: "pixels" | "cm" | "in" | "ratio" | "unknown" };
  /** Signed counterclockwise degrees, only for a flat rotation. */
  rotation?: number | "other";
  projection?: "equirectangular" | "cubemap" | "mesh";
  color?: { primaries?: number; transfer?: number; matrix?: number; range?: "full" | "limited" | "color-dependent" };
}

export interface SourceStreamInspection {
  mediaType: "audio" | "video" | "subtitle";
  codec: string;
  /** On-disk ISO-BMFF track ID, not the stream's display position. */
  isoTrackId?: number;
  /** Matroska TrackNumber as encoded in a block, not a zero-based stream index. */
  matroskaTrackNumber?: number;
  /** Container sample framing, not proof of a raw cross-container codec. */
  isoSubtitleSampleEntry?: "tx3g" | "wvtt" | "stpp";
  /** Declared header language, when available; not an output-preservation guarantee. */
  languageTag?: string;
  /** Optional ISO container declarations, not codec-level or output metadata. */
  isoVideoPresentation?: IsoVideoPresentation;
  /** Matroska/WebM track declarations, not codec payload or output metadata. */
  matroskaVideoPresentation?: MatroskaVideoPresentation;
  /** Unlaced opening blocks which already fill the ISO writer's timing probe.
   * This is a warning, not a claim that any decode timestamp is missing. */
  avcStartup?: { blocks: number; payloadBytes: number };
  /** Matroska TrackEntry CodecDelay, not an inferred count of audio samples. */
  codecDelayNs?: number;
  durationSeconds: number | null;
  bitrateBps: number | null;
  sampleRateHz: number | null;
  channels: number | null;
  channelLayout: string | null;
  bitsPerSample: number | null;
  width: number | null;
  height: number | null;
  frameRate: number | null;
  /** Nominal progressive Annex B cadence for constant-rate MP4 reconstruction. */
  avcCopyFrameRate?: number | null;
  avcEncoderFrameRate?: number | null;
}

export interface MediaSourceInspection {
  mediaType: "audio" | "video";
  container: string;
  codec: string;
  durationSeconds: number | null;
  bitrateBps: number | null;
  sampleRateHz: number | null;
  channels: number | null;
  channelLayout: string | null;
  bitsPerSample: number | null;
  width?: number | null;
  height?: number | null;
  frameRate?: number | null;
  streams?: readonly SourceStreamInspection[];
  /** Declared attachment types and lengths only. No filenames or payloads. */
  matroskaAttachments?: readonly MatroskaAttachment[];
  /** A container declaration, not decoded chapters or a promise of preservation. */
  chapters?: { kind: "iso-list"; entries: number } | { kind: "iso-track" | "matroska" | "matroska-index" };
  metadataSignals: readonly string[];
  notes: readonly string[];
  inspectedBytes: number;
  maximumInspectionBytes: number;
}

export type AudioSourceInspection = MediaSourceInspection;

function ascii(view: DataView, offset: number, length: number): string {
  if (offset < 0 || offset + length > view.byteLength) return "";
  let value = "";
  for (let index = 0; index < length; index += 1) {
    value += String.fromCharCode(view.getUint8(offset + index));
  }
  return value;
}

function declaredLanguageTag(value: string, legacyMatroska = false): string | null {
  if (value.length > MAX_TRACK_LANGUAGE_BYTES || /[^a-z0-9-]/i.test(value)) return null;
  // Bound the display to ASCII subtags; do not canonicalize or consult a registry.
  const shape = legacyMatroska
    ? /^[a-z]{3}(?:-[a-z]{2})?$/i
    : /^(?:[a-z]{2,8}(?:-[a-z0-9]{1,8})*|[ix](?:-[a-z0-9]{1,8})+)$/i;
  return value.toLowerCase() !== "und" && shape.test(value) ? value : null;
}

function addTrackLanguageSummary(
  signals: Set<string>,
  streams: readonly SourceStreamInspection[],
): void {
  const shown: string[] = [];
  let total = 0;
  for (const [index, stream] of streams.entries()) {
    if (!stream.languageTag) continue;
    total += 1;
    if (shown.length < MAX_TRACK_LANGUAGES_IN_SUMMARY) {
      shown.push(`stream ${index + 1}: ${stream.languageTag}`);
    }
  }
  if (total > shown.length) shown.push(`${total - shown.length} more`);
  if (total) signals.add(`Declared languages of inspected tracks: ${shown.join("; ")}`);
}

function channelLayout(channels: number | null): string | null {
  if (channels === 1) return "Mono";
  if (channels === 2) return "Stereo";
  return channels && channels > 0 ? `${channels} channels` : null;
}

function finitePositive(value: number): number | null {
  return Number.isFinite(value) && value > 0 ? value : null;
}

function safeUint64(view: DataView, offset: number): number | null {
  if (offset + 8 > view.byteLength) return null;
  const value = view.getBigUint64(offset, true);
  return value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : null;
}

function wavCodec(format: number, extensibleSubtype: number | null): string {
  const resolved = format === 0xfffe && extensibleSubtype ? extensibleSubtype : format;
  return (
    {
      0x0001: "PCM",
      0x0003: "IEEE floating-point PCM",
      0x0006: "G.711 A-law",
      0x0007: "G.711 μ-law",
      0x0055: "MP3 in WAV",
    } as Record<number, string>
  )[resolved] ?? `WAVE format 0x${resolved.toString(16).padStart(4, "0")}`;
}

async function inspectWav(file: Blob): Promise<AudioSourceInspection> {
  let inspectedBytes = 0;
  const read = async (offset: number, length: number): Promise<DataView> => {
    if (
      offset < 0 ||
      length < 0 ||
      offset + length > file.size ||
      offset + length > MAX_WAV_INSPECTION_BYTES
    ) {
      throw new Error("The WAVE header exceeds the bounded inspection ceiling.");
    }
    const bytes = new Uint8Array(
      await file.slice(offset, offset + length).arrayBuffer(),
    );
    inspectedBytes += bytes.byteLength;
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  };
  if (file.size < 12) {
    throw new Error("The selected file does not contain a valid RIFF/RF64 WAVE header.");
  }
  const riffView = await read(0, 12);
  if (
    !["RIFF", "RF64"].includes(ascii(riffView, 0, 4)) ||
    ascii(riffView, 8, 4) !== "WAVE"
  ) {
    throw new Error("The selected file does not contain a valid RIFF/RF64 WAVE header.");
  }

  const rf64 = ascii(riffView, 0, 4) === "RF64";
  let formatCode: number | null = null;
  let extensibleSubtype: number | null = null;
  let channels: number | null = null;
  let sampleRateHz: number | null = null;
  let byteRate: number | null = null;
  let bitsPerSample: number | null = null;
  let dataBytes: number | null = null;
  let rf64DataBytes: number | null = null;
  const metadataSignals: string[] = [];
  const notes: string[] = [];

  let chunkCount = 0;
  for (let offset = 12; offset + 8 <= file.size; ) {
    if (offset + 8 > MAX_WAV_INSPECTION_BYTES || chunkCount >= 256) {
      notes.push("The WAVE chunk table exceeded the bounded inspection ceiling.");
      break;
    }
    chunkCount += 1;
    const chunkView = await read(offset, 8);
    const id = ascii(chunkView, 0, 4);
    const size = chunkView.getUint32(4, true);
    const dataOffset = offset + 8;
    if (id === "ds64" && size >= 24) {
      const ds64View = await read(dataOffset, 24);
      rf64DataBytes = safeUint64(ds64View, 8);
    } else if (id === "fmt " && size >= 16) {
      const formatView = await read(dataOffset, Math.min(size, 40));
      formatCode = formatView.getUint16(0, true);
      channels = formatView.getUint16(2, true);
      sampleRateHz = formatView.getUint32(4, true);
      byteRate = formatView.getUint32(8, true);
      bitsPerSample = formatView.getUint16(14, true);
      if (
        formatCode === 0xfffe &&
        size >= 40 &&
        formatView.byteLength >= 26
      ) {
        extensibleSubtype = formatView.getUint16(24, true);
      }
    } else if (id === "data") {
      dataBytes = rf64 && size === 0xffff_ffff ? rf64DataBytes : size;
      break;
    } else if (["LIST", "ID3 ", "id3 ", "bext", "iXML"].includes(id)) {
      metadataSignals.push(id.trim() === "LIST" ? "RIFF LIST metadata" : id.trim());
    }

    const next = dataOffset + size + (size & 1);
    if (next <= offset || next > file.size) break;
    offset = next;
  }

  if (formatCode === null) {
    throw new Error("The bounded WAVE header scan did not find a valid fmt chunk.");
  }
  if (dataBytes === null) {
    notes.push(
      `The data chunk starts beyond the ${MAX_WAV_INSPECTION_BYTES.toLocaleString("en-US")}-byte inspection ceiling; duration is unavailable before conversion.`,
    );
  }
  const durationSeconds =
    dataBytes !== null && byteRate
      ? finitePositive(dataBytes / byteRate)
      : null;

  return {
    mediaType: "audio",
    container: rf64 ? "RF64/WAVE" : "RIFF/WAVE",
    codec: wavCodec(formatCode, extensibleSubtype),
    durationSeconds,
    bitrateBps: byteRate ? finitePositive(byteRate * 8) : null,
    sampleRateHz: finitePositive(sampleRateHz ?? 0),
    channels: finitePositive(channels ?? 0),
    channelLayout: channelLayout(channels),
    bitsPerSample: finitePositive(bitsPerSample ?? 0),
    metadataSignals,
    notes,
    inspectedBytes,
    maximumInspectionBytes: MAX_WAV_INSPECTION_BYTES,
  };
}

const MPEG1_LAYER3_BITRATES = [
  0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0,
] as const;
const MPEG2_LAYER3_BITRATES = [
  0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0,
] as const;
const MPEG1_SAMPLE_RATES = [44_100, 48_000, 32_000] as const;

interface Mp3FrameHeader {
  offset: number;
  version: "MPEG-1" | "MPEG-2" | "MPEG-2.5";
  bitrateBps: number;
  sampleRateHz: number;
  channels: number;
  samplesPerFrame: number;
  hasCrc: boolean;
  frameLength: number;
}

function findMp3Frame(bytes: Uint8Array): Mp3FrameHeader | null {
  for (let offset = 0; offset + 4 <= bytes.length; offset += 1) {
    const header =
      ((bytes[offset] << 24) |
        (bytes[offset + 1] << 16) |
        (bytes[offset + 2] << 8) |
        bytes[offset + 3]) >>>
      0;
    if ((header >>> 21) !== 0x7ff) continue;
    const versionBits = (header >>> 19) & 0x3;
    const layerBits = (header >>> 17) & 0x3;
    const bitrateIndex = (header >>> 12) & 0xf;
    const sampleRateIndex = (header >>> 10) & 0x3;
    if (
      versionBits === 1 ||
      layerBits !== 1 ||
      bitrateIndex === 0 ||
      bitrateIndex === 15 ||
      sampleRateIndex === 3
    ) {
      continue;
    }
    const mpeg1 = versionBits === 3;
    const sampleDivisor = mpeg1 ? 1 : versionBits === 2 ? 2 : 4;
    const bitrateKbps = (mpeg1
      ? MPEG1_LAYER3_BITRATES
      : MPEG2_LAYER3_BITRATES)[bitrateIndex];
    const sampleRateHz = MPEG1_SAMPLE_RATES[sampleRateIndex] / sampleDivisor;
    const padding = (header >>> 9) & 1;
    return {
      offset,
      version: mpeg1 ? "MPEG-1" : versionBits === 2 ? "MPEG-2" : "MPEG-2.5",
      bitrateBps: bitrateKbps * 1_000,
      sampleRateHz,
      channels: ((header >>> 6) & 0x3) === 3 ? 1 : 2,
      samplesPerFrame: mpeg1 ? 1_152 : 576,
      hasCrc: ((header >>> 16) & 1) === 0,
      frameLength:
        Math.floor(((mpeg1 ? 144 : 72) * bitrateKbps * 1_000) / sampleRateHz) +
        padding,
    };
  }
  return null;
}

function mp3FrameCount(
  view: DataView,
  header: Mp3FrameHeader,
): { frames: number; signal: string; variableBitrate: boolean } | null {
  const sideInfo =
    header.version === "MPEG-1"
      ? header.channels === 1
        ? 17
        : 32
      : header.channels === 1
        ? 9
        : 17;
  const xingOffset = header.offset + 4 + (header.hasCrc ? 2 : 0) + sideInfo;
  const marker = ascii(view, xingOffset, 4);
  if (["Xing", "Info"].includes(marker) && xingOffset + 12 <= view.byteLength) {
    const flags = view.getUint32(xingOffset + 4, false);
    if ((flags & 1) !== 0) {
      return {
        frames: view.getUint32(xingOffset + 8, false),
        signal: `${marker} frame index`,
        variableBitrate: marker === "Xing",
      };
    }
  }
  const vbriOffset = header.offset + 4 + 32;
  if (ascii(view, vbriOffset, 4) === "VBRI" && vbriOffset + 18 <= view.byteLength) {
    return {
      frames: view.getUint32(vbriOffset + 14, false),
      signal: "VBRI frame index",
      variableBitrate: true,
    };
  }
  return null;
}

async function inspectMp3(file: Blob): Promise<AudioSourceInspection> {
  const leading = await inspectLeadingAudioId3(file, "MP3");
  const { audioOffset, metadataSignals, notes } = leading;
  let inspectedBytes = leading.inspectedBytes;

  const frameBytes = new Uint8Array(
    await file.slice(audioOffset, audioOffset + 4_096).arrayBuffer(),
  );
  inspectedBytes += frameBytes.byteLength;
  const frameView = new DataView(
    frameBytes.buffer,
    frameBytes.byteOffset,
    frameBytes.byteLength,
  );
  const header = findMp3Frame(frameBytes);
  if (!header) {
    throw new Error("The bounded MP3 scan did not find a valid Layer III frame header.");
  }
  const nextFrameOffset = header.offset + header.frameLength;
  if (audioOffset + nextFrameOffset + 4 <= file.size) {
    const nextHeader = findMp3Frame(
      frameBytes.subarray(nextFrameOffset, nextFrameOffset + 4),
    );
    if (
      !nextHeader ||
      nextHeader.offset !== 0 ||
      nextHeader.version !== header.version ||
      nextHeader.sampleRateHz !== header.sampleRateHz ||
      nextHeader.channels !== header.channels
    ) {
      throw new Error("The MP3 frame sequence is not structurally consistent.");
    }
  }

  let hasId3v1 = false;
  if (file.size >= 128) {
    const tail = new Uint8Array(await file.slice(file.size - 128).arrayBuffer());
    inspectedBytes += tail.byteLength;
    hasId3v1 = String.fromCharCode(...tail.slice(0, 3)) === "TAG";
    if (hasId3v1) metadataSignals.push("ID3v1 tag");
  }

  const indexedFrames = mp3FrameCount(frameView, header);
  let durationSeconds: number | null = null;
  let bitrateBps = header.bitrateBps;
  if (indexedFrames?.frames) {
    durationSeconds = finitePositive(
      (indexedFrames.frames * header.samplesPerFrame) / header.sampleRateHz,
    );
    metadataSignals.push(indexedFrames.signal);
    const audioBytes = Math.max(
      0,
      file.size - audioOffset - (hasId3v1 ? 128 : 0),
    );
    if (durationSeconds && indexedFrames.variableBitrate) {
      bitrateBps = Math.round((audioBytes * 8) / durationSeconds);
    }
  } else {
    const audioBytes = Math.max(
      0,
      file.size - audioOffset - (hasId3v1 ? 128 : 0),
    );
    durationSeconds = finitePositive((audioBytes * 8) / header.bitrateBps);
    notes.push("Duration is estimated from the first frame bitrate because no Xing/VBRI frame index was found.");
  }

  return {
    mediaType: "audio",
    container: "MPEG audio",
    codec: `${header.version} Layer III (MP3)`,
    durationSeconds,
    bitrateBps: finitePositive(bitrateBps),
    sampleRateHz: header.sampleRateHz,
    channels: header.channels,
    channelLayout: channelLayout(header.channels),
    bitsPerSample: null,
    metadataSignals,
    notes,
    inspectedBytes,
    maximumInspectionBytes: MAX_MP3_INSPECTION_BYTES,
  };
}

async function inspectFlac(file: Blob): Promise<AudioSourceInspection> {
  let inspectedBytes = 0;
  const read = async (offset: number, length: number): Promise<DataView> => {
    if (
      offset < 0 ||
      length < 0 ||
      offset + length > file.size ||
      offset + length > MAX_FLAC_INSPECTION_BYTES
    ) {
      throw new Error("The FLAC metadata exceeds the bounded inspection ceiling.");
    }
    const bytes = new Uint8Array(
      await file.slice(offset, offset + length).arrayBuffer(),
    );
    inspectedBytes += bytes.byteLength;
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  };
  if (file.size < 42) throw new Error("The selected file is too small to be FLAC.");
  const signature = await read(0, 4);
  if (ascii(signature, 0, 4) !== "fLaC") {
    throw new Error("The selected file does not contain a valid FLAC signature.");
  }

  let offset = 4;
  let sampleRateHz: number | null = null;
  let channels: number | null = null;
  let bitsPerSample: number | null = null;
  let totalSamples: number | null = null;
  const metadataSignals: string[] = [];
  const notes: string[] = [];
  for (let blockIndex = 0; blockIndex < 64; blockIndex += 1) {
    if (offset + 4 > file.size || offset + 4 > MAX_FLAC_INSPECTION_BYTES) {
      notes.push("The FLAC metadata table exceeded the bounded inspection ceiling.");
      break;
    }
    const header = await read(offset, 4);
    const last = (header.getUint8(0) & 0x80) !== 0;
    const type = header.getUint8(0) & 0x7f;
    const length =
      (header.getUint8(1) << 16) |
      (header.getUint8(2) << 8) |
      header.getUint8(3);
    const dataOffset = offset + 4;
    if (blockIndex === 0 && (type !== 0 || length !== 34)) {
      throw new Error("The first FLAC metadata block is not STREAMINFO.");
    }
    if (dataOffset + length > file.size) {
      throw new Error("A FLAC metadata block extends beyond the selected file.");
    }
    if (type === 0) {
      const streamInfo = await read(dataOffset, 34);
      sampleRateHz =
        (streamInfo.getUint8(10) << 12) |
        (streamInfo.getUint8(11) << 4) |
        (streamInfo.getUint8(12) >>> 4);
      channels = ((streamInfo.getUint8(12) & 0x0e) >>> 1) + 1;
      bitsPerSample =
        (((streamInfo.getUint8(12) & 1) << 4) |
          (streamInfo.getUint8(13) >>> 4)) +
        1;
      totalSamples =
        (streamInfo.getUint8(13) & 0x0f) * 0x1_0000_0000 +
        streamInfo.getUint32(14, false);
    } else {
      const signal = (
        {
          2: "Application metadata",
          3: "Seek table",
          4: "Vorbis comments",
          5: "Cue sheet",
          6: "Embedded picture",
        } as Record<number, string>
      )[type];
      if (signal) metadataSignals.push(signal);
    }
    offset = dataOffset + length;
    if (last) break;
  }
  if (!sampleRateHz || !channels || !bitsPerSample || !totalSamples) {
    throw new Error("The FLAC STREAMINFO block is incomplete.");
  }
  const durationSeconds = finitePositive(totalSamples / sampleRateHz);
  notes.push("Bitrate is the average file bitrate, including bounded FLAC metadata.");
  return {
    mediaType: "audio",
    container: "Native FLAC",
    codec: "FLAC",
    durationSeconds,
    bitrateBps: durationSeconds
      ? finitePositive(Math.round((file.size * 8) / durationSeconds))
      : null,
    sampleRateHz,
    channels,
    channelLayout: channelLayout(channels),
    bitsPerSample,
    metadataSignals,
    notes,
    inspectedBytes,
    maximumInspectionBytes: MAX_FLAC_INSPECTION_BYTES,
  };
}

function readExtended80(view: DataView, offset: number): number | null {
  if (offset + 10 > view.byteLength) return null;
  const sign = (view.getUint8(offset) & 0x80) !== 0 ? -1 : 1;
  const exponent =
    ((view.getUint8(offset) & 0x7f) << 8) | view.getUint8(offset + 1);
  const mantissa = view.getBigUint64(offset + 2, false);
  if (exponent === 0 && mantissa === BigInt(0)) return 0;
  if (exponent === 0x7fff) return null;
  return (
    sign *
    (Number(mantissa) / 2 ** 63) *
    2 ** (exponent - 16_383)
  );
}

function aiffCodec(container: string, compression: string | null): string {
  if (container === "AIFF") return "PCM (big-endian)";
  return (
    {
      NONE: "PCM (big-endian)",
      sowt: "PCM (little-endian)",
      fl32: "IEEE 32-bit float PCM",
      fl64: "IEEE 64-bit float PCM",
      alaw: "G.711 A-law",
      ulaw: "G.711 μ-law",
      ima4: "IMA ADPCM",
    } as Record<string, string>
  )[compression ?? ""] ?? `AIFC codec ${compression ?? "unknown"}`;
}

const ID3_TEXT_FRAMES = new Set(["TIT2", "TPE1", "TPE2", "TALB", "TRCK", "TPOS", "TDRC", "TYER", "TCON", "COMM", "TCOP", "TCOM", "TXXX"]);

function id3SynchsafeAt(view: DataView, offset: number): number | null {
  let size = 0;
  for (let i = 0; i < 4; i++) {
    const value = view.getUint8(offset + i);
    if (value > 127) return null;
    size = size * 128 + value;
  }
  return size;
}

/** Read declaration headers only. Do not decode tags, artwork, or audio. */
async function inspectId3Declarations(read: (offset: number, bytes: number) => Promise<DataView>, start: number, length: number,
  label: "AIFF" | "MP3" | "AAC", knownHeader?: DataView) {
  const unsupported = { text: false, artwork: false, note: `${label} ID3 frame details were not inspected: expected a plain ID3v2.3 or ID3v2.4 header.` };
  const malformed = { text: false, artwork: false, note: `${label} ID3 frame sizes are malformed; no frame types were inferred.` };
  if (length < 10) return unsupported;
  const header = knownHeader ?? await read(start, 10), version = header.getUint8(3);
  // Transformed layouts (including unsynchronisation and extended headers)
  // intentionally keep only the enclosing ID3 tag/chunk signal.
  if (ascii(header, 0, 3) !== "ID3" || (version !== 3 && version !== 4) || header.getUint8(4) !== 0 || header.getUint8(5) !== 0)
    return unsupported;
  const tagBytes = id3SynchsafeAt(header, 6);
  if (tagBytes === null || tagBytes > length - 10) return malformed;
  const limit = start + 10 + tagBytes;
  let offset = start + 10, frames = 0, text = false, artwork = false, skippedFlags = false;
  while (offset + 10 <= limit && frames < MAX_ID3_FRAMES) {
    const frame = await read(offset, 10), id = ascii(frame, 0, 4);
    if (id === "\0\0\0\0") {
      if (frame.getUint32(4) !== 0 || frame.getUint16(8) !== 0) return malformed;
      break;
    }
    const size = version === 3 ? frame.getUint32(4) : id3SynchsafeAt(frame, 4);
    if (!/^[A-Z0-9]{4}$/.test(id) || size === null || size === 0 || size > limit - offset - 10) return malformed;
    const allowedStatusBits = version === 3 ? 0xe0 : 0x70;
    if ((frame.getUint8(8) & ~allowedStatusBits) === 0 && frame.getUint8(9) === 0) {
      text ||= ID3_TEXT_FRAMES.has(id);
      artwork ||= id === "APIC" && size >= 6;
    } else skippedFlags = true;
    frames++;
    offset += 10 + size;
  }
  const note = frames === MAX_ID3_FRAMES && offset + 10 <= limit
    ? `${label} ID3 inspection stopped at 64 frame headers; additional metadata may be present.`
    : skippedFlags ? `${label} ID3 frames with unsupported flags were not classified.` : null;
  return { text, artwork, note };
}

function appendId3Declarations(details: Awaited<ReturnType<typeof inspectId3Declarations>>, signals: string[], notes: string[]) {
  if (details.text) signals.push("ID3 text frames (values not read)");
  if (details.artwork) signals.push("ID3 artwork frame (not decoded)");
  if (details.note) notes.push(details.note);
}

async function inspectLeadingAudioId3(file: Blob, label: "MP3" | "AAC") {
  let inspectedBytes = 0;
  const read = async (offset: number, count: number) => {
    const view = new DataView(await file.slice(offset, offset + count).arrayBuffer());
    inspectedBytes += view.byteLength;
    return view;
  };
  const header = await read(0, 10);
  let audioOffset = 0;
  const metadataSignals: string[] = [], notes: string[] = [];
  if (header.byteLength === 10 && ascii(header, 0, 3) === "ID3") {
    const tagBytes = id3SynchsafeAt(header, 6);
    if (tagBytes === null) throw new Error(`The ${label} ID3v2 size is malformed.`);
    const version = header.getUint8(3);
    const footerBytes = version === 4 && (header.getUint8(5) & 0x10) !== 0 ? 10 : 0;
    audioOffset = 10 + tagBytes + footerBytes;
    if (audioOffset >= file.size) throw new Error(`The ${label} ID3v2 tag extends beyond the selected file.`);
    metadataSignals.push(`ID3v2.${version} tag`);
    appendId3Declarations(await inspectId3Declarations(read, 0, 10 + tagBytes, label, header), metadataSignals, notes);
  }
  return { inspectedBytes, audioOffset, metadataSignals, notes };
}

async function inspectAiff(file: Blob): Promise<AudioSourceInspection> {
  let inspectedBytes = 0;
  let formEnd = file.size;
  const read = async (offset: number, length: number): Promise<DataView> => {
    if (
      !Number.isSafeInteger(offset) ||
      !Number.isSafeInteger(length) ||
      offset < 0 ||
      length < 0 ||
      offset + length > formEnd ||
      inspectedBytes + length > MAX_AIFF_INSPECTION_BYTES
    ) {
      throw new Error("The AIFF chunk table exceeds the bounded inspection ceiling.");
    }
    const bytes = new Uint8Array(
      await file.slice(offset, offset + length).arrayBuffer(),
    );
    inspectedBytes += bytes.byteLength;
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  };
  if (file.size < 12) throw new Error("The selected file is too small to be AIFF.");
  const form = await read(0, 12);
  const container = ascii(form, 8, 4);
  if (ascii(form, 0, 4) !== "FORM" || !["AIFF", "AIFC"].includes(container)) {
    throw new Error("The selected file does not contain a valid AIFF/AIFC header.");
  }
  formEnd = 8 + form.getUint32(4, false);
  if (formEnd < 12 || formEnd > file.size) {
    throw new Error("The declared AIFF FORM is invalid or truncated.");
  }

  let channels: number | null = null;
  let sampleFrames: number | null = null;
  let bitsPerSample: number | null = null;
  let sampleRateHz: number | null = null;
  let compression: string | null = null;
  const metadataSignals: string[] = [];
  const notes: string[] = [];
  let inspectedId3 = false, multipleId3Noted = false;
  let chunkCount = 0;
  for (let offset = 12; offset + 8 <= formEnd; ) {
    if (inspectedBytes + 30 > MAX_AIFF_INSPECTION_BYTES || chunkCount >= 256) {
      notes.push("The AIFF chunk table exceeded the bounded inspection ceiling.");
      break;
    }
    chunkCount += 1;
    const header = await read(offset, 8);
    const id = ascii(header, 0, 4);
    const length = header.getUint32(4, false);
    const dataOffset = offset + 8;
    const next = dataOffset + length + (length & 1);
    if (next > formEnd) {
      throw new Error("An AIFF chunk exceeds its declared FORM boundary.");
    }
    if (id === "COMM" && length >= 18) {
      const comm = await read(dataOffset, Math.min(length, 22));
      channels = comm.getUint16(0, false);
      sampleFrames = comm.getUint32(2, false);
      bitsPerSample = comm.getUint16(6, false);
      const decodedRate = readExtended80(comm, 8);
      sampleRateHz = decodedRate ? Math.round(decodedRate) : null;
      if (container === "AIFC" && comm.byteLength >= 22) {
        compression = ascii(comm, 18, 4);
      }
    } else if (id === "ID3 ") {
      if (!inspectedId3) {
        inspectedId3 = true;
        metadataSignals.push("ID3 tag");
        appendId3Declarations(await inspectId3Declarations(read, dataOffset, length, "AIFF"), metadataSignals, notes);
      } else if (!multipleId3Noted) {
        multipleId3Noted = true; notes.push("Additional AIFF ID3 chunks were not inspected for frame details.");
      }
    } else if (["NAME", "AUTH", "ANNO", "(c) "].includes(id)) {
      metadataSignals.push(
        ({ NAME: "Name", AUTH: "Author", ANNO: "Annotation", "(c) ": "Copyright" } as Record<string, string>)[id],
      );
    }
    // SSND can precede ID3/native metadata. Seek past its payload; never read it.
    // The ceiling bounds total bytes read, not the logical location of a header.
    offset = next;
  }
  if (!channels || !sampleFrames || !bitsPerSample || !sampleRateHz) {
    throw new Error("The bounded AIFF scan did not find a complete COMM chunk.");
  }
  const durationSeconds = finitePositive(sampleFrames / sampleRateHz);
  return {
    mediaType: "audio",
    container,
    codec: aiffCodec(container, compression),
    durationSeconds,
    bitrateBps: finitePositive(sampleRateHz * channels * bitsPerSample),
    sampleRateHz,
    channels,
    channelLayout: channelLayout(channels),
    bitsPerSample,
    metadataSignals,
    notes,
    inspectedBytes,
    maximumInspectionBytes: MAX_AIFF_INSPECTION_BYTES,
  };
}

const AAC_SAMPLE_RATES = [
  96_000, 88_200, 64_000, 48_000, 44_100, 32_000, 24_000, 22_050,
  16_000, 12_000, 11_025, 8_000, 7_350,
] as const;

interface AdtsHeader {
  codec: string;
  sampleRateHz: number;
  channels: number | null;
  frameLength: number;
  samples: number;
}

function parseAdtsHeader(view: DataView): AdtsHeader | null {
  if (
    view.byteLength < 7 ||
    view.getUint8(0) !== 0xff ||
    (view.getUint8(1) & 0xf6) !== 0xf0
  ) {
    return null;
  }
  const profile = ((view.getUint8(2) >>> 6) & 0x3) + 1;
  const sampleRateIndex = (view.getUint8(2) >>> 2) & 0x0f;
  const sampleRateHz = AAC_SAMPLE_RATES[sampleRateIndex];
  if (!sampleRateHz) return null;
  const channelConfig =
    ((view.getUint8(2) & 1) << 2) | (view.getUint8(3) >>> 6);
  const frameLength =
    ((view.getUint8(3) & 3) << 11) |
    (view.getUint8(4) << 3) |
    (view.getUint8(5) >>> 5);
  const headerLength = (view.getUint8(1) & 1) !== 0 ? 7 : 9;
  if (frameLength < headerLength) return null;
  return {
    codec: `AAC ${(["Main", "LC", "SSR", "LTP"] as const)[profile - 1]}`,
    sampleRateHz,
    channels: channelConfig || null,
    frameLength,
    samples: 1_024 * ((view.getUint8(6) & 3) + 1),
  };
}

async function inspectAac(file: Blob): Promise<AudioSourceInspection> {
  const leading = await inspectLeadingAudioId3(file, "AAC");
  const { audioOffset, metadataSignals, notes } = leading;
  let inspectedBytes = leading.inspectedBytes;

  let offset = audioOffset;
  let firstHeader: AdtsHeader | null = null;
  let frameBytes = 0;
  let frameSamples = 0;
  let frames = 0;
  for (; frames < 32 && offset + 7 <= file.size; frames += 1) {
    const bytes = new Uint8Array(await file.slice(offset, offset + 7).arrayBuffer());
    inspectedBytes += bytes.byteLength;
    const header = parseAdtsHeader(
      new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    );
    if (!header) {
      if (frames < 2) throw new Error("The AAC frame sequence is not valid ADTS.");
      break;
    }
    if (
      firstHeader &&
      (header.sampleRateHz !== firstHeader.sampleRateHz ||
        header.channels !== firstHeader.channels ||
        header.codec !== firstHeader.codec)
    ) {
      throw new Error("The AAC ADTS frame configuration changes inside the bounded scan.");
    }
    firstHeader ??= header;
    frameBytes += header.frameLength;
    frameSamples += header.samples;
    offset += header.frameLength;
  }
  if (!firstHeader || frames < 2 || frameBytes <= 0 || frameSamples <= 0) {
    throw new Error("The bounded AAC scan did not find two consistent ADTS frames.");
  }
  const averageFrameBytes = frameBytes / frames;
  const averageFrameSamples = frameSamples / frames;
  const estimatedFrames = (file.size - audioOffset) / averageFrameBytes;
  const durationSeconds = finitePositive(
    (estimatedFrames * averageFrameSamples) / firstHeader.sampleRateHz,
  );
  return {
    mediaType: "audio",
    container: "ADTS",
    codec: firstHeader.codec,
    durationSeconds,
    bitrateBps: durationSeconds
      ? finitePositive(Math.round(((file.size - audioOffset) * 8) / durationSeconds))
      : null,
    sampleRateHz: firstHeader.sampleRateHz,
    channels: firstHeader.channels,
    channelLayout: channelLayout(firstHeader.channels),
    bitsPerSample: null,
    metadataSignals,
    notes: [...notes, "Duration and bitrate are estimated from up to 32 bounded ADTS frame headers."],
    inspectedBytes,
    maximumInspectionBytes: MAX_AAC_INSPECTION_BYTES,
  };
}

interface OggPageHeader {
  granule: number | null;
  serial: number;
  flags: number;
  sequence: number;
  segmentBytes: Uint8Array;
  bodyOffset: number;
}

async function readFirstOggPage(
  file: Blob,
): Promise<{ page: OggPageHeader; inspectedBytes: number }> {
  if (file.size < 28) throw new Error("The selected file is too small to be Ogg.");
  const fixedBytes = new Uint8Array(await file.slice(0, 27).arrayBuffer());
  const fixed = new DataView(
    fixedBytes.buffer,
    fixedBytes.byteOffset,
    fixedBytes.byteLength,
  );
  if (ascii(fixed, 0, 4) !== "OggS" || fixed.getUint8(4) !== 0) {
    throw new Error("The selected file does not contain a valid Ogg page header.");
  }
  const segmentCount = fixed.getUint8(26);
  const segmentBytes = new Uint8Array(
    await file.slice(27, 27 + segmentCount).arrayBuffer(),
  );
  return {
    page: {
      granule: safeUint64(fixed, 6),
      serial: fixed.getUint32(14, true),
      flags: fixed.getUint8(5),
      sequence: fixed.getUint32(18, true),
      segmentBytes,
      bodyOffset: 27 + segmentCount,
    },
    inspectedBytes: fixedBytes.byteLength + segmentBytes.byteLength,
  };
}

function firstOggPacketLength(segments: Uint8Array): number | null {
  let length = 0;
  for (const segment of segments) {
    length += segment;
    if (segment < 255) return length;
  }
  return null;
}

async function lastOggGranule(
  file: Blob,
  serial: number,
  earliestOffset = 0,
): Promise<{ granule: number | null; inspectedBytes: number }> {
  const start = Math.max(earliestOffset, file.size - MAX_OGG_TAIL_BYTES);
  if (file.size - start < 27) return { granule: null, inspectedBytes: 0 };
  const bytes = new Uint8Array(await file.slice(start).arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let index = bytes.byteLength - 27; index >= 0; index -= 1) {
    if (
      bytes[index] !== 0x4f ||
      bytes[index + 1] !== 0x67 ||
      bytes[index + 2] !== 0x67 ||
      bytes[index + 3] !== 0x53 ||
      bytes[index + 4] !== 0
    ) {
      continue;
    }
    const segmentCount = bytes[index + 26];
    if (index + 27 + segmentCount > bytes.byteLength) continue;
    if (view.getUint32(index + 14, true) !== serial) continue;
    let payloadBytes = 0;
    for (let segment = 0; segment < segmentCount; segment += 1) {
      payloadBytes += bytes[index + 27 + segment];
    }
    if (index + 27 + segmentCount + payloadBytes > bytes.byteLength) continue;
    return {
      granule: safeUint64(view, index + 6),
      inspectedBytes: bytes.byteLength,
    };
  }
  return { granule: null, inspectedBytes: bytes.byteLength };
}

async function inspectOgg(file: Blob): Promise<AudioSourceInspection> {
  const first = await readFirstOggPage(file);
  const packetLength = firstOggPacketLength(first.page.segmentBytes);
  if (!packetLength || packetLength > 256) {
    throw new Error("The first Ogg identification packet is missing or oversized.");
  }
  const packetBytes = new Uint8Array(
    await file
      .slice(first.page.bodyOffset, first.page.bodyOffset + packetLength)
      .arrayBuffer(),
  );
  const packet = new DataView(
    packetBytes.buffer,
    packetBytes.byteOffset,
    packetBytes.byteLength,
  );
  const metadataSignals: string[] = [];
  const notes: string[] = [];
  let codec: "Opus" | "Vorbis";
  let channels: number;
  let sampleRateHz: number;
  let preSkip = 0;
  let bitrateBps: number | null = null;

  if (ascii(packet, 0, 8) === "OpusHead" && packet.byteLength >= 19) {
    codec = "Opus";
    channels = packet.getUint8(9);
    sampleRateHz = 48_000;
    preSkip = packet.getUint16(10, true);
    metadataSignals.push("OpusHead");
  } else if (
    packet.byteLength >= 30 &&
    packet.getUint8(0) === 1 &&
    ascii(packet, 1, 6) === "vorbis"
  ) {
    codec = "Vorbis";
    channels = packet.getUint8(11);
    sampleRateHz = packet.getUint32(12, true);
    const nominalBitrate = packet.getInt32(20, true);
    bitrateBps = finitePositive(nominalBitrate);
    metadataSignals.push("Vorbis identification");
  } else {
    throw new Error("The Ogg identification packet is not supported Vorbis or Opus.");
  }
  if (!channels || !sampleRateHz) {
    throw new Error("The Ogg audio identification packet is incomplete.");
  }
  const firstPagePayload = first.page.segmentBytes.reduce((sum, segment) => sum + segment, 0);
  const firstPageEnd = first.page.bodyOffset + firstPagePayload;
  const comments = await inspectOggCommentDeclarations(file, codec, {
    end: firstPageEnd, serial: first.page.serial, sequence: first.page.sequence, flags: first.page.flags,
    isolatedIdentification: packetLength === firstPagePayload && first.page.segmentBytes.at(-1) !== 255 &&
      first.page.segmentBytes.subarray(0, -1).every(segment => segment === 255),
  });
  if (comments.text) metadataSignals.push("Ogg text comments declared (values not shown)");
  if (comments.artwork) metadataSignals.push("Ogg picture tag declared (not decoded)");
  if (comments.note) notes.push(comments.note);
  const last = await lastOggGranule(file, first.page.serial, comments.commentEndPage ?? firstPageEnd);
  const durationSeconds = last.granule !== null ? finitePositive((last.granule - preSkip) / sampleRateHz) : null;
  if (!durationSeconds) {
    notes.push("The final Ogg granule was not available inside the bounded tail scan.");
  }
  if (!bitrateBps && durationSeconds) {
    bitrateBps = finitePositive(Math.round((file.size * 8) / durationSeconds));
    notes.push("Bitrate is the average Ogg file bitrate, including container metadata.");
  }
  return {
    mediaType: "audio",
    container: "Ogg",
    codec,
    durationSeconds,
    bitrateBps,
    sampleRateHz,
    channels,
    channelLayout: channelLayout(channels),
    bitsPerSample: null,
    metadataSignals,
    notes,
    inspectedBytes:
      first.inspectedBytes + packetBytes.byteLength + comments.inspectedBytes + last.inspectedBytes,
    maximumInspectionBytes: MAX_OGG_INSPECTION_BYTES,
  };
}

const AMR_NB_FRAME_BYTES = [13, 14, 16, 18, 20, 21, 27, 32, 6] as const;
const AMR_WB_FRAME_BYTES = [18, 24, 33, 37, 41, 47, 51, 59, 61, 6] as const;
const AMR_NB_BITRATES = [
  4_750, 5_150, 5_900, 6_700, 7_400, 7_950, 10_200, 12_200, 0,
] as const;
const AMR_WB_BITRATES = [
  6_600, 8_850, 12_650, 14_250, 15_850, 18_250, 19_850, 23_050,
  23_850, 0,
] as const;

async function inspectAmr(file: Blob): Promise<AudioSourceInspection> {
  const signatureBytes = new Uint8Array(await file.slice(0, 9).arrayBuffer());
  const signature = String.fromCharCode(...signatureBytes);
  const wideband = signature.startsWith("#!AMR-WB\n");
  const narrowband = signature.startsWith("#!AMR\n");
  if (!wideband && !narrowband) {
    throw new Error("The selected file does not contain a valid AMR signature.");
  }
  const signatureLength = wideband ? 9 : 6;
  const frameWindow = new Uint8Array(
    await file
      .slice(signatureLength, signatureLength + MAX_AMR_FRAME_WINDOW_BYTES)
      .arrayBuffer(),
  );
  const sizes = wideband ? AMR_WB_FRAME_BYTES : AMR_NB_FRAME_BYTES;
  const bitrates = wideband ? AMR_WB_BITRATES : AMR_NB_BITRATES;
  const typeCounts = new Map<number, number>();
  let offset = 0;
  let frameBytes = 0;
  let frames = 0;
  while (offset < frameWindow.byteLength && frames < 256) {
    const frameType = (frameWindow[offset] >>> 3) & 0x0f;
    const length = sizes[frameType];
    if (!length || offset + length > frameWindow.byteLength) break;
    typeCounts.set(frameType, (typeCounts.get(frameType) ?? 0) + 1);
    frameBytes += length;
    frames += 1;
    offset += length;
  }
  if (frames < 2 || frameBytes <= 0) {
    throw new Error("The bounded AMR scan did not find two valid speech frames.");
  }
  const dominantType = [...typeCounts.entries()].sort(
    (left, right) => right[1] - left[1],
  )[0]?.[0];
  const durationSeconds = finitePositive(
    (((file.size - signatureLength) / (frameBytes / frames)) * 20) / 1_000,
  );
  return {
    mediaType: "audio",
    container: wideband ? "AMR-WB storage" : "AMR-NB storage",
    codec: wideband ? "AMR-WB" : "AMR-NB",
    durationSeconds,
    bitrateBps:
      dominantType === undefined
        ? null
        : finitePositive(bitrates[dominantType] ?? 0),
    sampleRateHz: wideband ? 16_000 : 8_000,
    channels: 1,
    channelLayout: "Mono",
    bitsPerSample: null,
    metadataSignals: [],
    notes: [
      `Duration is estimated from ${frames} frames inside an ${MAX_AMR_FRAME_WINDOW_BYTES.toLocaleString("en-US")}-byte bounded window.`,
    ],
    inspectedBytes: signatureBytes.byteLength + frameWindow.byteLength,
    maximumInspectionBytes: MAX_AMR_INSPECTION_BYTES,
  };
}

interface IsoBox {
  type: string;
  start: number;
  dataStart: number;
  end: number;
}

interface IsoTrack {
  trackId: number | null;
  handler: string | null;
  codec: string | null;
  sampleRateHz: number | null;
  channels: number | null;
  bitsPerSample: number | null;
  timescale: number | null;
  durationUnits: number | null;
  movieDurationUnits: number | null;
  encodedBytes: number | null;
  sampleCount: number | null;
  width: number | null;
  height: number | null;
  mediaLanguageWord?: number | null;
  extendedLanguageBox?: IsoBox | null;
  multipleMediaBoxes?: boolean;
  subtitleHandler?: boolean;
  subtitleEntry?: SourceStreamInspection["isoSubtitleSampleEntry"] | null;
  movieTrack?: boolean;
  directTrackId?: number | null;
  referenceBox?: IsoBox | null;
  chapterTextEntry?: boolean;
  textHandler?: boolean;
  matrixOffset?: number | null;
  visualEntry?: IsoBox | null;
  m4vConfig?: Uint8Array<ArrayBuffer>;
}

const ISO_SUBTITLE_LABELS = {
  tx3g: "MPEG-4 Timed Text subtitle (tx3g)",
  wvtt: "ISO-BMFF WebVTT subtitle (wvtt)",
  stpp: "ISO-BMFF XML subtitle (stpp)",
} as const;
type IsoChildScope = "movie" | "track" | "media" | "media-info" | "sample-table";
const ISO_VISUAL_ENTRIES = new Set(["avc1", "avc3", "hvc1", "hev1", "av01", "vp08", "vp09", "mp4v", "m2v1", "m2v2", "s263"]);
const ISO_PRESENTATION_BOXES = 24;

function declaredIsoRotation(matrix: DataView): IsoVideoPresentation["rotation"] {
  // QuickTime matrix order a,b,u,c,d,v,x,y,w. Accept exact rotations only;
  // x/y can translate the rotated image back into the viewport.
  const [a, b, u, c, d, v, x, y, w] = Array.from({ length: 9 }, (_, index) => matrix.getInt32(index * 4));
  if (w === 0 && !a && !b && !u && !c && !d && !v && !x && !y) return;
  if (u !== 0 || v !== 0 || w !== 0x4000_0000) return "other";
  const unit = 0x1_0000;
  if (a === unit && d === unit && !b && !c) return x || y ? "other" : undefined;
  if (a === -unit && d === -unit && !b && !c) return 180;
  if (!a && !d && b === -unit && c === unit) return 90;
  if (!a && !d && b === unit && c === -unit) return 270;
  return "other";
}

// Apple QuickTime File Format, "Language code values": only the documented
// Script Manager codes, indexed by their on-disk value (0–94 and 128–138).
const QUICKTIME_LANGUAGE_TAGS = (
  "en fr de it nl sv es da pt no " + // 0
  "he ja ar fi el is mt tr hr zh-Hant " +
  "ur hi th ko lt pl hu et lv se " +
  "fo fa ru zh-Hans nl ga sq ro cs sk " +
  "sl yi sr mk bg uk be uz kk az " +
  "az-Arab hy ka ro ky tg tk mn mn-Cyrl ps " +
  "ku ks sd bo ne sa mr bn as gu " +
  "pa or ml kn ta te si my km lo " +
  "vi id tl ms-Latn ms-Arab am - om so sw " +
  "rw rn ny mg eo"
).split(" ");
const QUICKTIME_HIGH_LANGUAGE_TAGS = "cy eu ca la qu gn ay tt ug dz jv-Latn".split(" ");

function decodeMediaLanguage(raw: number | null | undefined, quickTime: boolean): string | null {
  if (raw == null) return null;
  if (quickTime && raw < 0x400) {
    const tag = raw < 128 ? QUICKTIME_LANGUAGE_TAGS[raw] : QUICKTIME_HIGH_LANGUAGE_TAGS[raw - 128];
    return tag && tag !== "-" ? tag : null;
  }
  if (raw & 0x8000) return null;
  const letters = [(raw >> 10) & 31, (raw >> 5) & 31, raw & 31];
  if (letters.some((letter) => letter < 1 || letter > 26)) return null;
  return declaredLanguageTag(String.fromCharCode(...letters.map((letter) => letter + 0x60)));
}

function safeUint64Be(view: DataView, offset: number): number | null {
  if (offset + 8 > view.byteLength) return null;
  const value = view.getBigUint64(offset, false);
  return value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : null;
}

function isoCodec(code: string): string {
  return (
    {
      mp4a: "AAC",
      alac: "ALAC",
      samr: "AMR-NB",
      sawb: "AMR-WB",
      Opus: "Opus",
      fLaC: "FLAC",
      lpcm: "Linear PCM",
      sowt: "PCM (little-endian)",
      twos: "PCM (big-endian)",
      ".mp3": "MP3",
      avc1: "H.264/AVC",
      avc3: "H.264/AVC",
      hvc1: "HEVC/H.265",
      hev1: "HEVC/H.265",
      av01: "AV1",
      vp08: "VP8",
      vp09: "VP9",
      mp4v: "MPEG-4 Part 2",
      m2v1: "MPEG-2 Video",
      m2v2: "MPEG-2 Video",
      s263: "H.263",
    } as Record<string, string>
  )[code] ?? `ISO sample entry ${code}`;
}

function isoEsdsObjectType(view: DataView, capture?: (bytes: Uint8Array<ArrayBuffer>) => void): number | null {
  const descriptor = (offset: number) => {
    if (offset >= view.byteLength) return null;
    const tag = view.getUint8(offset);
    let cursor = offset + 1;
    let length = 0;
    for (let index = 0; index < 4; index += 1) {
      if (cursor >= view.byteLength) return null;
      const value = view.getUint8(cursor++);
      length = length * 128 + (value & 0x7f);
      if ((value & 0x80) === 0) {
        return cursor + length <= view.byteLength
          ? { tag, dataStart: cursor, end: cursor + length }
          : null;
      }
    }
    return null;
  };
  const es = descriptor(4);
  if (!es || es.tag !== 0x03 || es.dataStart + 3 > es.end) return null;
  let cursor = es.dataStart + 3;
  const flags = view.getUint8(es.dataStart + 2);
  if ((flags & 0x80) !== 0) cursor += 2;
  if ((flags & 0x40) !== 0) {
    if (cursor >= es.end) return null;
    cursor += 1 + view.getUint8(cursor);
  }
  if ((flags & 0x20) !== 0) cursor += 2;
  const decoder = descriptor(cursor);
  if (capture && decoder?.tag === 0x04 && decoder.end <= es.end &&
      decoder.dataStart + 13 < decoder.end && view.getUint8(decoder.dataStart) === 0x20 &&
      view.getUint8(decoder.dataStart + 1) >>> 2 === 4) {
    const specific = descriptor(decoder.dataStart + 13);
    if (specific?.tag === 0x05 && specific.end <= decoder.end &&
        specific.end - specific.dataStart <= 4096) {
      capture(new Uint8Array(view.buffer, view.byteOffset + specific.dataStart,
        specific.end - specific.dataStart).slice());
    }
  }
  return decoder && decoder.tag === 0x04 && decoder.dataStart < decoder.end
    ? view.getUint8(decoder.dataStart)
    : null;
}

// Keep codec bytes within the conversion worker, never in the UI preview.
export async function readIsoM4vConfiguration(file: Blob): Promise<Uint8Array<ArrayBuffer> | undefined> {
  let config: Uint8Array<ArrayBuffer> | undefined;
  await inspectIsoBmff(file, bytes => { config = bytes; });
  return config;
}

async function inspectIsoBmff(file: Blob, captureM4v?: (bytes: Uint8Array<ArrayBuffer>) => void): Promise<AudioSourceInspection> {
  let inspectedBytes = 0;
  let boxCount = 0;
  const read = async (offset: number, length: number): Promise<DataView> => {
    if (
      offset < 0 ||
      length < 0 ||
      offset + length > file.size ||
      inspectedBytes + length > MAX_ISO_BMFF_INSPECTION_BYTES
    ) {
      throw new Error("The ISO-BMFF structure exceeds the bounded inspection ceiling.");
    }
    const bytes = new Uint8Array(
      await file.slice(offset, offset + length).arrayBuffer(),
    );
    inspectedBytes += bytes.byteLength;
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  };
  const readBox = async (offset: number, parentEnd: number): Promise<IsoBox> => {
    if (offset + 8 > parentEnd) throw new Error("An ISO-BMFF box header is truncated.");
    boxCount += 1;
    if (boxCount > 1_024) {
      throw new Error("The ISO-BMFF box-count ceiling was exceeded.");
    }
    const header = await read(offset, 8);
    const size32 = header.getUint32(0, false);
    const type = ascii(header, 4, 4);
    let headerSize = 8;
    let size = size32;
    if (size32 === 1) {
      if (offset + 16 > parentEnd) throw new Error("An ISO-BMFF extended box header is truncated.");
      const extended = await read(offset + 8, 8);
      size = safeUint64Be(extended, 0) ?? 0;
      headerSize = 16;
    } else if (size32 === 0) {
      size = parentEnd - offset;
    }
    if (size < headerSize || offset + size > parentEnd) {
      throw new Error(`ISO-BMFF box ${type || "unknown"} has an invalid size.`);
    }
    return {
      type,
      start: offset,
      dataStart: offset + headerSize,
      end: offset + size,
    };
  };

  async function readVideoPresentation(track: IsoTrack): Promise<IsoVideoPresentation | undefined> {
    const facts: IsoVideoPresentation = {};
    if (track.matrixOffset != null && inspectedBytes + 36 <= MAX_ISO_BMFF_INSPECTION_BYTES) {
      const rotation = declaredIsoRotation(await read(track.matrixOffset, 36));
      if (rotation !== undefined) facts.rotation = rotation;
    }
    const entry = track.visualEntry;
    if (entry) {
      // Finish mandatory reads first. Never read codec config or profile data
      // just to display these optional container properties.
      let aspect: IsoBox | null | undefined, color: IsoBox | null | undefined;
      let offset = entry.dataStart + 78;
      try {
        for (let count = 0; offset < entry.end && count < ISO_PRESENTATION_BOXES; count += 1) {
          const child = await readBox(offset, entry.end);
          if (child.type === "pasp") aspect = aspect === undefined ? child : null;
          if (child.type === "colr") color = color === undefined ? child : null;
          offset = child.end;
        }
      } catch {
        // Invalid optional structure or exhausted global read budget cannot
        // invalidate mandatory stream facts or certify a partial declaration.
        offset = -1;
      }
      if (offset === entry.end) {
        if (aspect && aspect.end - aspect.dataStart === 8 && inspectedBytes + 8 <= MAX_ISO_BMFF_INSPECTION_BYTES) {
          const spacing = await read(aspect.dataStart, 8);
          const horizontal = spacing.getUint32(0), vertical = spacing.getUint32(4);
          if (horizontal && vertical) facts.pixelAspect = [horizontal, vertical];
        }
        const colorLength = color ? color.end - color.dataStart : 0;
        if (color && (colorLength === 10 || colorLength === 11) && inspectedBytes + colorLength <= MAX_ISO_BMFF_INSPECTION_BYTES) {
          const value = await read(color.dataStart, colorLength);
          const kind = ascii(value, 0, 4);
          if ((kind === "nclc" && colorLength === 10) ||
              (kind === "nclx" && colorLength === 11 && !(value.getUint8(10) & 0x7f))) {
            facts.color = { primaries: value.getUint16(4), transfer: value.getUint16(6), matrix: value.getUint16(8),
              ...(kind === "nclx" ? { range: value.getUint8(10) & 0x80 ? "full" : "limited" } as const : {}) };
          }
        }
      }
    }
    return Object.keys(facts).length ? facts : undefined;
  }

  const brands: string[] = [];
  const tracks: IsoTrack[] = [];
  const trexDefaults = new Map<number, { duration: number; size: number }>();
  const fragmentDurations = new Map<number, number>();
  const fragmentMediaBytes = new Map<number, number>();
  const metadataSignals = new Set<string>();
  let movieTimescale: number | null = null;
  let movieHeader: IsoBox | null = null;
  let movieCount = 0;
  let movieUserData: IsoBox | null | undefined;
  const parseMoof = async (moof: IsoBox): Promise<void> => {
    for (let offset = moof.dataStart; offset + 8 <= moof.end; ) {
      const child = await readBox(offset, moof.end);
      if (child.type === "traf") {
        let trackId: number | null = null;
        let defaultDuration: number | null = null;
        let defaultSize: number | null = null;
        for (let trafOffset = child.dataStart; trafOffset + 8 <= child.end; ) {
          const trafBox = await readBox(trafOffset, child.end);
          if (trafBox.type === "tfhd" && trafBox.end - trafBox.dataStart >= 8) {
            const length = Math.min(36, trafBox.end - trafBox.dataStart);
            const tfhd = await read(trafBox.dataStart, length);
            const flags = tfhd.getUint32(0, false) & 0x00ff_ffff;
            trackId = tfhd.getUint32(4, false);
            let cursor = 8;
            if ((flags & 0x000001) !== 0) cursor += 8;
            if ((flags & 0x000002) !== 0) cursor += 4;
            if ((flags & 0x000008) !== 0 && cursor + 4 <= tfhd.byteLength) {
              defaultDuration = tfhd.getUint32(cursor, false);
              cursor += 4;
            }
            if ((flags & 0x000010) !== 0 && cursor + 4 <= tfhd.byteLength) {
              defaultSize = tfhd.getUint32(cursor, false);
            }
          } else if (
            trafBox.type === "trun" &&
            trackId !== null &&
            trafBox.end - trafBox.dataStart >= 8
          ) {
            const payloadLength = trafBox.end - trafBox.dataStart;
            if (inspectedBytes + payloadLength <= MAX_ISO_BMFF_INSPECTION_BYTES) {
              const trun = await read(trafBox.dataStart, payloadLength);
              const flags = trun.getUint32(0, false) & 0x00ff_ffff;
              const sampleCount = trun.getUint32(4, false);
              let cursor = 8;
              if ((flags & 0x000001) !== 0) cursor += 4;
              if ((flags & 0x000004) !== 0) cursor += 4;
              const fieldsPerSample =
                ((flags & 0x000100) !== 0 ? 1 : 0) +
                ((flags & 0x000200) !== 0 ? 1 : 0) +
                ((flags & 0x000400) !== 0 ? 1 : 0) +
                ((flags & 0x000800) !== 0 ? 1 : 0);
              let duration = 0;
              let mediaBytes = 0;
              const inheritedDuration =
                defaultDuration ?? trexDefaults.get(trackId)?.duration ?? null;
              const inheritedSize =
                defaultSize ?? trexDefaults.get(trackId)?.size ?? null;
              if ((flags & 0x000100) === 0 && inheritedDuration !== null) {
                duration = inheritedDuration * sampleCount;
              }
              if ((flags & 0x000200) === 0 && inheritedSize !== null) {
                mediaBytes = inheritedSize * sampleCount;
              }
              if (fieldsPerSample > 0) {
                for (let sample = 0; sample < sampleCount; sample += 1) {
                  if (cursor + fieldsPerSample * 4 > trun.byteLength) {
                    duration = 0;
                    mediaBytes = 0;
                    break;
                  }
                  if ((flags & 0x000100) !== 0) {
                    duration += trun.getUint32(cursor, false);
                    cursor += 4;
                  }
                  if ((flags & 0x000200) !== 0) {
                    mediaBytes += trun.getUint32(cursor, false);
                    cursor += 4;
                  }
                  if ((flags & 0x000400) !== 0) cursor += 4;
                  if ((flags & 0x000800) !== 0) cursor += 4;
                }
              }
              if (duration > 0) {
                fragmentDurations.set(
                  trackId,
                  (fragmentDurations.get(trackId) ?? 0) + duration,
                );
              }
              if (mediaBytes > 0) {
                fragmentMediaBytes.set(
                  trackId,
                  (fragmentMediaBytes.get(trackId) ?? 0) + mediaBytes,
                );
              }
            }
          }
          trafOffset = trafBox.end;
        }
      }
      offset = child.end;
    }
  };
  const parseChildren = async (
    start: number,
    end: number,
    depth: number,
    track: IsoTrack | null,
    scope?: IsoChildScope,
  ): Promise<void> => {
    if (depth > 8) throw new Error("The ISO-BMFF nesting ceiling was exceeded.");
    let directMediaSeen = false;
    for (let offset = start; offset + 8 <= end; ) {
      const box = await readBox(offset, end);
      if (box.type === "trak") {
        const nextTrack: IsoTrack = {
          movieTrack: scope === "movie",
          trackId: null,
          handler: null,
          codec: null,
          sampleRateHz: null,
          channels: null,
          bitsPerSample: null,
          timescale: null,
          durationUnits: null,
          movieDurationUnits: null,
          encodedBytes: null,
          sampleCount: null,
          width: null,
          height: null,
        };
        await parseChildren(box.dataStart, box.end, depth + 1, nextTrack, "track");
        tracks.push(nextTrack);
      } else if (["moov", "mdia", "minf", "stbl", "mvex"].includes(box.type)) {
        const directMedia = Boolean(track && box.type === "mdia" && scope === "track");
        if (directMedia && track) {
          if (directMediaSeen) track.multipleMediaBoxes = true;
          directMediaSeen = true;
        }
        if (depth === 0 && box.type === "moov") movieCount++;
        const nextScope = depth === 0 && box.type === "moov" ? "movie"
          : directMedia ? "media"
          : box.type === "minf" && scope === "media" ? "media-info"
          : box.type === "stbl" && scope === "media-info" ? "sample-table"
          : undefined;
        await parseChildren(box.dataStart, box.end, depth + 1, track, nextScope);
      } else if (box.type === "moof") {
        await parseMoof(box);
      } else if (box.type === "ftyp" && box.end - box.dataStart >= 4) {
        const brand = await read(box.dataStart, 4);
        brands.push(ascii(brand, 0, 4));
      } else if (box.type === "mvhd") {
        movieHeader = box;
      } else if (box.type === "tref" && track?.movieTrack && scope === "track") {
        track.referenceBox = track.referenceBox === undefined ? box : null;
      } else if (box.type === "tkhd" && track) {
        const length = Math.min(32, box.end - box.dataStart);
        let version = -1;
        if (length >= 20) {
          const tkhd = await read(box.dataStart, length);
          version = tkhd.getUint8(0);
          if (version === 1) {
            track.trackId = length >= 24 ? tkhd.getUint32(20, false) : null;
            track.movieDurationUnits = null;
          } else {
            track.trackId = tkhd.getUint32(12, false);
            track.movieDurationUnits = length >= 24 ? tkhd.getUint32(20, false) : null;
          }
        }
        if (scope === "track") {
          track.directTrackId = track.directTrackId === undefined && (version === 0 || version === 1)
            ? track.trackId : null;
          const matrix = version === 0 ? 40 : version === 1 ? 52 : null;
          track.matrixOffset = track.matrixOffset === undefined && matrix !== null &&
            box.dataStart + matrix + 44 <= box.end ? box.dataStart + matrix : null;
        }
      } else if (box.type === "trex" && box.end - box.dataStart >= 20) {
        const trex = await read(box.dataStart, 20);
        trexDefaults.set(trex.getUint32(4, false), {
          duration: trex.getUint32(12, false),
          size: trex.getUint32(16, false),
        });
      } else if (box.type === "hdlr" && track && box.end - box.dataStart >= 12) {
        const handler = await read(box.dataStart, 12);
        const handlerType = ascii(handler, 8, 4);
        if (["soun", "vide"].includes(handlerType)) track.handler = handlerType;
        if (scope === "media") {
          // Generic QuickTime 'text' alone is not a subtitle witness; chapter
          // tracks also use it. The specific stsd entry is required below.
          track.subtitleHandler = track.subtitleHandler === undefined && ["text", "subt", "sbtl"].includes(handlerType);
          track.textHandler = track.textHandler === undefined && handlerType === "text";
        }
      } else if (box.type === "mdhd" && track) {
        const length = Math.min(36, box.end - box.dataStart);
        const firstMediaHeader = scope === "media" && track.mediaLanguageWord === undefined;
        if (scope === "media") track.mediaLanguageWord = null;
        if (length >= 24) {
          const mdhd = await read(box.dataStart, length);
          const version = mdhd.getUint8(0);
          if (version === 0 && length >= 24) {
            track.timescale = mdhd.getUint32(12, false);
            track.durationUnits = mdhd.getUint32(16, false);
            if (firstMediaHeader) track.mediaLanguageWord = mdhd.getUint16(20, false);
          } else if (version === 1 && length >= 32) {
            track.timescale = mdhd.getUint32(20, false);
            track.durationUnits = safeUint64Be(mdhd, 24);
            if (firstMediaHeader && length >= 36) {
              track.mediaLanguageWord = mdhd.getUint16(32, false);
            }
          }
        }
      } else if (box.type === "elng" && track && scope === "media") {
        // Retain only one location, then resolve it after mandatory header reads.
        track.extendedLanguageBox = track.extendedLanguageBox === undefined ? box : null;
      } else if (box.type === "stsd" && track) {
        const firstSubtitleDescription = scope === "sample-table" && track.subtitleEntry === undefined;
        const firstVisualDescription = scope === "sample-table" && track.visualEntry === undefined;
        if (scope === "sample-table") track.subtitleEntry = null;
        if (scope === "sample-table") track.chapterTextEntry = false;
        if (scope === "sample-table") track.visualEntry = null;
        if (box.end - box.dataStart < 16) { offset = box.end; continue; }
        const stsd = await read(box.dataStart, 8);
        const entryCount = stsd.getUint32(4, false);
        if (entryCount > 0) {
          const entry = await readBox(box.dataStart + 8, box.end);
          const available = entry.end - entry.dataStart;
          if (firstSubtitleDescription && entryCount === 1 && entry.end === box.end && available >= 8 && entry.type === "text")
            track.chapterTextEntry = true;
          if (firstVisualDescription && entryCount === 1 && entry.end === box.end && available >= 78 && ISO_VISUAL_ENTRIES.has(entry.type)) {
            track.visualEntry = entry;
          }
          if (firstSubtitleDescription && entryCount === 1 && entry.end === box.end &&
              available >= 8 && Object.hasOwn(ISO_SUBTITLE_LABELS, entry.type)) {
            track.subtitleEntry = entry.type as keyof typeof ISO_SUBTITLE_LABELS;
          }
          if (track.handler === "soun" && available >= 28) {
            const audio = await read(entry.dataStart, 28);
            track.codec = entry.type;
            track.channels = audio.getUint16(16, false);
            const declaredBits = audio.getUint16(18, false);
            track.sampleRateHz = audio.getUint32(24, false) >>> 16;
            if (["alac", "lpcm", "sowt", "twos"].includes(entry.type)) {
              track.bitsPerSample = declaredBits || null;
            }
            const audioEntryVersion = audio.getUint16(8, false);
            const audioHeaderBytes =
              audioEntryVersion === 1 ? 44 : audioEntryVersion === 2 ? 64 : 28;
            if (entry.type === "mp4a" && available >= audioHeaderBytes + 8) {
              for (
                let childOffset = entry.dataStart + audioHeaderBytes;
                childOffset + 8 <= entry.end;
              ) {
                const child = await readBox(childOffset, entry.end);
                if (child.type === "esds") {
                  const payload = await read(
                    child.dataStart,
                    child.end - child.dataStart,
                  );
                  const objectType = isoEsdsObjectType(payload);
                  if (objectType === 0x69 || objectType === 0x6b) {
                    track.codec = ".mp3";
                  }
                  break;
                }
                childOffset = child.end;
              }
            }
          } else if (track.handler === "vide" && available >= 28) {
            const video = await read(entry.dataStart, 28);
            track.codec = entry.type;
            track.width = finitePositive(video.getUint16(24, false));
            track.height = finitePositive(video.getUint16(26, false));
            if (entry.type === "mp4v" && available >= 86) {
              for (
                let childOffset = entry.dataStart + 78;
                childOffset + 8 <= entry.end;
              ) {
                const child = await readBox(childOffset, entry.end);
                if (child.type === "esds") {
                  const payload = await read(
                    child.dataStart,
                    child.end - child.dataStart,
                  );
                  const objectType = isoEsdsObjectType(payload, captureM4v && track.visualEntry === entry
                    ? bytes => { track.m4vConfig = bytes; } : undefined);
                  if (objectType !== null && objectType >= 0x60 && objectType <= 0x65) {
                    track.codec = "m2v1";
                  }
                  break;
                }
                childOffset = child.end;
              }
            }
          }
        }
      } else if (box.type === "stsz" && track && box.end - box.dataStart >= 12) {
        const fixed = await read(box.dataStart, 12);
        const sampleSize = fixed.getUint32(4, false);
        const sampleCount = fixed.getUint32(8, false);
        track.sampleCount = sampleCount || null;
        if (sampleSize > 0) {
          track.encodedBytes = sampleSize * sampleCount;
        } else if (sampleCount > 0) {
          const tableBytes = sampleCount * 4;
          if (
            12 + tableBytes <= box.end - box.dataStart &&
            inspectedBytes + tableBytes <= MAX_ISO_BMFF_INSPECTION_BYTES
          ) {
            const sizes = await read(box.dataStart + 12, tableBytes);
            let total = 0;
            for (let index = 0; index < sampleCount; index += 1) {
              total += sizes.getUint32(index * 4, false);
            }
            track.encodedBytes = total || null;
          }
        }
      } else if (box.type === "udta") {
        if (scope === "movie") movieUserData = movieUserData === undefined ? box : null;
        metadataSignals.add("User metadata box");
      } else if (box.type === "meta") {
        metadataSignals.add("Metadata box");
      }
      if (box.end <= offset) throw new Error("ISO-BMFF box traversal did not advance.");
      offset = box.end;
    }
  };

  await parseChildren(0, file.size, 0, null);
  const majorBrand = brands[0];
  if (!majorBrand) throw new Error("The selected file has no ISO-BMFF ftyp box.");
  if (captureM4v) {
    const video = tracks.find(track => track.handler === "vide");
    if (movieCount !== 1 || !video?.movieTrack || video.multipleMediaBoxes ||
        video.visualEntry?.type !== "mp4v" || video.codec !== "mp4v") {
      throw new Error("M4V extraction requires one unambiguous MPEG-4 Part 2 description for the first video track.");
    }
    if (video.m4vConfig) captureM4v(video.m4vConfig);
  }
  const containsVideo = tracks.some((track) => track.handler === "vide");
  const resolvedMovieHeader = movieHeader as IsoBox | null;
  if (containsVideo && resolvedMovieHeader) {
    const length = Math.min(
      24,
      resolvedMovieHeader.end - resolvedMovieHeader.dataStart,
    );
    if (length >= 16) {
      const mvhd = await read(resolvedMovieHeader.dataStart, length);
      movieTimescale = mvhd.getUint8(0) === 1
        ? length >= 24
          ? mvhd.getUint32(20, false)
          : null
        : mvhd.getUint32(12, false);
    }
  }
  const streams: SourceStreamInspection[] = [];
  const presentationTracks: IsoTrack[] = [];
  for (const track of tracks) {
    const subtitle = !track.multipleMediaBoxes && track.subtitleHandler && track.subtitleEntry;
    const mediaType = track.handler === "soun" ? "audio" : track.handler === "vide" ? "video" : subtitle ? "subtitle" : null;
    const codec = mediaType === "subtitle" && subtitle ? ISO_SUBTITLE_LABELS[subtitle] : track.codec && isoCodec(track.codec);
    if (!mediaType || !codec) continue;
    if (mediaType === "audio" && (!track.sampleRateHz || !track.channels)) continue;
    if (mediaType === "video" && (!track.width || !track.height)) continue;

    let languageTag: string | null | undefined;
    if (!track.multipleMediaBoxes) {
      const extended = track.extendedLanguageBox;
      if (extended === undefined) {
        languageTag = decodeMediaLanguage(track.mediaLanguageWord, majorBrand === "qt  ");
      } else if (extended) {
        const length = extended.end - extended.dataStart;
        if (length >= 6 && length <= 4 + MAX_TRACK_LANGUAGE_BYTES + 1 &&
            inspectedBytes + length <= MAX_ISO_BMFF_INSPECTION_BYTES) {
          const elng = await read(extended.dataStart, length);
          if (elng.getUint32(0, false) === 0 && elng.getUint8(length - 1) === 0) {
            languageTag = declaredLanguageTag(ascii(elng, 4, length - 5));
          }
        }
      }
    }

    const durationUnits =
      track.durationUnits ||
      (track.trackId === null
        ? null
        : fragmentDurations.get(track.trackId) ?? null);
    const mediaDurationSeconds =
      track.timescale && durationUnits
        ? finitePositive(durationUnits / track.timescale)
        : null;
    const durationSeconds =
      containsVideo && movieTimescale && track.movieDurationUnits
        ? finitePositive(track.movieDurationUnits / movieTimescale)
        : mediaDurationSeconds;
    const encodedBytes =
      track.encodedBytes ??
      (track.trackId === null
        ? null
        : fragmentMediaBytes.get(track.trackId) ?? null);
    const encodedBitrate =
      mediaDurationSeconds && encodedBytes
        ? finitePositive(Math.round((encodedBytes * 8) / mediaDurationSeconds))
        : null;
    const fixedMonoCodec = track.codec === "samr" || track.codec === "sawb";
    const resolvedChannels = fixedMonoCodec ? 1 : track.channels;
    const resolvedSampleRate =
      track.codec === "samr"
        ? 8_000
        : track.codec === "sawb"
          ? 16_000
          : track.sampleRateHz;
    const averageAmrFrameBytes =
      fixedMonoCodec && encodedBytes && track.sampleCount
        ? encodedBytes / track.sampleCount
        : null;
    const amrModeIndex = averageAmrFrameBytes
      ? (track.codec === "sawb" ? AMR_WB_FRAME_BYTES : AMR_NB_FRAME_BYTES)
          .findIndex((bytes) => bytes === averageAmrFrameBytes)
      : -1;
    const amrModeBitrate =
      amrModeIndex >= 0
        ? (track.codec === "sawb" ? AMR_WB_BITRATES : AMR_NB_BITRATES)[
            amrModeIndex
          ]
        : null;
    presentationTracks.push(track);
    streams.push({
      mediaType,
      codec,
      ...(track.trackId ? { isoTrackId: track.trackId } : {}),
      ...(mediaType === "subtitle" && subtitle ? { isoSubtitleSampleEntry: subtitle } : {}),
      ...(languageTag ? { languageTag } : {}),
      durationSeconds,
      bitrateBps: finitePositive(amrModeBitrate ?? 0) ?? encodedBitrate,
      sampleRateHz: mediaType === "audio" ? resolvedSampleRate : null,
      channels: mediaType === "audio" ? resolvedChannels : null,
      channelLayout: mediaType === "audio" ? channelLayout(resolvedChannels) : null,
      bitsPerSample: mediaType === "audio" ? track.bitsPerSample : null,
      width: mediaType === "video" ? track.width : null,
      height: mediaType === "video" ? track.height : null,
      frameRate:
        mediaType === "video" && durationSeconds && track.sampleCount
          ? finitePositive(track.sampleCount / durationSeconds)
          : null,
    });
  }
  for (const [index, stream] of streams.entries()) {
    // index is the filtered stream position, not the source trak position.
    if (stream.mediaType !== "video") continue;
    const track = presentationTracks[index];
    if (track.multipleMediaBoxes) continue;
    const facts = await readVideoPresentation(track);
    if (facts) stream.isoVideoPresentation = facts;
  }
  addTrackLanguageSummary(metadataSignals, streams);
  // Optional reads come last: user metadata must not displace the media
  // inventory or presentation fields from the shared 64 KiB / 1024-box cap.
  const inspectChapters = async (): Promise<MediaSourceInspection["chapters"]> => {
    if (movieCount !== 1) return;
    let remaining = 24;
    const child = async (parent: IsoBox, type: string) => {
      let match: IsoBox | undefined;
      for (let offset = parent.dataStart; offset < parent.end;) {
        if (remaining-- <= 0 || boxCount >= 1024 || offset + 8 > parent.end) return;
        const box = await readBox(offset, parent.end);
        if (box.type === type) {
          if (match) return;
          match = box;
        }
        offset = box.end;
      }
      return match;
    };
    if (movieUserData) {
      const list = await child(movieUserData, "chpl");
      if (list && list.end - list.dataStart >= 5) {
        const flags = (await read(list.dataStart, 4)).getUint32(0);
        if (flags !== 0 && flags !== 0x01000000) return;
        let offset = list.dataStart + (flags ? 8 : 4);
        if (offset >= list.end) return;
        const entries = (await read(offset++, 1)).getUint8(0);
        // Validate entry framing and increasing chapter starts. Skip each
        // title by its byte length, never decode or transfer the strings.
        if (entries && entries <= 32) {
          let previous: bigint | undefined;
          for (let i = 0; i < entries; i++) {
            if (offset + 9 > list.end) return;
            const entry = await read(offset, 9);
            const start = entry.getBigUint64(0);
            if (previous !== undefined && start <= previous) return;
            previous = start;
            offset += 9 + entry.getUint8(8);
          }
          if (offset === list.end) return { kind: "iso-list", entries };
          return;
        }
      }
    }
    // QuickTime chapter tracks use ordinary text, not a subtitle sample
    // entry. Only accept an explicit, unambiguous link from a media track.
    for (const source of tracks) {
      if (!source.referenceBox || !source.handler || source.multipleMediaBoxes ||
          !source.directTrackId || source.directTrackId !== source.trackId) continue;
      const link = await child(source.referenceBox, "chap");
      if (!link || link.end - link.dataStart !== 4) continue;
      const id = (await read(link.dataStart, 4)).getUint32(0);
      if (!id || id === source.trackId) continue;
      const targets = tracks.filter(t => t.trackId === id);
      const target = targets[0];
      if (targets.length === 1 && target.directTrackId === id && target.movieTrack && !target.multipleMediaBoxes &&
          target.textHandler && target.chapterTextEntry && !target.handler) return { kind: "iso-track" };
    }
  };
  const chapters = await inspectChapters().catch(() => undefined);
  if (chapters) metadataSignals.add(chapters.kind === "iso-list" ? `Chapter list (${chapters.entries})` : "Chapter track");
  const primary = streams.find((stream) => stream.mediaType === "video") ??
    streams.find((stream) => stream.mediaType === "audio");
  if (!primary) {
    throw new Error("The bounded ISO-BMFF scan did not find a complete audio or video track.");
  }
  const container = majorBrand.toLowerCase().startsWith("3g")
    ? "3GP / ISO-BMFF"
    : majorBrand.trim().toLowerCase() === "m4a"
      ? "M4A / ISO-BMFF"
      : majorBrand.trim().toLowerCase() === "qt"
        ? "QuickTime / MOV"
        : "MPEG-4 / ISO-BMFF";
  return {
    mediaType: primary.mediaType as "audio" | "video",
    container,
    codec: primary.codec,
    durationSeconds: primary.durationSeconds,
    bitrateBps:
      primary.bitrateBps ??
      (primary.durationSeconds
        ? finitePositive(Math.round((file.size * 8) / primary.durationSeconds))
        : null),
    sampleRateHz: primary.sampleRateHz,
    channels: primary.channels,
    channelLayout: primary.channelLayout,
    bitsPerSample: primary.bitsPerSample,
    width: primary.width,
    height: primary.height,
    frameRate: primary.frameRate,
    streams,
    ...(chapters ? { chapters } : {}),
    metadataSignals: [...metadataSignals],
    notes: [
      streams.some((stream) => /^AMR-/.test(stream.codec) && stream.bitrateBps)
        ? "Bitrate is the AMR codec mode identified from bounded sample-size metadata."
        : streams.some((stream) => stream.bitrateBps)
          ? "Bitrate is calculated from encoded sample bytes and media duration."
        : "Bitrate is the average ISO-BMFF file bitrate, including container metadata.",
    ],
    inspectedBytes,
    maximumInspectionBytes: MAX_ISO_BMFF_INSPECTION_BYTES,
  };
}

interface EbmlVint {
  length: number;
  value: number | null;
}

interface MatroskaTrack {
  number?: number | null;
  codecDelayNs?: number | null;
  type: number | null;
  codecId: string | null;
  defaultDurationNs: number | null;
  sampleRateHz: number | null;
  outputSampleRateHz: number | null;
  channels: number | null;
  bitsPerSample: number | null;
  width: number | null;
  height: number | null;
  legacyLanguage?: string | null;
  extendedLanguage?: string | null;
  videoHeader?: { start: number; end: number } | null;
}

export function ebmlVint(
  bytes: Uint8Array,
  offset: number,
  stripMarker: boolean,
  trackNumber = false,
): EbmlVint | null {
  if (offset >= bytes.byteLength || bytes[offset] === 0) return null;
  let marker = 0x80;
  let length = 1;
  while (length <= 8 && (bytes[offset] & marker) === 0) {
    marker >>>= 1;
    length += 1;
  }
  if (length > 8 || offset + length > bytes.byteLength) return null;
  let value = stripMarker ? bytes[offset] & (marker - 1) : bytes[offset];
  let unknown = stripMarker && value === marker - 1;
  for (let index = 1; index < length; index += 1) {
    value = value * 256 + bytes[offset + index];
    unknown = unknown && bytes[offset + index] === 0xff;
    if (!Number.isSafeInteger(value)) return { length, value: null };
  }
  return { length, value: unknown && !trackNumber ? null : value };
}

// The current MKV ISO copy builds use a 2 MiB stream-info probe. Even
// seven pictures were insufficient in the measured high-rate case. Only
// investigate large opening blocks; ordinary inputs get no new disk I/O.
// Never treat a cluster size, audio, padding or an attachment as video.
async function inspectAvcStartup(
  prefix: Uint8Array, cluster: { start: number; end: number }, track: number,
  read: (start: number, end: number) => Promise<Uint8Array | undefined>,
): Promise<SourceStreamInspection["avcStartup"]> {
  const budget = 2 * 1024 * 1024;
  if (cluster.end - cluster.start <= budget) return;
  const length = ebmlVint(prefix, cluster.start + 4, true);
  if (length?.value == null) return;
  let at = cluster.start + 4 + length.length;
  let blocks = 0, payloadBytes = 0;
  // One header is <=4 ID + 8 length + 8 track + 3 timestamp/flag bytes.
  // No more than 24 small reads, charged against the shared 64 KiB limit.
  for (let i = 0; i < 24 && at < cluster.end; i++) {
    const stop = Math.min(cluster.end, at + 23);
    if (blocks === 0 && stop > prefix.length) return;
    const header = await read(at, stop);
    if (!header) return;
    const id = ebmlVint(header, 0, false);
    if (!id?.value || id.length > 4) return;
    const size = ebmlVint(header, id.length, true);
    if (size?.value == null) return;
    const body = id.length + size.length;
    if (body + size.value > cluster.end - at) return;
    at += body + size.value;
    if (id.value === 0xa0) return; // BlockGroup: no inference across an unexamined block.
    if (id.value !== 0xa3) continue;
    const number = ebmlVint(header, body, true, true);
    if (!number?.value || size.value <= number.length + 3) return;
    if (number.value !== track) continue;
    const flags = header[body + number.length + 2];
    if (flags & 0x06) return; // Lacing: a block can represent several frames.
    payloadBytes += size.value - number.length - 3;
    if (++blocks === 1 && payloadBytes < budget / 8) return;
    if (payloadBytes >= budget) return { blocks, payloadBytes };
    if (blocks === 7) return;
  }
}

function matroskaCodec(codecId: string): string {
  return (
    {
      "V_MPEG4/ISO/AVC": "H.264/AVC",
      "V_MPEGH/ISO/HEVC": "HEVC/H.265",
      V_VP8: "VP8",
      V_VP9: "VP9",
      V_AV1: "AV1",
      "V_MPEG4/ISO/ASP": "MPEG-4 Part 2",
      V_MPEG2: "MPEG-2 Video",
      A_AAC: "AAC",
      A_OPUS: "Opus",
      A_VORBIS: "Vorbis",
      "A_MPEG/L3": "MP3",
      A_FLAC: "FLAC",
      "A_PCM/INT/LIT": "PCM (little-endian)",
      "A_PCM/INT/BIG": "PCM (big-endian)",
      "S_TEXT/UTF8": "SubRip subtitle",
      S_TEXT: "Text subtitle",
      S_ASS: "ASS subtitle",
      S_SSA: "SSA subtitle",
      "S_TEXT/WEBVTT": "WebVTT subtitle",
    } as Record<string, string>
  )[codecId] ?? codecId;
}

type EbmlSpan = { start: number; end: number };
const DISPLAY_UNITS = ["pixels", "cm", "in", "ratio", "unknown"] as const;
const DISPLAY_FIELDS = new Set([0xb0, 0xba, 0x54aa, 0x54bb, 0x54cc, 0x54dd, 0x54b0, 0x54ba, 0x54b2, 0x55b0, 0x7670]);
const COLOR_FIELDS = new Set([0x55b1, 0x55b9, 0x55ba, 0x55bb]);
const PROJECTION_FIELDS = new Set([0x7671, 0x7672, 0x7673, 0x7674, 0x7675]);

function readMatroskaVideoPresentation(
  bytes: Uint8Array<ArrayBuffer>, view: DataView, video: EbmlSpan,
  integer: (start: number, length: number) => number | null, takeElement: () => boolean,
): MatroskaVideoPresentation | undefined {
  // These optional fields use only an already-read prefix. A malformed or
  // over-budget child never invalidates the mandatory stream summary.
  function fields(span: EbmlSpan, keys: ReadonlySet<number>) {
    const found = new Map<number, EbmlSpan | null>();
    for (let offset = span.start, count = 0; offset < span.end; count++) {
      if (count >= 32 || !takeElement()) return;
      const id = ebmlVint(bytes, offset, false);
      if (!id || id.length > 4 || id.value === null) return;
      const size = ebmlVint(bytes, offset + id.length, true);
      if (!size || size.value === null) return;
      const start = offset + id.length + size.length;
      if (start > span.end || size.value > span.end - start) return;
      const end = start + size.value;
      if (keys.has(id.value)) found.set(id.value, found.has(id.value) ? null : { start, end });
      offset = end;
    }
    return found;
  }
  function uint(selected: Map<number, EbmlSpan | null>, id: number, fallback: number | null = null) {
    if (!selected.has(id)) return fallback;
    const field = selected.get(id);
    return field ? integer(field.start, field.end - field.start) : null;
  }
  const selected = fields(video, DISPLAY_FIELDS);
  if (!selected) return;
  const facts: MatroskaVideoPresentation = {};
  const width = uint(selected, 0xb0), height = uint(selected, 0xba);
  const left = uint(selected, 0x54cc, 0), right = uint(selected, 0x54dd, 0);
  const top = uint(selected, 0x54bb, 0), bottom = uint(selected, 0x54aa, 0);
  const croppedWidth = width && left !== null && right !== null ? width - left - right : 0;
  const croppedHeight = height && top !== null && bottom !== null ? height - top - bottom : 0;
  if (croppedWidth > 0 && croppedHeight > 0) {
    if (croppedWidth !== width || croppedHeight !== height) facts.croppedSize = [croppedWidth, croppedHeight];
    const unitCode = uint(selected, 0x54b2, 0);
    if (unitCode !== null && unitCode < DISPLAY_UNITS.length && (selected.has(0x54b0) || selected.has(0x54ba))) {
      const unit = DISPLAY_UNITS[unitCode];
      const displayWidth = uint(selected, 0x54b0, unit === "pixels" ? croppedWidth : null);
      const displayHeight = uint(selected, 0x54ba, unit === "pixels" ? croppedHeight : null);
      if (displayWidth && displayHeight) facts.displaySize = { width: displayWidth, height: displayHeight, unit };
    }
  }

  const color = selected.get(0x55b0);
  const colors = color && fields(color, COLOR_FIELDS);
  if (colors) {
    const declared = (id: number) => {
      const value = uint(colors, id);
      return value !== null && value <= 255 && value !== 2 ? value : undefined;
    };
    const matrix = declared(0x55b1), transfer = declared(0x55ba), primaries = declared(0x55bb);
    const rangeCode = uint(colors, 0x55b9);
    const range = rangeCode === 1 ? "limited" : rangeCode === 2 ? "full" : rangeCode === 3 ? "color-dependent" : undefined;
    if (matrix !== undefined || transfer !== undefined || primaries !== undefined || range) {
      facts.color = { ...(matrix !== undefined ? { matrix } : {}), ...(transfer !== undefined ? { transfer } : {}),
        ...(primaries !== undefined ? { primaries } : {}), ...(range ? { range } : {}) };
    }
  }

  const projection = selected.get(0x7670);
  const pose = projection && fields(projection, PROJECTION_FIELDS);
  if (pose) {
    const kind = uint(pose, 0x7671, 0);
    if (kind === 1 || kind === 2 || kind === 3) facts.projection = (["equirectangular", "cubemap", "mesh"] as const)[kind - 1];
    if (kind === 0 && !pose.has(0x7672)) {
      const angle = (id: number, limit: number) => {
        if (!pose.has(id)) return 0;
        const field = pose.get(id);
        if (!field) return null;
        const length = field.end - field.start;
        const value = length === 4 ? view.getFloat32(field.start) : length === 8 ? view.getFloat64(field.start) : NaN;
        return Number.isFinite(value) && Math.abs(value) <= limit ? value : null;
      };
      const yaw = angle(0x7673, 180), pitch = angle(0x7674, 90), roll = angle(0x7675, 180);
      if (yaw !== null && pitch !== null && roll !== null) {
        if (yaw || pitch) facts.rotation = "other";
        else if (roll) facts.rotation = roll;
      }
    }
  }
  return Object.keys(facts).length ? facts : undefined;
}

// RFC 9559 §5.1.6.1. This is a declaration inventory, not a decoder.
// Only visit sibling headers, short media types and UIDs. In particular,
// do not request the contents of FileName, FileDescription or FileData.
// An incomplete section never becomes a partial or empty inventory.
export interface MatroskaAttachment {
  kind: "PNG" | "JPEG" | "font" | "other";
  bytes: number;
}

async function inspectAttachedFiles(
  span: EbmlSpan,
  read: (start: number, end: number) => Promise<Uint8Array | undefined>,
): Promise<MatroskaAttachment[] | undefined> {
  const attachments: MatroskaAttachment[] = [];
  const seen = new Set<bigint>();
  let elements = 0;
  // At most 64 headers (2–12 bytes each), 8 UIDs and 8 media types.
  // All attachment fields use a two-byte ID. Fetch that and the first
  // size byte together. Only a one-byte global (Void or CRC) can be shorter.
  async function header(start: number, end: number) {
    if (++elements > 64 || end - start < 2) return;
    const first = await read(start, Math.min(start + 3, end));
    if (!first?.[0]) return;
    const width = Math.clz32(first[0]) - 23;
    if (width > 2 || width >= first.length) return;
    const bytes = new Uint8Array(12);
    bytes.set(first);
    if (!bytes[width]) return;
    const sizeWidth = Math.clz32(bytes[width]) - 23;
    const data = start + width + sizeWidth;
    if (data > end) return;
    if (data > start + first.length) {
      const rest = await read(start + first.length, data);
      if (!rest) return;
      bytes.set(rest, first.length);
    }
    const id = ebmlVint(bytes, 0, false)?.value;
    const size = ebmlVint(bytes, width, true)?.value;
    if (!id || size == null || size > end - data) return;
    return { id, data, end: data + size, size };
  }

  const global = (id: number) => id === 0xec || id === 0xbf; // Void, CRC-32
  for (let at = span.start; at < span.end;) {
    const item = await header(at, span.end);
    if (!item) return;
    at = item.end;
    if (global(item.id)) continue;
    if (item.id !== 0x61a7 || attachments.length >= 8) return;
    const fields = new Set<number>();
    let kind: MatroskaAttachment["kind"] | undefined, bytes = 0;
    for (let next = item.data; next < item.end;) {
      const field = await header(next, item.end);
      if (!field) return;
      next = field.end;
      const { id, size, data } = field;
      if (global(id)) continue;
      if (fields.has(id)) return;
      fields.add(id);
      if (id === 0x465c) bytes = size;
      if (id === 0x466e && size === 0) return;
      if (id === 0x46ae) {
        if (!size || size > 8) return;
        const uid = await read(data, field.end);
        if (!uid) return;
        let value = BigInt(0);
        for (const byte of uid) value = value * BigInt(256) + BigInt(byte);
        if (value === BigInt(0) || seen.has(value)) return;
        seen.add(value);
      }
      if (id === 0x4660) {
        if (!size || size > 64) return;
        let mime = "";
        for (let pos = data; pos < field.end; pos += 8) {
          const part = await read(pos, Math.min(pos + 8, field.end));
          if (!part) return;
          mime += String.fromCharCode(...part);
        }
        mime = mime.replace(/\0+$/u, "").toLowerCase();
        if (!/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(mime)) return;
        kind = mime === "image/png" ? "PNG" : mime === "image/jpeg" ? "JPEG"
          : /^(?:font\/|application\/(?:x-truetype-font|x-font-ttf|vnd\.ms-opentype)$)/.test(mime) ? "font" : "other";
      }
    }
    if (!kind || !bytes || !fields.has(0x466e) || !fields.has(0x46ae)) return;
    attachments.push({ kind, bytes });
  }
  return attachments.length ? attachments : undefined;
}

async function inspectMatroska(file: Blob): Promise<MediaSourceInspection> {
  let inspectedBytes = Math.min(file.size, MATROSKA_SCOUT_BYTES);
  if (inspectedBytes < 8) {
    throw new Error("The selected file does not contain a valid EBML header.");
  }
  let bytes = new Uint8Array(await file.slice(0, inspectedBytes).arrayBuffer());
  let view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let elementCount = 0;
  let docType: string | null = null;
  let timecodeScaleNs = 1_000_000;
  let durationUnits: number | null = null;
  const metadataSignals = new Set<string>();
  const tracks: MatroskaTrack[] = [];
  let segment: { start: number; end: number } | undefined;
  let firstCluster: { start: number; end: number | null } | undefined;
  let attachmentSpan: (EbmlSpan & { offset: number }) | null | undefined;
  let chapterKind: "matroska" | "matroska-index" | undefined;
  const seekHints = new Map<number, number | null>();

  const integer = (start: number, length: number): number | null => {
    if (length < 1 || length > 8 || start + length > bytes.byteLength) return null;
    let value = 0;
    for (let index = 0; index < length; index += 1) {
      value = value * 256 + bytes[start + index];
      if (!Number.isSafeInteger(value)) return null;
    }
    return value;
  };
  const float = (start: number, length: number): number | null => {
    if (start + length > bytes.byteLength) return null;
    if (length === 4) return finitePositive(view.getFloat32(start, false));
    if (length === 8) return finitePositive(view.getFloat64(start, false));
    return null;
  };
  const textValue = (start: number, length: number): string => {
    if (start + length > bytes.byteLength || length > 256) return "";
    let value = "";
    for (let index = 0; index < length; index += 1) {
      value += String.fromCharCode(bytes[start + index]);
    }
    return value.replace(/\0+$/u, "");
  };

  const inspectSeekHead = (start: number, end: number) => {
    const header = (at: number, bound: number) => {
      if (++elementCount > 1024) throw new Error("The EBML element-count ceiling was exceeded.");
      const id = ebmlVint(bytes, at, false);
      if (!id || id.length > 4 || id.value === null) return;
      const size = ebmlVint(bytes, at + id.length, true);
      if (!size || size.value === null) return;
      const data = at + id.length + size.length;
      if (data > bound || size.value > bound - data) return;
      return { id: id.value, data, end: data + size.value };
    };
    for (let at = start; at < end;) {
      const entry = header(at, end);
      if (!entry) return;
      at = entry.end;
      if (entry.id !== 0x4dbb) continue;
      let target: number | undefined, position: number | undefined, valid = true;
      for (let offset = entry.data; offset < entry.end;) {
        const field = header(offset, entry.end);
        if (!field) { valid = false; break; }
        offset = field.end;
        if (field.id === 0x53ab) {
          if (target !== undefined || field.end - field.data !== 4) { valid = false; break; }
          target = view.getUint32(field.data);
        } else if (field.id === 0x53ac) {
          const value = integer(field.data, field.end - field.data);
          if (position !== undefined || value === null) { valid = false; break; }
          position = value;
        }
      }
      if (!valid || target === undefined || position === undefined || !MATROSKA_METADATA_IDS.has(target)) continue;
      if (!seekHints.has(target)) seekHints.set(target, position);
      else if (seekHints.get(target) !== position) seekHints.set(target, null);
    }
  };

  const parseChildren = (
    start: number,
    end: number,
    depth: number,
    track: MatroskaTrack | null,
    languageScope?: "tracks" | "complete-track",
    directSegment = false,
  ): boolean => {
    if (depth > 7) throw new Error("The EBML nesting ceiling was exceeded.");
    let offset = start;
    let knownSizes = true;
    for (; offset < end; ) {
      elementCount += 1;
      if (elementCount > 1_024) {
        throw new Error("The EBML element-count ceiling was exceeded.");
      }
      const id = ebmlVint(bytes, offset, false);
      if (!id || id.length > 4 || id.value === null) break;
      const size = ebmlVint(bytes, offset + id.length, true);
      if (!size) break;
      if (size.value === null) knownSizes = false;
      const dataStart = offset + id.length + size.length;
      if (dataStart > end) break;
      const declaredEnd = size.value === null ? end : dataStart + size.value;
      const dataEnd = Math.min(declaredEnd, end);
      const complete = declaredEnd <= end;
      const elementId = id.value;

      if (directSegment && elementId === 0x1043a770 && size.value && segment && declaredEnd <= segment.end)
        chapterKind = "matroska";
      if (directSegment && elementId === 0x1941a469) {
        attachmentSpan = attachmentSpan === undefined && size.value !== null && segment &&
          size.value <= segment.end - dataStart ? { offset, start: dataStart, end: declaredEnd } : null;
        if (attachmentSpan) metadataSignals.add("Attachments");
      }
      if (elementId === 0x1f43b675) {
        if (directSegment) firstCluster = { start: offset, end: size.value === null ? null : declaredEnd };
        break;
      }
      if (elementId === 0xae) {
        const nextTrack: MatroskaTrack = {
          type: null,
          codecId: null,
          defaultDurationNs: null,
          sampleRateHz: null,
          outputSampleRateHz: null,
          channels: null,
          bitsPerSample: null,
          width: null,
          height: null,
        };
        const completeTrack = languageScope === "tracks" && complete && size.value !== null;
        const cleanEnd = parseChildren(
          dataStart, dataEnd, depth + 1, nextTrack, completeTrack ? "complete-track" : undefined,
        );
        if (!cleanEnd) {
          nextTrack.number = null;
          nextTrack.codecDelayNs = null;
          nextTrack.extendedLanguage = null;
          nextTrack.videoHeader = null;
        }
        tracks.push(nextTrack);
      } else if (
        [0x1a45dfa3, 0x18538067, 0x1549a966, 0x1654ae6b, 0xe0, 0xe1].includes(
          elementId,
        )
      ) {
        if (track && elementId === 0xe0 && languageScope === "complete-track") {
          track.videoHeader = track.videoHeader === undefined && complete && size.value !== null
            ? { start: dataStart, end: dataEnd } : null;
        }
        const isSegment = elementId === 0x18538067 && depth === 0 && segment === undefined;
        if (isSegment) {
          const extent = size.value === null ? file.size : declaredEnd;
          if (Number.isSafeInteger(extent) && extent <= file.size) segment = { start: dataStart, end: extent };
        }
        parseChildren(
          dataStart, dataEnd, depth + 1, track, elementId === 0x1654ae6b && directSegment ? "tracks" : undefined, isSegment && segment !== undefined,
        );
      } else if (complete) {
        const length = declaredEnd - dataStart;
        if (elementId === 0x4282) docType = textValue(dataStart, length);
        else if (elementId === 0x2ad7b1) {
          timecodeScaleNs = integer(dataStart, length) ?? timecodeScaleNs;
        } else if (elementId === 0x4489) durationUnits = float(dataStart, length);
        else if (elementId === 0x7ba9) metadataSignals.add("Title");
        else if (directSegment && elementId === 0x114d9b74) inspectSeekHead(dataStart, dataEnd);
        else if (directSegment && MATROSKA_METADATA_IDS.has(elementId) && (elementId !== 0x1043a770 || chapterKind))
          metadataSignals.add(MATROSKA_METADATA_IDS.get(elementId)!);
        else if (track) {
          if (languageScope === "complete-track" && elementId === 0xd7) {
            track.number = track.number === undefined && size.value !== null ? integer(dataStart, length) : null;
          } else if (languageScope === "complete-track" && (elementId === 0x22b59c || elementId === 0x22b59d)) {
            const field = elementId === 0x22b59c ? "legacyLanguage" : "extendedLanguage";
            track[field] = track[field] === undefined && size.value !== null && length <= MAX_TRACK_LANGUAGE_BYTES
              ? declaredLanguageTag(textValue(dataStart, length), field === "legacyLanguage")
              : null;
          } else if (languageScope === "complete-track" && elementId === 0x56aa) {
            track.codecDelayNs = track.codecDelayNs === undefined && size.value !== null ? integer(dataStart, length) : null;
          } else if (elementId === 0x83) track.type = integer(dataStart, length);
          else if (elementId === 0x86) track.codecId = textValue(dataStart, length);
          else if (elementId === 0x23e383) {
            track.defaultDurationNs = integer(dataStart, length);
          } else if (elementId === 0xb0) track.width = integer(dataStart, length);
          else if (elementId === 0xba) track.height = integer(dataStart, length);
          else if (elementId === 0xb5) track.sampleRateHz = float(dataStart, length);
          else if (elementId === 0x78b5) {
            track.outputSampleRateHz = float(dataStart, length);
          }
          else if (elementId === 0x9f) track.channels = integer(dataStart, length);
          else if (elementId === 0x6264) {
            track.bitsPerSample = integer(dataStart, length);
          }
        }
      }
      if (!complete || declaredEnd <= offset) break;
      offset = declaredEnd;
    }
    return offset === end && knownSizes;
  };

  const rootId = ebmlVint(bytes, 0, false);
  if (rootId?.value !== 0x1a45dfa3) {
    throw new Error("The selected file does not contain a valid EBML header.");
  }
  parseChildren(0, bytes.byteLength, 0, null);
  const prefixEnd = Math.min(file.size, MAX_MATROSKA_INSPECTION_BYTES - MATROSKA_SEEK_HEADER_BYTES * seekHints.size);
  const prefixSteps = seekHints.has(0x1941a469) && prefixEnd > 16384 ? [16384, prefixEnd] : [prefixEnd];
  for (const step of prefixSteps) {
    if (step <= inspectedBytes || (firstCluster && tracks.some(track => track.codecId && (track.type === 1 || track.type === 2)))) break;
    // Slow fallback only when the scout did not find the normal leading tracks
    // and first Cluster boundary. Do not re-read any part of the scout.
    const prefix = new Uint8Array(step);
    prefix.set(bytes);
    prefix.set(new Uint8Array(await file.slice(inspectedBytes, step).arrayBuffer()), inspectedBytes);
    bytes = prefix; view = new DataView(bytes.buffer); inspectedBytes = step;
    elementCount = 0; docType = null; timecodeScaleNs = 1_000_000; durationUnits = null;
    tracks.length = 0; metadataSignals.clear(); seekHints.clear(); segment = undefined; firstCluster = undefined; attachmentSpan = undefined;
    chapterKind = undefined;
    parseChildren(0, bytes.byteLength, 0, null);
  }
  // Only three optional top-level element types. Do not follow another
  // SeekHead. Treat the index as a hint, not proof.
  const indexedSegment = segment as { start: number; end: number } | undefined;
  const cluster = firstCluster as { start: number; end: number | null } | undefined;
  const readHintBytes = async (start: number, end: number) => {
    if (end <= bytes.byteLength) return bytes.subarray(start, end);
    const missingStart = Math.max(start, bytes.byteLength);
    const length = end - missingStart;
    if (length > MAX_MATROSKA_INSPECTION_BYTES - inspectedBytes) return;
    // Count requested bytes even if a nonstandard source returns a short read.
    inspectedBytes += length;
    const tail = new Uint8Array(await file.slice(missingStart, end).arrayBuffer());
    if (tail.byteLength !== length) return;
    if (start === missingStart) return tail;
    const span = new Uint8Array(end - start);
    span.set(bytes.subarray(start, missingStart)); span.set(tail, missingStart - start);
    return span;
  };
  if (indexedSegment && cluster?.end != null && cluster.end <= indexedSegment.end) {
    for (const [elementId, position] of seekHints) {
      const label = MATROSKA_METADATA_IDS.get(elementId)!;
      if (position === null || metadataSignals.has(label) || position > indexedSegment.end - indexedSegment.start - 5) continue;
      const offset = indexedSegment.start + position;
      if (offset < cluster.end) continue;
      const head = await readHintBytes(offset, offset + 5);
      if (!head || head[4] === 0) continue;
      const id = ebmlVint(head, 0, false);
      if (id?.length !== 4 || id.value !== elementId) continue;
      const sizeWidth = Math.clz32(head[4]) - 23;
      const sizeEnd = offset + 4 + sizeWidth;
      if (sizeEnd > indexedSegment.end) continue;
      const sizeBytes = sizeWidth === 1 ? head.subarray(4) : new Uint8Array(sizeWidth);
      if (sizeWidth > 1) {
        const rest = await readHintBytes(offset + 5, sizeEnd);
        if (!rest) continue;
        sizeBytes[0] = head[4]; sizeBytes.set(rest, 1);
      }
      const size = ebmlVint(sizeBytes, 0, true);
      if (!size?.value || size.value > indexedSegment.end - sizeEnd) continue;
      if (elementId === 0x1043a770) chapterKind = "matroska-index";
      if (elementId === 0x1941a469 && attachmentSpan === undefined)
        attachmentSpan = { offset, start: sizeEnd, end: sizeEnd + size.value };
      metadataSignals.add(`Indexed ${label.toLowerCase()} header`);
    }
  }
  const resolvedDocType = docType as string | null;
  if (
    !resolvedDocType ||
    !["matroska", "webm"].includes(resolvedDocType.toLowerCase())
  ) {
    throw new Error("The EBML document type is not Matroska or WebM.");
  }
  const durationSeconds = durationUnits
    ? finitePositive((durationUnits * timecodeScaleNs) / 1_000_000_000)
    : null;
  let presentationElements = 0;
  const streams: SourceStreamInspection[] = tracks.flatMap((track) => {
    if (!track.codecId || ![1, 2, 17].includes(track.type ?? 0)) return [];
    const mediaType = track.type === 1
      ? "video"
      : track.type === 2
        ? "audio"
        : "subtitle";
    const resolvedChannels = mediaType === "audio" ? track.channels : null;
    const languageTag = track.extendedLanguage === undefined ? track.legacyLanguage : track.extendedLanguage;
    const presentation = mediaType === "video" && track.videoHeader
      ? readMatroskaVideoPresentation(bytes, view, track.videoHeader, integer, () => ++presentationElements <= 1024)
      : undefined;
    return [{
      mediaType,
      codec: matroskaCodec(track.codecId),
      ...(track.number && track.number <= 0xffffffff ? { matroskaTrackNumber: track.number } : {}),
      ...(mediaType === "audio" && track.codecDelayNs ? { codecDelayNs: track.codecDelayNs } : {}),
      ...(languageTag ? { languageTag } : {}),
      ...(presentation ? { matroskaVideoPresentation: presentation } : {}),
      durationSeconds,
      bitrateBps: null,
      sampleRateHz:
        mediaType === "audio"
          ? track.outputSampleRateHz ?? track.sampleRateHz
          : null,
      channels: resolvedChannels,
      channelLayout: mediaType === "audio" ? channelLayout(resolvedChannels) : null,
      bitsPerSample:
        mediaType === "audio" && /(?:PCM|FLAC)/u.test(track.codecId)
          ? track.bitsPerSample
          : null,
      width: mediaType === "video" ? track.width : null,
      height: mediaType === "video" ? track.height : null,
      frameRate:
        mediaType === "video" && track.defaultDurationNs
          ? finitePositive(1_000_000_000 / track.defaultDurationNs)
          : null,
    } satisfies SourceStreamInspection];
  });
  addTrackLanguageSummary(metadataSignals, streams);
  const primary =
    streams.find((stream) => stream.mediaType === "video") ??
    streams.find((stream) => stream.mediaType === "audio");
  if (!primary) {
    throw new Error("The bounded Matroska scan did not find a complete media track.");
  }
  const attachment = attachmentSpan as (EbmlSpan & { offset: number }) | null | undefined;
  const hint = seekHints.get(0x1941a469);
  const matroskaAttachments = attachment && indexedSegment && attachment.end - attachment.start >= 20 &&
    (hint === undefined || hint === attachment.offset - indexedSegment.start)
    ? await inspectAttachedFiles(attachment, readHintBytes) : undefined;
  const number = primary.matroskaTrackNumber;
  if (resolvedDocType.toLowerCase() === "matroska" && primary.mediaType === "video" &&
      primary.codec === "H.264/AVC" && number && tracks.filter(t => t.number === number).length === 1 &&
      indexedSegment && cluster?.end != null && cluster.end <= indexedSegment.end) {
    const startup = await inspectAvcStartup(bytes, { start: cluster.start, end: cluster.end }, number, readHintBytes);
    if (startup) primary.avcStartup = startup;
  }
  return {
    mediaType: primary.mediaType as "audio" | "video",
    container:
      resolvedDocType.toLowerCase() === "webm" ? "WebM" : "Matroska",
    codec: primary.codec,
    durationSeconds,
    bitrateBps: durationSeconds
      ? finitePositive(Math.round((file.size * 8) / durationSeconds))
      : null,
    sampleRateHz: primary.sampleRateHz,
    channels: primary.channels,
    channelLayout: primary.channelLayout,
    bitsPerSample: primary.bitsPerSample,
    width: primary.width,
    height: primary.height,
    frameRate: primary.frameRate,
    streams,
    ...(matroskaAttachments ? { matroskaAttachments } : {}),
    ...(chapterKind ? { chapters: { kind: chapterKind } } : {}),
    metadataSignals: [...metadataSignals],
    notes: [
      "Primary bitrate is the average whole-file rate; bounded Matroska track headers do not declare per-track encoded byte totals.",
    ],
    inspectedBytes,
    maximumInspectionBytes: MAX_MATROSKA_INSPECTION_BYTES,
  };
}

function flvVideoCodec(code: number): string {
  return ({
    2: "Sorenson Spark",
    3: "Screen Video",
    4: "VP6",
    5: "VP6 with alpha",
    7: "H.264/AVC",
    12: "HEVC/H.265",
  } as Record<number, string>)[code] ?? `FLV video codec ${code}`;
}

function flvAudioCodec(code: number): string {
  return ({
    0: "Linear PCM",
    1: "ADPCM",
    2: "MP3",
    3: "Linear PCM (little-endian)",
    10: "AAC",
    11: "Speex",
  } as Record<number, string>)[code] ?? `FLV audio codec ${code}`;
}

async function inspectFlv(file: Blob): Promise<MediaSourceInspection> {
  const inspectedBytes = Math.min(file.size, MAX_FLV_INSPECTION_BYTES);
  if (inspectedBytes < 13) {
    throw new Error("The selected file does not contain a valid FLV header.");
  }
  const bytes = new Uint8Array(await file.slice(0, inspectedBytes).arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (ascii(view, 0, 3) !== "FLV" || view.getUint8(3) !== 1) {
    throw new Error("The selected file does not contain a valid FLV header.");
  }
  const dataOffset = view.getUint32(5, false);
  if (dataOffset < 9 || dataOffset + 4 > bytes.byteLength) {
    throw new Error("The FLV data offset is invalid or outside the bounded scan.");
  }
  const metadata = new Map<string, string | number | boolean>();
  let videoCodec: string | null = null;
  let audioCodec: string | null = null;
  let headerChannels: number | null = null;
  let tagCount = 0;

  const parseScript = (start: number, end: number): void => {
    const parseValue = (
      offset: number,
      depth: number,
    ): { value: unknown; next: number } | null => {
      if (depth > 5 || offset >= end) return null;
      const type = bytes[offset];
      let cursor = offset + 1;
      if (type === 0 && cursor + 8 <= end) {
        return { value: view.getFloat64(cursor, false), next: cursor + 8 };
      }
      if (type === 1 && cursor < end) {
        return { value: bytes[cursor] !== 0, next: cursor + 1 };
      }
      if (type === 2 && cursor + 2 <= end) {
        const length = view.getUint16(cursor, false);
        cursor += 2;
        if (cursor + length > end) return null;
        return { value: ascii(view, cursor, length), next: cursor + length };
      }
      if (type === 3 || type === 8) {
        if (type === 8) {
          if (cursor + 4 > end) return null;
          cursor += 4;
        }
        const object: Record<string, unknown> = {};
        for (let count = 0; count < 128 && cursor + 3 <= end; count += 1) {
          const keyLength = view.getUint16(cursor, false);
          cursor += 2;
          if (keyLength === 0 && bytes[cursor] === 9) {
            return { value: object, next: cursor + 1 };
          }
          if (cursor + keyLength > end) return null;
          const key = ascii(view, cursor, keyLength);
          cursor += keyLength;
          const child = parseValue(cursor, depth + 1);
          if (!child) return null;
          object[key] = child.value;
          cursor = child.next;
        }
      }
      return null;
    };
    const name = parseValue(start, 0);
    if (!name || name.value !== "onMetaData") return;
    const body = parseValue(name.next, 0);
    if (!body || typeof body.value !== "object" || body.value === null) return;
    for (const [key, value] of Object.entries(body.value)) {
      if (["string", "number", "boolean"].includes(typeof value)) {
        metadata.set(key.toLowerCase(), value as string | number | boolean);
      }
    }
  };

  for (let offset = dataOffset + 4; offset + 11 <= bytes.byteLength; ) {
    tagCount += 1;
    if (tagCount > 512) throw new Error("The FLV tag-count ceiling was exceeded.");
    const type = bytes[offset];
    const dataSize =
      bytes[offset + 1] * 65_536 + bytes[offset + 2] * 256 + bytes[offset + 3];
    const dataStart = offset + 11;
    const dataEnd = dataStart + dataSize;
    if (dataEnd + 4 > bytes.byteLength) break;
    if (type === 18) parseScript(dataStart, dataEnd);
    else if (type === 9 && dataSize > 0 && videoCodec === null) {
      videoCodec = flvVideoCodec(bytes[dataStart] & 0x0f);
    } else if (type === 8 && dataSize > 0 && audioCodec === null) {
      const soundFormat = bytes[dataStart] >>> 4;
      audioCodec = flvAudioCodec(soundFormat);
      headerChannels = (bytes[dataStart] & 1) === 1 ? 2 : 1;
      if (
        soundFormat === 10 &&
        dataSize >= 4 &&
        bytes[dataStart + 1] === 0
      ) {
        const audioSpecificConfig =
          bytes[dataStart + 2] * 256 + bytes[dataStart + 3];
        const frequencyIndex = (audioSpecificConfig >>> 7) & 0x0f;
        const channelConfig = (audioSpecificConfig >>> 3) & 0x0f;
        const aacRates = [
          96_000, 88_200, 64_000, 48_000, 44_100, 32_000, 24_000, 22_050,
          16_000, 12_000, 11_025, 8_000, 7_350,
        ];
        if (!metadata.has("audiosamplerate") && aacRates[frequencyIndex]) {
          metadata.set("audiosamplerate", aacRates[frequencyIndex]);
        }
        if (channelConfig > 0) headerChannels = channelConfig;
      }
    }
    offset = dataEnd + 4;
  }
  if (!videoCodec && !audioCodec) {
    throw new Error("The bounded FLV scan did not find a complete media tag.");
  }
  const numberMetadata = (key: string): number | null => {
    const value = metadata.get(key);
    return typeof value === "number" ? finitePositive(value) : null;
  };
  const durationSeconds = numberMetadata("duration");
  const width = numberMetadata("width");
  const height = numberMetadata("height");
  const frameRate = numberMetadata("framerate");
  const videoBitrate = numberMetadata("videodatarate");
  const audioBitrate = numberMetadata("audiodatarate");
  const sampleRateHz = numberMetadata("audiosamplerate");
  const declaredChannels = numberMetadata("audiochannels");
  const channels = declaredChannels ? Math.round(declaredChannels) : headerChannels;
  const streams: SourceStreamInspection[] = [];
  if (videoCodec) {
    streams.push({
      mediaType: "video",
      codec: videoCodec,
      durationSeconds,
      bitrateBps: videoBitrate ? Math.round(videoBitrate * 1_000) : null,
      sampleRateHz: null,
      channels: null,
      channelLayout: null,
      bitsPerSample: null,
      width,
      height,
      frameRate,
    });
  }
  if (audioCodec) {
    streams.push({
      mediaType: "audio",
      codec: audioCodec,
      durationSeconds,
      bitrateBps: audioBitrate ? Math.round(audioBitrate * 1_000) : null,
      sampleRateHz,
      channels,
      channelLayout: channelLayout(channels),
      bitsPerSample: null,
      width: null,
      height: null,
      frameRate: null,
    });
  }
  const primary = streams.find((stream) => stream.mediaType === "video") ?? streams[0];
  return {
    mediaType: primary.mediaType as "audio" | "video",
    container: "FLV",
    codec: primary.codec,
    durationSeconds,
    bitrateBps:
      primary.bitrateBps ??
      (durationSeconds ? finitePositive(Math.round((file.size * 8) / durationSeconds)) : null),
    sampleRateHz: primary.sampleRateHz,
    channels: primary.channels,
    channelLayout: primary.channelLayout,
    bitsPerSample: null,
    width: primary.width,
    height: primary.height,
    frameRate: primary.frameRate,
    streams,
    metadataSignals: metadata.size > 0 ? ["Script metadata"] : [],
    notes: [
      metadata.size > 0
        ? "Duration, dimensions, rates, and declared data rates come from bounded FLV script metadata."
        : "Only codec tags were available inside the bounded FLV scan.",
    ],
    inspectedBytes,
    maximumInspectionBytes: MAX_FLV_INSPECTION_BYTES,
  };
}

interface TransportStreamTrack {
  pid: number;
  streamType: number;
  codec: string;
  mediaType: "audio" | "video" | "subtitle";
  language: string | null;
  prefixPts: number[];
  tailPts: number[];
  elementary: Uint8Array | null;
  elementaryBytes: number;
}

function transportCodec(streamType: number): {
  codec: string;
  mediaType: "audio" | "video" | "subtitle";
} {
  return (
    {
      0x01: { codec: "MPEG-1 Video", mediaType: "video" },
      0x02: { codec: "MPEG-2 Video", mediaType: "video" },
      0x03: { codec: "MPEG-1 Audio", mediaType: "audio" },
      0x04: { codec: "MPEG-2 Audio", mediaType: "audio" },
      0x0f: { codec: "AAC", mediaType: "audio" },
      0x10: { codec: "MPEG-4 Part 2", mediaType: "video" },
      0x11: { codec: "AAC LATM", mediaType: "audio" },
      0x1b: { codec: "H.264/AVC", mediaType: "video" },
      0x24: { codec: "HEVC/H.265", mediaType: "video" },
      0x81: { codec: "AC-3", mediaType: "audio" },
    } as Record<
      number,
      { codec: string; mediaType: "audio" | "video" | "subtitle" }
    >
  )[streamType] ?? {
    codec: `MPEG-TS stream type 0x${streamType.toString(16).padStart(2, "0")}`,
    mediaType: "subtitle",
  };
}

function parseTransportPts(bytes: Uint8Array, offset: number): number | null {
  if (offset + 5 > bytes.byteLength || (bytes[offset] & 1) !== 1) return null;
  return (
    (bytes[offset] & 0x0e) * 536_870_912 +
    bytes[offset + 1] * 4_194_304 +
    (bytes[offset + 2] & 0xfe) * 16_384 +
    bytes[offset + 3] * 128 +
    (bytes[offset + 4] >>> 1)
  );
}

async function inspectMpegTs(file: Blob): Promise<MediaSourceInspection> {
  const headLength = Math.min(file.size, MPEG_TS_WINDOW_BYTES);
  const tailLength = Math.min(Math.max(0, file.size - headLength), MPEG_TS_WINDOW_BYTES);
  if (headLength < 188 * 3) {
    throw new Error("The selected file does not contain a valid MPEG transport stream.");
  }
  const head = new Uint8Array(await file.slice(0, headLength).arrayBuffer());
  const tailStart = file.size - tailLength;
  const tail = tailLength
    ? new Uint8Array(await file.slice(tailStart, file.size).arrayBuffer())
    : new Uint8Array();
  const candidates = [
    { stride: 188, sync: 0 },
    { stride: 192, sync: 4 },
    { stride: 204, sync: 0 },
  ];
  const layout = candidates.find(({ stride, sync }) => {
    for (let index = 0; index < 3; index += 1) {
      if (head[sync + index * stride] !== 0x47) return false;
    }
    return true;
  });
  if (!layout) {
    throw new Error("The selected file does not contain a valid MPEG transport stream.");
  }
  let pmtPid: number | null = null;
  const tracks = new Map<number, TransportStreamTrack>();
  const readSectionPayload = (bytes: Uint8Array, sync: number): number | null => {
    const control = (bytes[sync + 3] >>> 4) & 3;
    if (control === 0 || control === 2) return null;
    let offset = sync + 4;
    if (control === 3) offset += 1 + bytes[offset];
    if (offset >= bytes.byteLength) return null;
    if ((bytes[sync + 1] & 0x40) !== 0) offset += 1 + bytes[offset];
    return offset < bytes.byteLength ? offset : null;
  };
  const parsePatPmt = (bytes: Uint8Array): void => {
    for (let sync = layout.sync; sync + 188 <= bytes.byteLength; sync += layout.stride) {
      if (bytes[sync] !== 0x47) continue;
      const pid = ((bytes[sync + 1] & 0x1f) << 8) | bytes[sync + 2];
      if (pid !== 0 && pid !== pmtPid) continue;
      const payload = readSectionPayload(bytes, sync);
      if (payload === null) continue;
      if (pid === 0 && bytes[payload] === 0x00 && payload + 12 <= sync + 188) {
        const sectionLength = ((bytes[payload + 1] & 0x0f) << 8) | bytes[payload + 2];
        const sectionEnd = Math.min(payload + 3 + sectionLength - 4, sync + 188);
        for (let offset = payload + 8; offset + 4 <= sectionEnd; offset += 4) {
          const program = (bytes[offset] << 8) | bytes[offset + 1];
          if (program !== 0) {
            pmtPid = ((bytes[offset + 2] & 0x1f) << 8) | bytes[offset + 3];
            break;
          }
        }
      } else if (pmtPid !== null && pid === pmtPid && bytes[payload] === 0x02) {
        const sectionLength = ((bytes[payload + 1] & 0x0f) << 8) | bytes[payload + 2];
        const sectionEnd = Math.min(payload + 3 + sectionLength - 4, sync + 188);
        const programInfoLength =
          ((bytes[payload + 10] & 0x0f) << 8) | bytes[payload + 11];
        for (let offset = payload + 12 + programInfoLength; offset + 5 <= sectionEnd; ) {
          const streamType = bytes[offset];
          const elementaryPid = ((bytes[offset + 1] & 0x1f) << 8) | bytes[offset + 2];
          const infoLength = ((bytes[offset + 3] & 0x0f) << 8) | bytes[offset + 4];
          let language: string | null = null;
          for (let descriptor = offset + 5; descriptor + 2 <= offset + 5 + infoLength; ) {
            const length = bytes[descriptor + 1];
            if (bytes[descriptor] === 0x0a && length >= 3) {
              language = String.fromCharCode(
                bytes[descriptor + 2],
                bytes[descriptor + 3],
                bytes[descriptor + 4],
              );
            }
            descriptor += 2 + length;
          }
          const track = tracks.get(elementaryPid);
          if (track?.streamType === streamType) {
            track.language = language;
          } else {
            const mapping = transportCodec(streamType);
            tracks.set(elementaryPid, {
              pid: elementaryPid,
              streamType,
              codec: mapping.codec,
              mediaType: mapping.mediaType,
              language,
              prefixPts: [],
              tailPts: [],
              elementary: null,
              elementaryBytes: 0,
            });
          }
          offset += 5 + infoLength;
        }
      }
    }
  };
  parsePatPmt(head);
  if (!tracks.size) {
    throw new Error("The bounded MPEG-TS scan did not find a complete PAT/PMT program.");
  }
  const parsePackets = (bytes: Uint8Array, isTail: boolean): void => {
    let firstSync = -1;
    for (let candidate = 0; candidate < Math.min(layout.stride, bytes.byteLength); candidate += 1) {
      if (
        bytes[candidate] === 0x47 &&
        candidate + layout.stride < bytes.byteLength &&
        bytes[candidate + layout.stride] === 0x47
      ) {
        firstSync = candidate;
        break;
      }
    }
    if (firstSync < 0) return;
    for (let sync = firstSync; sync + 188 <= bytes.byteLength; sync += layout.stride) {
      if (bytes[sync] !== 0x47) continue;
      const pid = ((bytes[sync + 1] & 0x1f) << 8) | bytes[sync + 2];
      const track = tracks.get(pid);
      if (!track) continue;
      const control = (bytes[sync + 3] >>> 4) & 3;
      if (control === 0 || control === 2) continue;
      let payload = sync + 4;
      if (control === 3) payload += 1 + bytes[payload];
      if (payload >= sync + 188) continue;
      if (
        (bytes[sync + 1] & 0x40) !== 0 &&
        payload + 14 <= sync + 188 &&
        bytes[payload] === 0 && bytes[payload + 1] === 0 && bytes[payload + 2] === 1
      ) {
        if ((bytes[payload + 7] & 0x80) !== 0) {
          const pts = parseTransportPts(bytes, payload + 9);
          if (pts !== null) (isTail ? track.tailPts : track.prefixPts).push(pts);
        }
        payload += 9 + bytes[payload + 8];
      }
      // Only H.264 SPS, AAC ADTS and MPEG audio inspectors consume payload
      // prefixes. Repeated PMT entries and unobserved PIDs need no arena.
      if (
        !isTail && payload < sync + 188 &&
        track.elementaryBytes < MPEG_TS_ELEMENTARY_PREFIX_BYTES &&
        (track.streamType === 0x1b || track.streamType === 0x0f ||
         track.streamType === 0x03 || track.streamType === 0x04)
      ) {
        const elementary = track.elementary ??= new Uint8Array(MPEG_TS_ELEMENTARY_PREFIX_BYTES);
        const length = Math.min(
          sync + 188 - payload,
          elementary.length - track.elementaryBytes,
        );
        elementary.set(bytes.subarray(payload, payload + length), track.elementaryBytes);
        track.elementaryBytes += length;
      }
    }
  };
  parsePackets(head, false);
  if (tail.length) parsePackets(tail, true);
  const unwrapDelta = (first: number, last: number): number =>
    last >= first ? last - first : last + 8_589_934_592 - first;
  const streamResults: SourceStreamInspection[] = [...tracks.values()].map((track) => {
    const elementary = track.elementary?.subarray(0, track.elementaryBytes);
    let width: number | null = null;
    let height: number | null = null;
    let frameRate: number | null = null;
    let sampleRateHz: number | null = null;
    let channels: number | null = null;
    let codec = track.codec;
    if (elementary && track.streamType === 0x1b) {
      const dimensions = annexBHeader(elementary, "h264");
      width = dimensions?.width ?? null;
      height = dimensions?.height ?? null;
    }
    if (track.mediaType === "video" && track.prefixPts.length >= 2) {
      const orderedPts = [...new Set(track.prefixPts)].sort((a, b) => a - b);
      if (orderedPts.length >= 2) {
        const measured =
          (90_000 * (orderedPts.length - 1)) /
          (orderedPts.at(-1)! - orderedPts[0]);
        const commonRates = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60];
        const nearest = commonRates.reduce((best, candidate) =>
          Math.abs(candidate - measured) < Math.abs(best - measured) ? candidate : best,
        );
        frameRate =
          Math.abs(nearest - measured) / nearest <= 0.02
            ? nearest
            : finitePositive(measured);
      }
    }
    if (elementary && track.streamType === 0x0f) {
      for (let index = 0; index + 7 <= elementary.length; index += 1) {
        if (elementary[index] !== 0xff || (elementary[index + 1] & 0xf6) !== 0xf0) continue;
        const rateIndex = (elementary[index + 2] >>> 2) & 0x0f;
        const rates = [
          96_000, 88_200, 64_000, 48_000, 44_100, 32_000, 24_000, 22_050,
          16_000, 12_000, 11_025, 8_000, 7_350,
        ];
        sampleRateHz = rates[rateIndex] ?? null;
        channels =
          ((elementary[index + 2] & 1) << 2) |
          (elementary[index + 3] >>> 6);
        break;
      }
    }
    if (elementary && (track.streamType === 0x03 || track.streamType === 0x04)) {
      const mp3 = findMp3Frame(elementary);
      if (mp3) {
        codec = "MP3";
        sampleRateHz = mp3.sampleRateHz;
        channels = mp3.channels;
      }
    }
    const first = track.prefixPts[0];
    const last = track.tailPts.at(-1) ?? track.prefixPts.at(-1);
    let durationSeconds =
      first !== undefined && last !== undefined
        ? finitePositive(unwrapDelta(first, last) / 90_000)
        : null;
    if (durationSeconds && track.mediaType === "video" && frameRate) {
      durationSeconds += 1 / frameRate;
    } else if (durationSeconds && track.mediaType === "audio" && sampleRateHz) {
      durationSeconds += 1_024 / sampleRateHz;
    }
    return {
      mediaType: track.mediaType,
      codec,
      durationSeconds,
      bitrateBps: null,
      sampleRateHz,
      channels,
      channelLayout: channelLayout(channels),
      bitsPerSample: null,
      width,
      height,
      frameRate,
    };
  });
  const primary =
    streamResults.find((stream) => stream.mediaType === "video") ??
    streamResults.find((stream) => stream.mediaType === "audio");
  if (!primary) throw new Error("The bounded MPEG-TS scan found no media stream.");
  const durationSeconds = Math.max(
    0,
    ...streamResults.map((stream) => stream.durationSeconds ?? 0),
  ) || null;
  return {
    mediaType: primary.mediaType as "audio" | "video",
    container: layout.stride === 192 ? "M2TS" : "MPEG transport stream",
    codec: primary.codec,
    durationSeconds,
    bitrateBps: durationSeconds
      ? finitePositive(Math.round((file.size * 8) / durationSeconds))
      : null,
    sampleRateHz: primary.sampleRateHz,
    channels: primary.channels,
    channelLayout: primary.channelLayout,
    bitsPerSample: null,
    width: primary.width,
    height: primary.height,
    frameRate: primary.frameRate,
    streams: streamResults,
    metadataSignals: ["PAT/PMT program map"],
    notes: [
      "Streams come from bounded PAT/PMT and elementary headers; duration is estimated from bounded head/tail PES timestamps.",
    ],
    inspectedBytes: head.byteLength + tail.byteLength,
    maximumInspectionBytes: MAX_MPEG_TS_INSPECTION_BYTES,
  };
}

interface AviTrack {
  type: string | null;
  handler: string | null;
  scale: number | null;
  rate: number | null;
  length: number | null;
  codec: string | null;
  bitrateBps: number | null;
  sampleRateHz: number | null;
  channels: number | null;
  bitsPerSample: number | null;
  width: number | null;
  height: number | null;
}

function aviVideoCodec(code: string): string {
  return ({
    FMP4: "MPEG-4 Part 2",
    DIVX: "MPEG-4 Part 2",
    XVID: "MPEG-4 Part 2",
    H264: "H.264/AVC",
    avc1: "H.264/AVC",
    HEVC: "HEVC/H.265",
    hvc1: "HEVC/H.265",
    VP80: "VP8",
    VP90: "VP9",
    AV01: "AV1",
    MPG2: "MPEG-2 Video",
    mpg2: "MPEG-2 Video",
  } as Record<string, string>)[code] ?? `AVI video codec ${code || "unknown"}`;
}

function aviAudioCodec(format: number): string {
  return ({
    0x0001: "PCM",
    0x0050: "MPEG audio",
    0x0055: "MP3",
    0x00ff: "AAC",
    0x0160: "Windows Media Audio 1",
    0x0161: "Windows Media Audio 2",
    0x2000: "AC-3",
  } as Record<number, string>)[format] ??
    `WAVE format 0x${format.toString(16).padStart(4, "0")}`;
}

async function inspectAvi(file: Blob): Promise<MediaSourceInspection> {
  let inspectedBytes = 0;
  let chunkCount = 0;
  const read = async (offset: number, length: number): Promise<DataView> => {
    if (
      offset < 0 || length < 0 || offset + length > file.size ||
      inspectedBytes + length > MAX_AVI_INSPECTION_BYTES
    ) {
      throw new Error("The AVI header exceeds the bounded inspection ceiling.");
    }
    const bytes = new Uint8Array(await file.slice(offset, offset + length).arrayBuffer());
    inspectedBytes += bytes.byteLength;
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  };
  if (file.size < 12) throw new Error("The selected file has no valid RIFF/AVI header.");
  const root = await read(0, 12);
  if (ascii(root, 0, 4) !== "RIFF" || ascii(root, 8, 4) !== "AVI ") {
    throw new Error("The selected file has no valid RIFF/AVI header.");
  }
  const riffEnd = Math.min(file.size, 8 + root.getUint32(4, true));
  let microsecondsPerFrame: number | null = null;
  let totalFrames: number | null = null;
  let mainWidth: number | null = null;
  let mainHeight: number | null = null;
  const metadataSignals = new Set<string>();
  const tracks: AviTrack[] = [];
  const parse = async (
    start: number,
    end: number,
    depth: number,
    track: AviTrack | null,
  ): Promise<void> => {
    if (depth > 5) throw new Error("The AVI LIST nesting ceiling was exceeded.");
    for (let offset = start; offset + 8 <= end; ) {
      chunkCount += 1;
      if (chunkCount > 512) throw new Error("The AVI chunk-count ceiling was exceeded.");
      const header = await read(offset, 8);
      const id = ascii(header, 0, 4);
      const size = header.getUint32(4, true);
      const chunkEnd = offset + 8 + size;
      const paddedEnd = chunkEnd + (size & 1);
      if (chunkEnd > end || paddedEnd <= offset) {
        throw new Error(`AVI chunk ${id || "unknown"} has an invalid size.`);
      }
      if (id === "LIST" && size >= 4) {
        const listHeader = await read(offset + 8, 4);
        const listType = ascii(listHeader, 0, 4);
        if (listType === "strl") {
          const nextTrack: AviTrack = {
            type: null,
            handler: null,
            scale: null,
            rate: null,
            length: null,
            codec: null,
            bitrateBps: null,
            sampleRateHz: null,
            channels: null,
            bitsPerSample: null,
            width: null,
            height: null,
          };
          await parse(offset + 12, chunkEnd, depth + 1, nextTrack);
          tracks.push(nextTrack);
        } else if (["hdrl", "INFO", "odml"].includes(listType)) {
          if (listType === "INFO") metadataSignals.add("RIFF INFO metadata");
          await parse(offset + 12, chunkEnd, depth + 1, track);
        }
      } else if (id === "avih" && size >= 40) {
        const avih = await read(offset + 8, Math.min(size, 56));
        microsecondsPerFrame = finitePositive(avih.getUint32(0, true));
        totalFrames = finitePositive(avih.getUint32(16, true));
        mainWidth = finitePositive(avih.getUint32(32, true));
        mainHeight = finitePositive(avih.getUint32(36, true));
      } else if (id === "strh" && track && size >= 48) {
        const strh = await read(offset + 8, Math.min(size, 56));
        track.type = ascii(strh, 0, 4);
        track.handler = ascii(strh, 4, 4);
        track.scale = finitePositive(strh.getUint32(20, true));
        track.rate = finitePositive(strh.getUint32(24, true));
        track.length = finitePositive(strh.getUint32(32, true));
      } else if (id === "strf" && track) {
        if (track.type === "vids" && size >= 20) {
          const strf = await read(offset + 8, Math.min(size, 40));
          track.width = finitePositive(strf.getInt32(4, true)) ?? mainWidth;
          track.height = finitePositive(Math.abs(strf.getInt32(8, true))) ?? mainHeight;
          const compression = ascii(strf, 16, 4) || track.handler || "";
          track.codec = aviVideoCodec(compression);
        } else if (track.type === "auds" && size >= 16) {
          const strf = await read(offset + 8, Math.min(size, 18));
          track.codec = aviAudioCodec(strf.getUint16(0, true));
          track.channels = finitePositive(strf.getUint16(2, true));
          track.sampleRateHz = finitePositive(strf.getUint32(4, true));
          track.bitrateBps = finitePositive(strf.getUint32(8, true) * 8);
          track.bitsPerSample = finitePositive(strf.getUint16(14, true));
        }
      }
      offset = paddedEnd;
    }
  };
  await parse(12, riffEnd, 0, null);
  const streams: SourceStreamInspection[] = tracks.flatMap((track) => {
    if (!track.codec || !["vids", "auds"].includes(track.type ?? "")) return [];
    const mediaType = track.type === "vids" ? "video" : "audio";
    const durationSeconds =
      track.scale && track.rate && track.length
        ? finitePositive((track.length * track.scale) / track.rate)
        : null;
    const channels = mediaType === "audio" ? track.channels : null;
    return [{
      mediaType,
      codec: track.codec,
      durationSeconds,
      bitrateBps: mediaType === "audio" ? track.bitrateBps : null,
      sampleRateHz: mediaType === "audio" ? track.sampleRateHz : null,
      channels,
      channelLayout: mediaType === "audio" ? channelLayout(channels) : null,
      bitsPerSample:
        mediaType === "audio" && track.codec === "PCM" ? track.bitsPerSample : null,
      width: mediaType === "video" ? track.width ?? mainWidth : null,
      height: mediaType === "video" ? track.height ?? mainHeight : null,
      frameRate:
        mediaType === "video" && track.scale && track.rate
          ? finitePositive(track.rate / track.scale)
          : null,
    } satisfies SourceStreamInspection];
  });
  const primary =
    streams.find((stream) => stream.mediaType === "video") ??
    streams.find((stream) => stream.mediaType === "audio");
  if (!primary) throw new Error("The bounded AVI scan found no complete media stream.");
  const mainDuration =
    microsecondsPerFrame && totalFrames
      ? finitePositive((microsecondsPerFrame * totalFrames) / 1_000_000)
      : null;
  const durationSeconds = primary.durationSeconds ?? mainDuration;
  return {
    mediaType: primary.mediaType as "audio" | "video",
    container: "AVI",
    codec: primary.codec,
    durationSeconds,
    bitrateBps: durationSeconds
      ? finitePositive(Math.round((file.size * 8) / durationSeconds))
      : null,
    sampleRateHz: primary.sampleRateHz,
    channels: primary.channels,
    channelLayout: primary.channelLayout,
    bitsPerSample: primary.bitsPerSample,
    width: primary.width,
    height: primary.height,
    frameRate: primary.frameRate,
    streams,
    metadataSignals: [...metadataSignals],
    notes: [
      "AVI facts come from directed RIFF header/LIST reads; the movi payload is skipped without reading or decoding it.",
    ],
    inspectedBytes,
    maximumInspectionBytes: MAX_AVI_INSPECTION_BYTES,
  };
}

async function inspectOggVideo(file: Blob): Promise<MediaSourceInspection> {
  const headLength = Math.min(file.size, 64 * 1024);
  const tailLength = Math.min(
    Math.max(0, file.size - headLength),
    MAX_OGG_TAIL_BYTES,
  );
  if (headLength < 28) throw new Error("The selected file is too small to be Ogg video.");
  const head = new Uint8Array(await file.slice(0, headLength).arrayBuffer());
  const tail = tailLength
    ? new Uint8Array(await file.slice(file.size - tailLength).arrayBuffer())
    : new Uint8Array();
  interface OggIdentification {
    serial: number;
    codec: "Theora" | "Vorbis";
    width: number | null;
    height: number | null;
    frameRate: number | null;
    sampleRateHz: number | null;
    channels: number | null;
    bitrateBps: number | null;
    granuleShift: number;
  }
  const identifications: OggIdentification[] = [];
  const lastGranules = new Map<number, number>();
  const pages = (
    bytes: Uint8Array,
    onPage: (
      view: DataView,
      offset: number,
      serial: number,
      headerType: number,
      packet: Uint8Array | null,
    ) => void,
  ): void => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let offset = 0, pageCount = 0; offset + 27 <= bytes.byteLength; ) {
      if (ascii(view, offset, 4) !== "OggS" || bytes[offset + 4] !== 0) {
        offset += 1;
        continue;
      }
      const segments = bytes[offset + 26];
      if (offset + 27 + segments > bytes.byteLength) {
        offset += 1;
        continue;
      }
      let bodyBytes = 0;
      let firstPacketBytes = 0;
      let packetComplete = false;
      for (let segment = 0; segment < segments; segment += 1) {
        const length = bytes[offset + 27 + segment];
        bodyBytes += length;
        if (!packetComplete) {
          firstPacketBytes += length;
          if (length < 255) packetComplete = true;
        }
      }
      const body = offset + 27 + segments;
      const pageEnd = body + bodyBytes;
      if (pageEnd > bytes.byteLength) {
        offset += 1;
        continue;
      }
      const packet = packetComplete
        ? bytes.subarray(body, body + firstPacketBytes)
        : null;
      pageCount += 1;
      if (pageCount > 512) throw new Error("The Ogg page-count ceiling was exceeded.");
      onPage(
        view,
        offset,
        view.getUint32(offset + 14, true),
        bytes[offset + 5],
        packet,
      );
      offset = pageEnd;
    }
  };
  pages(head, (view, offset, serial, headerType, packet) => {
    if ((headerType & 2) === 0 || !packet) return;
    if (
      packet.length >= 42 &&
      packet[0] === 0x80 &&
      String.fromCharCode(...packet.subarray(1, 7)) === "theora"
    ) {
      const packetView = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
      const numerator = packetView.getUint32(22, false);
      const denominator = packetView.getUint32(26, false);
      identifications.push({
        serial,
        codec: "Theora",
        width: packet[14] * 65_536 + packet[15] * 256 + packet[16],
        height: packet[17] * 65_536 + packet[18] * 256 + packet[19],
        frameRate:
          numerator && denominator ? finitePositive(numerator / denominator) : null,
        sampleRateHz: null,
        channels: null,
        bitrateBps: finitePositive(
          packet[37] * 65_536 + packet[38] * 256 + packet[39],
        ),
        granuleShift: ((packet[40] & 0x03) << 3) | (packet[41] >>> 5),
      });
    } else if (
      packet.length >= 30 &&
      packet[0] === 1 &&
      String.fromCharCode(...packet.subarray(1, 7)) === "vorbis"
    ) {
      const packetView = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
      identifications.push({
        serial,
        codec: "Vorbis",
        width: null,
        height: null,
        frameRate: null,
        sampleRateHz: packetView.getUint32(12, true),
        channels: packet[11],
        bitrateBps: finitePositive(packetView.getInt32(20, true)),
        granuleShift: 0,
      });
    }
    const granule = safeUint64(view, offset + 6);
    if (granule !== null) lastGranules.set(serial, granule);
  });
  if (!identifications.some((stream) => stream.codec === "Theora")) {
    throw new Error("The bounded Ogg scan did not find a Theora identification header.");
  }
  pages(tail, (view, offset, serial) => {
    const granule = safeUint64(view, offset + 6);
    if (granule !== null && granule > 0) lastGranules.set(serial, granule);
  });
  const streams: SourceStreamInspection[] = identifications.map((stream) => {
    const granule = lastGranules.get(stream.serial) ?? null;
    let durationSeconds: number | null = null;
    if (granule !== null && stream.codec === "Theora" && stream.frameRate) {
      const divisor = 2 ** stream.granuleShift;
      const frameIndex = Math.floor(granule / divisor) + (granule % divisor);
      durationSeconds = finitePositive(frameIndex / stream.frameRate);
    } else if (granule !== null && stream.codec === "Vorbis" && stream.sampleRateHz) {
      durationSeconds = finitePositive(granule / stream.sampleRateHz);
    }
    const mediaType = stream.codec === "Theora" ? "video" : "audio";
    return {
      mediaType,
      codec: stream.codec,
      durationSeconds,
      bitrateBps: stream.bitrateBps,
      sampleRateHz: mediaType === "audio" ? stream.sampleRateHz : null,
      channels: mediaType === "audio" ? stream.channels : null,
      channelLayout:
        mediaType === "audio" ? channelLayout(stream.channels) : null,
      bitsPerSample: null,
      width: mediaType === "video" ? stream.width : null,
      height: mediaType === "video" ? stream.height : null,
      frameRate: mediaType === "video" ? stream.frameRate : null,
    } satisfies SourceStreamInspection;
  });
  const primary = streams.find((stream) => stream.mediaType === "video")!;
  const durationSeconds = Math.max(
    0,
    ...streams.map((stream) => stream.durationSeconds ?? 0),
  ) || null;
  return {
    mediaType: "video",
    container: "Ogg",
    codec: primary.codec,
    durationSeconds,
    bitrateBps:
      primary.bitrateBps ??
      (durationSeconds ? finitePositive(Math.round((file.size * 8) / durationSeconds)) : null),
    sampleRateHz: null,
    channels: null,
    channelLayout: null,
    bitsPerSample: null,
    width: primary.width,
    height: primary.height,
    frameRate: primary.frameRate,
    streams,
    metadataSignals: ["Theora identification", "Vorbis identification"],
    notes: [
      "Ogg video facts come from bounded BOS identification packets and final per-stream granules.",
    ],
    inspectedBytes: head.byteLength + tail.byteLength,
    maximumInspectionBytes: MAX_OGV_INSPECTION_BYTES,
  };
}

async function inspectIvf(file: Blob): Promise<MediaSourceInspection> {
  if (file.size < 44) {
    throw new Error("The selected file is too small to contain an IVF frame.");
  }
  const bytes = new Uint8Array(
    await file.slice(0, MAX_IVF_INSPECTION_BYTES).arrayBuffer(),
  );
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    ascii(view, 0, 4) !== "DKIF" ||
    view.getUint16(4, true) !== 0 ||
    view.getUint16(6, true) !== 32
  ) {
    throw new Error("The selected file does not contain a supported IVF header.");
  }
  const fourcc = ascii(view, 8, 4);
  const codec =
    fourcc === "AV01"
      ? "AV1"
      : fourcc === "VP80"
        ? "VP8"
        : fourcc === "VP90"
          ? "VP9"
          : null;
  if (!codec) {
    throw new Error(`The IVF video codec ${fourcc || "is missing"} is not AV1, VP8, or VP9.`);
  }
  const width = view.getUint16(12, true);
  const height = view.getUint16(14, true);
  const rate = view.getUint32(16, true);
  const scale = view.getUint32(20, true);
  const frameCount = view.getUint32(24, true);
  const firstFrameBytes = view.getUint32(32, true);
  if (
    width === 0 ||
    height === 0 ||
    rate === 0 ||
    scale === 0 ||
    frameCount === 0 ||
    firstFrameBytes === 0 ||
    firstFrameBytes + 44 > file.size
  ) {
    throw new Error("The IVF dimensions, time base, frame count, or first frame is invalid.");
  }
  const frameRate = finitePositive(rate / scale);
  const durationSeconds = finitePositive((frameCount * scale) / rate);
  const stream = {
    mediaType: "video",
    codec,
    durationSeconds,
    bitrateBps: durationSeconds
      ? finitePositive(Math.round((file.size * 8) / durationSeconds))
      : null,
    sampleRateHz: null,
    channels: null,
    channelLayout: null,
    bitsPerSample: null,
    width,
    height,
    frameRate,
  } satisfies SourceStreamInspection;
  return {
    ...stream,
    container: "IVF",
    streams: [stream],
    metadataSignals: ["DKIF header"],
    notes: [
      `The fixed IVF header declares ${frameCount.toLocaleString("en-US")} frames; only the first frame header and bounded container fields were inspected.`,
    ],
    inspectedBytes: bytes.byteLength,
    maximumInspectionBytes: MAX_IVF_INSPECTION_BYTES,
  };
}

function guidHex(view: DataView, offset = 0): string {
  if (offset + 16 > view.byteLength) return "";
  let value = "";
  for (let index = 0; index < 16; index += 1) {
    value += view.getUint8(offset + index).toString(16).padStart(2, "0");
  }
  return value;
}

function asfAudioCodec(formatTag: number): string {
  return (
    {
      0x000a: "Windows Media Audio Voice",
      0x0160: "Windows Media Audio 1",
      0x0161: "Windows Media Audio 2",
      0x0162: "Windows Media Audio Pro",
      0x0163: "Windows Media Audio Lossless",
    } as Record<number, string>
  )[formatTag] ?? `WAVE format 0x${formatTag.toString(16).padStart(4, "0")}`;
}

async function inspectAsf(file: Blob): Promise<AudioSourceInspection> {
  const ASF_HEADER = "3026b2758e66cf11a6d900aa0062ce6c";
  const FILE_PROPERTIES = "a1dcab8c47a9cf118ee400c00c205365";
  const STREAM_PROPERTIES = "9107dcb7b7a9cf118ee600c00c205365";
  const AUDIO_MEDIA = "409e69f84d5bcf11a8fd00805f5c442b";
  const CONTENT_DESCRIPTION = "3326b2758e66cf11a6d900aa0062ce6c";
  const EXTENDED_CONTENT = "40a4d0d207e3d21197f000a0c95ea850";
  let inspectedBytes = 0;
  const read = async (offset: number, length: number): Promise<DataView> => {
    if (
      offset < 0 ||
      length < 0 ||
      offset + length > file.size ||
      inspectedBytes + length > MAX_ASF_INSPECTION_BYTES
    ) {
      throw new Error("The ASF object table exceeds the bounded inspection ceiling.");
    }
    const bytes = new Uint8Array(
      await file.slice(offset, offset + length).arrayBuffer(),
    );
    inspectedBytes += bytes.byteLength;
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  };
  if (file.size < 30) throw new Error("The selected file is too small to be ASF.");
  const header = await read(0, 30);
  if (guidHex(header) !== ASF_HEADER) {
    throw new Error("The selected file does not contain a valid ASF header object.");
  }
  const headerSize = safeUint64(header, 16);
  const objectCount = header.getUint32(24, true);
  if (!headerSize || headerSize > file.size || objectCount > 128) {
    throw new Error("The ASF header size or object count is invalid.");
  }

  let durationSeconds: number | null = null;
  let codec: string | null = null;
  let bitrateBps: number | null = null;
  let sampleRateHz: number | null = null;
  let channels: number | null = null;
  const metadataSignals: string[] = [];
  let offset = 30;
  for (let index = 0; index < objectCount && offset + 24 <= headerSize; index += 1) {
    const objectHeader = await read(offset, 24);
    const id = guidHex(objectHeader);
    const size = safeUint64(objectHeader, 16);
    if (!size || size < 24 || offset + size > headerSize) {
      throw new Error("An ASF header object has an invalid size.");
    }
    const dataOffset = offset + 24;
    const payloadBytes = size - 24;
    if (id === FILE_PROPERTIES && payloadBytes >= 80) {
      const properties = await read(dataOffset, 80);
      const playDuration = safeUint64(properties, 40);
      const prerollMs = safeUint64(properties, 56);
      if (playDuration !== null && prerollMs !== null) {
        durationSeconds = finitePositive(
          playDuration / 10_000_000 - prerollMs / 1_000,
        );
      }
    } else if (id === STREAM_PROPERTIES && payloadBytes >= 72) {
      const stream = await read(dataOffset, 72);
      if (guidHex(stream) === AUDIO_MEDIA) {
        const formatTag = stream.getUint16(54, true);
        codec = asfAudioCodec(formatTag);
        channels = stream.getUint16(56, true);
        sampleRateHz = stream.getUint32(58, true);
        bitrateBps = finitePositive(stream.getUint32(62, true) * 8);
      }
    } else if (id === CONTENT_DESCRIPTION) {
      metadataSignals.push("Content description");
    } else if (id === EXTENDED_CONTENT) {
      metadataSignals.push("Extended content description");
    }
    offset += size;
  }
  if (!codec || !channels || !sampleRateHz) {
    throw new Error("The bounded ASF scan did not find a complete WMA audio stream.");
  }
  return {
    mediaType: "audio",
    container: "ASF",
    codec,
    durationSeconds,
    bitrateBps,
    sampleRateHz,
    channels,
    channelLayout: channelLayout(channels),
    bitsPerSample: null,
    metadataSignals,
    notes: [],
    inspectedBytes,
    maximumInspectionBytes: MAX_ASF_INSPECTION_BYTES,
  };
}

export async function inspectMediaSource(
  file: Blob,
  formatId: string,
): Promise<AudioSourceInspection | null> {
  if (formatId === "wav") return inspectWav(file);
  if (formatId === "mp3") return inspectMp3(file);
  if (formatId === "flac") return inspectFlac(file);
  if (formatId === "aiff") return inspectAiff(file);
  if (formatId === "aac") return inspectAac(file);
  if (formatId === "ogg" || formatId === "opus") return inspectOgg(file);
  if (formatId === "amr") return inspectAmr(file);
  if (["m4a", "amr-wb", "mp4", "mov", "3gp"].includes(formatId)) {
    return inspectIsoBmff(file);
  }
  if (formatId === "mkv" || formatId === "webm") return inspectMatroska(file);
  if (formatId === "flv") return inspectFlv(file);
  if (formatId === "mpeg-ts") return inspectMpegTs(file);
  if (formatId === "avi") return inspectAvi(file);
  if (formatId === "ogv") return inspectOggVideo(file);
  if (formatId === "wma") return inspectAsf(file);
  if (formatId === "ivf") return inspectIvf(file);
  if (formatId === "h264" || formatId === "hevc" || formatId === "m2v" || formatId === "m4v")
    return inspectElementaryVideo(file, formatId);
  return null;
}
