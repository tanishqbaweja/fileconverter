import { isAvcWebm } from "./avc-webm.ts";
import { VP9_MP4_ID, vp9Mp4Problem } from "./webm-vp9-mp4.ts";
import { isVideoFlac } from "./video-flac-qualification.ts";
import { AVC_MP4_ID, HEVC_MP4_ID, isMkvIsoCopy, isPrivateHevcMov, mkvAvcSizeProblem } from "./mkv-iso-clock-qualification.ts";
import { MAX_M4A_EDIT_TRACKS, mkvAacTiming } from "./mkv-aac-timing.ts";
import type { ConversionProfile } from "./capability-registry";
import { assertMpeg2Options, MPEG2_JOB_PROFILE } from "./mpeg2-stage-policy.ts";
import type {
  MatroskaAttachment,
  MediaSourceInspection,
  SourceStreamInspection,
} from "./media-source-inspection";
import {
  audioCodecForProfile,
  audioCompressionForCodec,
  type AudioConversionOptions,
  type VideoConversionOptions,
} from "./media-conversion-options.ts";

export type MediaPlanAction = "copy" | "re-encode" | "exclude" | "reject" | "verify";

export interface MediaStreamPlan {
  streamIndex: number;
  mediaType: SourceStreamInspection["mediaType"];
  codec: string;
  action: MediaPlanAction;
  detail: string;
  /** Source-specific presentation consequences, separate from packet handling. */
  presentationNotes?: readonly string[];
  dropsAudioTrim?: true;
}

export interface MediaConversionPlan {
  streams: readonly MediaStreamPlan[];
  chapters?: { label: string; action: "exclude" | "verify"; detail: string };
  attachments?: readonly (MatroskaAttachment & { action: "exclude" | "verify"; detail: string })[];
  blockingReasons: readonly string[];
  metadataSummary: string;
}

export function mediaPlanHasAction(plan: MediaConversionPlan, action: MediaPlanAction): boolean {
  return plan.chapters?.action === action || plan.streams.some(s => s.action === action) ||
    Boolean(plan.attachments?.some(item => item.action === action));
}

export interface AutomaticMediaProfileSelection {
  profile: ConversionProfile;
  plan: MediaConversionPlan | null;
  changed: boolean;
  reason: string | null;
}

const AUDIO_EXTRACTION_CODECS: Readonly<Record<string, string>> = {
  m4a: "AAC",
  mp3: "MP3",
  aac: "AAC",
  ogg: "Vorbis",
  opus: "Opus",
  amr: "AMR-NB",
};

const VIDEO_ELEMENTARY_OUTPUTS = new Set(["h264", "hevc", "m2v", "m4v"]);
// These routes have independently validated container rotation copy evidence.
// Do not infer preservation for every input from the destination format alone.
const COMPATIBLE_ROTATION_COPY_PROFILES = new Set([
  "mkv-to-mov", "mkv-to-3gp", "mov-to-mkv", "3gp-to-mkv", "mov-to-3gp", "3gp-to-mov",
]);
const ROTATION_EXCLUDING_REMUX_OUTPUTS = new Map([
  ["mpeg-ts", "MPEG-TS"], ["flv", "FLV"], ["ivf", "IVF"], ["avi", "AVI"], ["ogv", "OGV"],
  ["h264", "H.264 elementary"], ["hevc", "HEVC elementary"],
  ["m2v", "MPEG-2 elementary"], ["m4v", "MPEG-4 Part 2 elementary"],
]);
const LOSSLESS_AUDIO_OUTPUTS = new Set(["wav", "aiff", "flac", "alac"]);
const VIDEO_REENCODE_DECODER_CODECS = new Set([
  "H.264",
  "HEVC",
  "MPEG-4 Part 2",
  "MPEG-2 Video",
  "Theora",
]);

export function mediaOutputFamily(output: string): string {
  if (output === "mp4-mpeg4" || output === "mp4-mpeg2") return "mp4";
  if (output === "webm-vp9" || output === "webm-av1") return "webm";
  return output;
}

function normalizedCodec(codec: string): string {
  const value = codec.toLowerCase();
  if (value.includes("h.264") || value.includes("avc")) return "H.264";
  if (value.includes("hevc") || value.includes("h.265")) return "HEVC";
  if (value.includes("mpeg-4 part 2")) return "MPEG-4 Part 2";
  if (value.includes("mpeg-2")) return "MPEG-2 Video";
  if (value.includes("av1")) return "AV1";
  if (value.includes("vp9")) return "VP9";
  if (value.includes("vp8")) return "VP8";
  if (value.includes("theora")) return "Theora";
  if (value.includes("amr-nb")) return "AMR-NB";
  if (value.includes("amr-wb")) return "AMR-WB";
  if (value.includes("aac")) return "AAC";
  if (value.includes("mp3") || value.includes("layer iii")) return "MP3";
  if (value.includes("opus")) return "Opus";
  if (value.includes("vorbis")) return "Vorbis";
  if (value.includes("flac")) return "FLAC";
  if (value.includes("alac")) return "ALAC";
  if (value.includes("pcm")) return "PCM";
  if (value.includes("windows media audio 1")) return "WMA1";
  if (value.includes("windows media audio 2")) return "WMA2";
  if (value.includes("subrip")) return "SubRip";
  if (value.includes("webvtt")) return "WebVTT";
  if (value.includes("ass subtitle")) return "ASS";
  if (value.includes("ssa subtitle")) return "SSA";
  return codec;
}

function fallbackStream(
  inspection: MediaSourceInspection,
): SourceStreamInspection {
  return {
    mediaType: inspection.mediaType,
    codec: inspection.codec,
    durationSeconds: inspection.durationSeconds,
    bitrateBps: inspection.bitrateBps,
    sampleRateHz: inspection.sampleRateHz,
    channels: inspection.channels,
    channelLayout: inspection.channelLayout,
    bitsPerSample: inspection.bitsPerSample,
    width: inspection.width ?? null,
    height: inspection.height ?? null,
    frameRate: inspection.frameRate ?? null,
  };
}

function sourceStreams(
  inspection: MediaSourceInspection,
): readonly SourceStreamInspection[] {
  return inspection.streams?.length
    ? inspection.streams
    : [fallbackStream(inspection)];
}

function planItem(
  stream: SourceStreamInspection,
  streamIndex: number,
  action: MediaPlanAction,
  detail: string,
): MediaStreamPlan {
  return {
    streamIndex,
    mediaType: stream.mediaType,
    codec: stream.codec,
    action,
    detail,
  };
}

// Attachments are not tracks. Their declared media type is not proof of
// image validity, dimensions, or selection as the first supported cover.
function planAttachments(profile: ConversionProfile, inspection: MediaSourceInspection): Pick<MediaConversionPlan, "attachments"> {
  if (!inspection.matroskaAttachments?.length) return {};
  return { attachments: inspection.matroskaAttachments.map(item => {
    if (isVideoFlac(profile.id))
      return { ...item, action: "verify", detail: "Only bounded JPEG or PNG pictures can be copied. An unsupported attachment stops this conversion." };
    if (profile.output === "mkv" || profile.id === MPEG2_JOB_PROFILE)
      return { ...item, action: "verify", detail: "The converter checks whether the destination supports this attachment and warns if it is excluded." };
    if (profile.output === "mp3" || profile.output === "flac") {
      if (item.bytes > 4 * 1024 * 1024)
        return { ...item, action: "exclude", detail: "This attachment exceeds the 4 MiB cover limit." };
      if (item.kind === "font")
        return { ...item, action: "exclude", detail: "Font attachments are not included in the audio file." };
      return { ...item, action: "verify", detail: "Only the first valid JPEG or PNG cover within the size and dimension limits can be copied. Other attachments stay in the source." };
    }
    return { ...item, action: "exclude", detail: "This conversion leaves the attachment in the source file only." };
  }) };
}

function planChapters(profile: ConversionProfile, inspection: MediaSourceInspection): Pick<MediaConversionPlan, "chapters"> {
  const source = inspection.chapters;
  if (!source) return {};
  if (profile.id === AVC_MP4_ID && !profile.public && "privateChapters" in profile && profile.privateChapters === true)
    return { chapters: { label: "Chapters · private MP4 test", action: "verify",
      detail: "Check up to 255 consecutive chapter ranges from zero, in whole milliseconds, with titles of 1 to 255 UTF-8 bytes." } };
  const label = source.kind === "iso-list" ? `Chapters · ${source.entries} listed` :
    source.kind === "iso-track" ? "Chapters · linked text track" :
    source.kind === "matroska-index" ? "Chapters · indexed header" : "Chapters · container header";
  if (profile.output === "mkv" || isVideoFlac(profile.id) || profile.id === MPEG2_JOB_PROFILE) {
    return { chapters: { label, action: "verify",
      detail: "The converter copies compatible chapters it can read. The header alone cannot confirm every title or timestamp." } };
  }
  return { chapters: { label, action: "exclude",
    detail: "This conversion leaves chapter markers and their titles in the source file only." } };
}

function metadataSummary(inspection: MediaSourceInspection): string {
  if (inspection.metadataSignals.length === 0) {
    return "No metadata signals were found by the bounded source scan. The engine still validates complete stream and container metadata during conversion.";
  }
  return `Detected ${inspection.metadataSignals.join(", ")}. Exact tag, chapter, artwork, attachment, language, and container handling follows the selected destination limitations below.`;
}

function withPresentationNotes(
  profile: ConversionProfile, source: SourceStreamInspection, plan: MediaStreamPlan,
): MediaStreamPlan {
  if ((profile.id === "mkv-to-aac" || profile.id === "mkv-to-m4a") && source.mediaType === "audio") {
    const notes: string[] = [];
    if (source.languageTag) notes.push(`Source language: ${source.languageTag}.`);
    const raw = profile.id === "mkv-to-aac";
    const delay = plan.action === "copy" && source.codecDelayNs;
    if (delay) {
      const ms = (delay / 1e6).toFixed(3);
      notes.push(raw
        ? `Raw AAC cannot carry the instruction to skip ${ms} ms. Extra audio may play at the start.`
        : `Preserve the ${ms} ms AAC startup skip in this track’s M4A edit list. Playback depends on player support.`);
    }
    if (!notes.length) return plan;
    return { ...plan, presentationNotes: notes, ...(raw && delay ? { dropsAudioTrim: true } : {}) };
  }
  const correctedPicker = profile.id === "mkv-to-mp4" && !profile.public &&
    profile.automatedTestStatus === "pending" && !!profile.publicationHold;
  if ((isMkvIsoCopy(profile.id) || correctedPicker) && plan.action === "copy" &&
      source.mediaType === "audio" && normalizedCodec(source.codec) === "AAC") {
    const notes: string[] = [];
    if (source.codecDelayNs) {
      const ms = (source.codecDelayNs / 1e6).toFixed(3);
      notes.push(correctedPicker || isPrivateHevcMov(profile) || profile.id === HEVC_MP4_ID
        ? `Private timing test: preserve the ${ms} ms AAC startup skip in this track’s edit list.`
        : `Preserve the ${ms} ms AAC startup skip in the ${profile.output.toUpperCase()} track edit list. Players must honor edit lists for synchronized playback.`);
    }
    if (source.languageTag) notes.push(`Source language: ${source.languageTag}.`);
    if (source.sampleRateHz) notes.push(`Source rate: ${source.sampleRateHz.toLocaleString("en-US")} Hz.`);
    return notes.length ? { ...plan, presentationNotes: notes } : plan;
  }
  if (profile.id === "mkv-to-mpeg-ts" && plan.action === "copy" && source.mediaType === "audio" &&
      normalizedCodec(source.codec) === "AAC" && source.codecDelayNs) {
    const ms = (source.codecDelayNs / 1e6).toFixed(3);
    return { ...plan, dropsAudioTrim: true, presentationNotes: [
      `MPEG-TS cannot carry the MKV instruction to skip ${ms} ms at the start of this AAC track. The compressed packets are copied, but playback may include extra audio at the start.`,
    ] };
  }
  if (source.mediaType !== "video" || (plan.action !== "copy" && plan.action !== "re-encode")) return plan;
  const iso = source.isoVideoPresentation, matroska = source.matroskaVideoPresentation;
  const rotation = iso?.rotation ?? matroska?.rotation;
  const isRemuxCopy = plan.action === "copy" && profile.route === "stream-copy" && profile.engine === "ffmpeg-remux";
  const destinationWithoutRotation = isRemuxCopy ? ROTATION_EXCLUDING_REMUX_OUTPUTS.get(profile.output) : undefined;
  const notes: string[] = [];
  if (typeof rotation === "number" && Number.isFinite(rotation) && rotation !== 0) {
    const degrees = `${Math.abs(rotation)}° ${rotation < 0 ? "clockwise" : "counterclockwise"}`;
    if (destinationWithoutRotation) {
      notes.push(`The source declares a ${degrees} display rotation. This ${destinationWithoutRotation} route drops that metadata; the copied video pixels are not rotated.`);
    } else if (isRemuxCopy && COMPATIBLE_ROTATION_COPY_PROFILES.has(profile.id)) {
      notes.push(`The source declares a ${degrees} display rotation. This route can retain compatible rotation as metadata without rotating the copied pixels; the muxer checks the actual stream.`);
    } else {
      notes.push(`The source declares a ${degrees} display rotation. This preview cannot confirm whether the chosen route will preserve or apply it.`);
    }
  } else if (rotation === "other" || matroska?.projection) {
    notes.push("The source declares a display transform or projection that is not a simple rotation. This preview cannot confirm its handling in the output.");
  }
  const otherFacts = [
    matroska?.croppedSize ? "crop" : "",
    matroska?.displaySize ? "display geometry" : iso?.pixelAspect && iso.pixelAspect[0] !== iso.pixelAspect[1] ? "pixel aspect" : "",
    iso?.color || matroska?.color ? "color" : "",
  ].filter(Boolean);
  if (otherFacts.length) {
    notes.push(`The source declares ${otherFacts.join(", ")}. This preview does not verify that the destination preserves those exact values.`);
  }
  return notes.length ? { ...plan, presentationNotes: notes } : plan;
}

function mkvCompatible(stream: SourceStreamInspection): boolean {
  const codec = normalizedCodec(stream.codec);
  if (stream.mediaType === "video") {
    return [
      "H.264",
      "HEVC",
      "MPEG-4 Part 2",
      "MPEG-2 Video",
      "VP8",
      "VP9",
      "AV1",
      "Theora",
    ].includes(codec);
  }
  if (stream.mediaType === "audio") {
    return [
      "AAC",
      "MP3",
      "Opus",
      "Vorbis",
      "FLAC",
      "ALAC",
      "PCM",
      "WMA1",
      "WMA2",
      "AMR-NB",
    ].includes(codec);
  }
  return ["SubRip", "ASS", "SSA", "WebVTT"].includes(codec);
}

function containerCodecCompatible(
  profile: ConversionProfile,
  stream: SourceStreamInspection,
): boolean {
  const codec = normalizedCodec(stream.codec);
  if (profile.output === "mkv") return mkvCompatible(stream);
  if (stream.mediaType === "subtitle") return false;
  if (profile.id === "mkv-to-mov" || profile.id === AVC_MP4_ID || profile.id === HEVC_MP4_ID)
    return stream.mediaType === "video" ? codec === (isPrivateHevcMov(profile) || profile.id === HEVC_MP4_ID ? "HEVC" : "H.264") : codec === "AAC";
  if (
    profile.input === "avi" &&
    ["3gp", "mov", "mpeg-ts"].includes(profile.output)
  ) {
    if (profile.output === "mpeg-ts") {
      return stream.mediaType === "video"
        ? codec === "H.264" || codec === "MPEG-4 Part 2"
        : codec === "AAC" || codec === "MP3";
    }
    return stream.mediaType === "video"
      ? codec === "H.264" || codec === "MPEG-4 Part 2"
      : codec === "AAC";
  }
  if (profile.output === "mpeg-ts" || profile.output === "mov") {
    return stream.mediaType === "video"
      ? codec === "H.264" || codec === "HEVC"
      : codec === "AAC";
  }
  if (profile.output === "flv" && profile.input === "avi") {
    return stream.mediaType === "video"
      ? codec === "H.264"
      : codec === "AAC" || codec === "MP3";
  }
  if (profile.output === "3gp" || profile.output === "flv") {
    return stream.mediaType === "video" ? codec === "H.264" : codec === "AAC";
  }
  if (profile.output === "avi") {
    return stream.mediaType === "video"
      ? codec === "MPEG-4 Part 2" || codec === "MPEG-2 Video"
      : codec === "MP3";
  }
  if (profile.output === "mp4") {
    if (profile.input === "avi") {
      return stream.mediaType === "video"
        ? codec === "MPEG-4 Part 2"
        : codec === "MP3";
    }
    return stream.mediaType === "video"
      ? codec === "H.264" || codec === "HEVC"
      : codec === "AAC";
  }
  return false;
}

function planAudioExtraction(
  profile: ConversionProfile,
  streams: readonly SourceStreamInspection[],
): readonly MediaStreamPlan[] {
  const requiredCodec = AUDIO_EXTRACTION_CODECS[profile.output];
  if (profile.output === "m4a") {
    return streams.map((stream, index) => {
      if (stream.mediaType !== "audio") {
        return planItem(
          stream,
          index,
          "exclude",
          "The audio-only M4A destination excludes video and subtitle streams.",
        );
      }
      const compatible = normalizedCodec(stream.codec) === requiredCodec;
      return planItem(
        stream,
        index,
        compatible ? "copy" : "reject",
        compatible
          ? "This AAC audio stream is copied without decoding or re-encoding."
          : "M4A stream copy accepts AAC audio only; an incompatible audio stream makes the fixed profile reject the conversion.",
      );
    });
  }
  let selected = false;
  const planned = streams.map((stream, index) => {
    const matches =
      stream.mediaType === "audio" &&
      normalizedCodec(stream.codec) === requiredCodec;
    if (!selected && matches) {
      selected = true;
      return planItem(
        stream,
        index,
        "copy",
        `The first compatible ${requiredCodec} audio stream is extracted without decoding or re-encoding.`,
      );
    }
    return planItem(
      stream,
      index,
      "exclude",
      stream.mediaType === "audio"
        ? `Only the first compatible ${requiredCodec} audio stream is extracted.`
        : "This audio-only destination cannot include the source stream.",
    );
  });
  if (!selected) {
    const firstAudio = planned.findIndex(
      (stream) => stream.mediaType === "audio",
    );
    if (firstAudio >= 0) {
      const stream = streams[firstAudio];
      planned[firstAudio] = planItem(
        stream,
        firstAudio,
        "reject",
        `No ${requiredCodec} audio stream was found; this lossless extraction profile rejects the source rather than transcoding another codec implicitly.`,
      );
    }
  }
  return planned;
}

function planVideoOnlyCopy(
  profile: ConversionProfile,
  streams: readonly SourceStreamInspection[],
): readonly MediaStreamPlan[] {
  const requiredCodec =
    profile.output === "h264"
      ? "H.264"
      : profile.output === "hevc"
        ? "HEVC"
        : profile.output === "m2v"
          ? "MPEG-2 Video"
          : "MPEG-4 Part 2";
  let selected = false;
  return streams.map((stream, index) => {
    if (!selected && stream.mediaType === "video") {
      selected = true;
      const compatible = normalizedCodec(stream.codec) === requiredCodec;
      return planItem(
        stream,
        index,
        compatible ? "copy" : "reject",
        compatible
          ? `The first video stream is copied losslessly as ${requiredCodec}.`
          : `The first video stream is not ${requiredCodec}; this fixed stream-copy profile will reject the conversion rather than rename or re-encode it implicitly.`,
      );
    }
    return planItem(
      stream,
      index,
      "exclude",
      "This video-only destination includes only the first non-attached video stream.",
    );
  });
}

function planContainerCopy(
  profile: ConversionProfile,
  streams: readonly SourceStreamInspection[],
): readonly MediaStreamPlan[] {
  let firstVideoSeen = false;
  let firstAudioSeen = false;
  return streams.map((stream, index) => {
    if (
      (profile.output === "3gp" || profile.output === "mov") &&
      profile.input === "avi" &&
      stream.mediaType === "audio" &&
      !containerCodecCompatible(profile, stream)
    ) {
      return planItem(
        stream,
        index,
        "exclude",
        `Only AAC audio can be packet-copied into this ${profile.output.toUpperCase()} profile; incompatible AVI audio is explicitly excluded while compatible compressed video remains unchanged.`,
      );
    }
    if (profile.output === "flv") {
      if (stream.mediaType === "video") {
        if (firstVideoSeen) {
          return planItem(
            stream,
            index,
            "exclude",
            "FLV includes only the first video stream.",
          );
        }
        firstVideoSeen = true;
      } else if (stream.mediaType === "audio") {
        if (firstAudioSeen) {
          return planItem(
            stream,
            index,
            "exclude",
            "FLV includes only the first audio stream.",
          );
        }
        firstAudioSeen = true;
      }
    }
    if (stream.mediaType === "subtitle" && profile.output !== "mkv") {
      return planItem(
        stream,
        index,
        "exclude",
        `The ${profile.output.toUpperCase()} destination does not preserve this subtitle stream.`,
      );
    }
    if (profile.output === "mkv" && stream.mediaType === "subtitle" && stream.isoSubtitleSampleEntry) {
      return stream.isoSubtitleSampleEntry === "tx3g"
        ? planItem(stream, index, "reject", "The installed Matroska stream-copy engine cannot copy this MPEG-4 Timed Text track. Subtitle re-encoding is not available in this profile.")
        : planItem(stream, index, "verify", "This subtitle uses ISO-BMFF sample framing. The native engine must verify this exact codec and packet layout; the preview cannot promise a Matroska copy.");
    }
    const compatible = containerCodecCompatible(profile, stream);
    return planItem(
      stream,
      index,
      compatible ? "copy" : "reject",
      compatible
        ? "The compressed stream is copied without decoding or re-encoding."
        : "This codec is outside the destination's certified stream-copy set; the worker will reject the conversion instead of silently transcoding or renaming it.",
    );
  });
}

const WEBM_COPY_VIDEO_CODECS = new Set(["AV1", "VP8", "VP9"]);

function planCompatibleWebmCopy(
  streams: readonly SourceStreamInspection[],
): readonly MediaStreamPlan[] {
  let firstVideoSeen = false;
  return streams.map((stream, index) => {
    const codec = normalizedCodec(stream.codec);
    if (stream.mediaType === "video" && !firstVideoSeen) {
      firstVideoSeen = true;
      if (!WEBM_COPY_VIDEO_CODECS.has(codec)) {
        return planItem(
          stream,
          index,
          "reject",
          "The first video stream is not AV1, VP8, or VP9; this fixed copy profile rejects the conversion even if a later compatible stream exists.",
        );
      }
    }
    const compatible =
      (stream.mediaType === "video" && WEBM_COPY_VIDEO_CODECS.has(codec)) ||
      (stream.mediaType === "audio" &&
        (codec === "Opus" || codec === "Vorbis"));
    return planItem(
      stream,
      index,
      compatible ? "copy" : "exclude",
      compatible
        ? "This stream is copied without decoding or re-encoding into WebM."
        : "Only AV1, VP8, or VP9 video and compatible Opus or Vorbis audio are included by this fixed WebM copy profile.",
    );
  });
}

function planIvfCopy(
  streams: readonly SourceStreamInspection[],
  mp4: boolean,
): readonly MediaStreamPlan[] {
  let firstVideoSeen = false;
  return streams.map((stream, index) => {
    const codec = normalizedCodec(stream.codec);
    if (stream.mediaType === "video" && !firstVideoSeen) {
      firstVideoSeen = true;
      const compatible = mp4 ? codec === "AV1" || codec === "VP9" : WEBM_COPY_VIDEO_CODECS.has(codec);
      return planItem(
        stream,
        index,
        compatible ? "copy" : "reject",
        compatible
          ? codec === "AV1"
            ? "The first AV1 video stream remains compressed; FFmpeg adds only the IVF temporal-delimiter framing required for AV1."
            : `The first ${codec} video stream is packet-copied byte-for-byte into IVF.`
          : mp4 ? "MP4 to IVF requires AV1 or VP9 in the first video stream. Other video codecs cannot be copied."
          : "The first video stream is not AV1, VP8, or VP9; this fixed IVF copy profile rejects the conversion even if a later compatible stream exists.",
      );
    }
    return planItem(
      stream,
      index,
      "exclude",
      mp4 ? "IVF includes only the first AV1 or VP9 video stream. This source element is excluded."
        : "IVF includes only the first non-attached AV1, VP8, or VP9 video stream; this source element is explicitly excluded.",
    );
  });
}

function planCompatibleOgvCopy(
  streams: readonly SourceStreamInspection[],
): readonly MediaStreamPlan[] {
  let firstVideoSeen = false;
  return streams.map((stream, index) => {
    const codec = normalizedCodec(stream.codec);
    if (stream.mediaType === "video" && !firstVideoSeen) {
      firstVideoSeen = true;
      if (codec !== "Theora") {
        return planItem(
          stream,
          index,
          "reject",
          "The first video stream is not Theora; this fixed OGV copy profile rejects the conversion even if a later compatible stream exists.",
        );
      }
    }
    const compatible =
      (stream.mediaType === "video" && codec === "Theora") ||
      (stream.mediaType === "audio" && codec === "Vorbis");
    return planItem(
      stream,
      index,
      compatible ? "copy" : "exclude",
      compatible
        ? "This stream is packet-copied without decoding or re-encoding into OGV."
        : "Only Theora video and Vorbis audio are included by this fixed OGV copy profile; this source element is explicitly excluded.",
    );
  });
}

function planCompatibleAviCopy(
  streams: readonly SourceStreamInspection[],
): readonly MediaStreamPlan[] {
  let firstVideoSeen = false;
  return streams.map((stream, index) => {
    const codec = normalizedCodec(stream.codec);
    if (stream.mediaType === "video" && !firstVideoSeen) {
      firstVideoSeen = true;
      if (codec !== "MPEG-4 Part 2" && codec !== "MPEG-2 Video") {
        return planItem(
          stream,
          index,
          "reject",
          "The first video stream is neither MPEG-4 Part 2 nor MPEG-2; this fixed AVI copy profile rejects the conversion even if a later compatible stream exists.",
        );
      }
    }
    const compatible =
      (stream.mediaType === "video" &&
        (codec === "MPEG-4 Part 2" || codec === "MPEG-2 Video")) ||
      (stream.mediaType === "audio" && codec === "MP3");
    return planItem(
      stream,
      index,
      compatible ? "copy" : "exclude",
      compatible
        ? "This stream is packet-copied without decoding or re-encoding into AVI."
        : "Only MPEG-4 Part 2 or MPEG-2 video and MP3 audio are included by this fixed AVI copy profile; this source element is explicitly excluded.",
    );
  });
}

function planStreamCopy(
  profile: ConversionProfile,
  streams: readonly SourceStreamInspection[],
): readonly MediaStreamPlan[] {
  if (profile.output === "webm-av1") return planCompatibleWebmCopy(streams);
  if (profile.output === "ivf") return planIvfCopy(streams, profile.input === "mp4");
  if (profile.output === "ogv") return planCompatibleOgvCopy(streams);
  if (profile.output === "avi") return planCompatibleAviCopy(streams);
  if (VIDEO_ELEMENTARY_OUTPUTS.has(profile.output)) {
    return planVideoOnlyCopy(profile, streams);
  }
  if (profile.id === "m2v-to-mpeg-ts" || profile.id === "m4v-to-mp4") {
    return planVideoOnlyCopy(
      {
        ...profile,
        output: profile.id === "m2v-to-mpeg-ts" ? "m2v" : "m4v",
      },
      streams,
    );
  }
  if (AUDIO_EXTRACTION_CODECS[profile.output]) {
    return planAudioExtraction(profile, streams);
  }
  return planContainerCopy(profile, streams);
}

function planAudioReencode(
  profile: ConversionProfile,
  streams: readonly SourceStreamInspection[],
  audioOptions?: AudioConversionOptions,
): readonly MediaStreamPlan[] {
  let selected = false;
  return streams.map((stream, index) => {
    if (!selected && stream.mediaType === "audio") {
      selected = true;
      const profileCodec = audioCodecForProfile(profile);
      const customAudio =
        audioOptions &&
        (audioOptions.codec !== "automatic" ||
          audioOptions.compression !== "automatic" ||
          audioOptions.bitRateBps !== 0 ||
          audioOptions.sampleRateHz !== 0 ||
          audioOptions.channels !== 0 ||
          audioOptions.quality !== "automatic");
      const selectedAudioSettings = customAudio
        ? [
            audioOptions.codec === "automatic"
              ? `automatic codec (${profileCodec ?? profile.output})`
              : audioOptions.codec.toUpperCase(),
            audioOptions.compression === "automatic"
              ? `automatic ${audioCompressionForCodec(profileCodec ?? "automatic") ?? "compression"}`
              : audioOptions.compression,
            audioOptions.bitRateBps
              ? `${audioOptions.bitRateBps / 1_000} kb/s`
              : "automatic bitrate",
            audioOptions.sampleRateHz
              ? `${audioOptions.sampleRateHz.toLocaleString("en-US")} Hz`
              : "automatic sample rate",
            audioOptions.channels === 1
              ? "mono"
              : audioOptions.channels === 2
                ? "stereo"
                : "automatic channel layout",
            audioOptions.quality === "automatic"
              ? "automatic quality"
              : `${audioOptions.quality} quality`,
          ].join(", ")
        : null;
      const fidelity = LOSSLESS_AUDIO_OUTPUTS.has(profile.output)
        ? selectedAudioSettings
          ? `encodes the decoded signal with lossless compression using ${selectedAudioSettings}`
          : "losslessly encodes the decoded signal"
        : selectedAudioSettings
          ? `encodes the decoded signal using ${selectedAudioSettings}`
          : "encodes the decoded signal with the certified automatic lossy settings";
      return planItem(
        stream,
        index,
        "re-encode",
        `The first audio stream is decoded and ${fidelity}; source compression losses cannot be restored.`,
      );
    }
    return planItem(
      stream,
      index,
      "exclude",
      "This fixed audio profile converts only the first audio stream.",
    );
  });
}

function planVideoReencode(
  profile: ConversionProfile,
  streams: readonly SourceStreamInspection[],
  videoOptions?: VideoConversionOptions,
): readonly MediaStreamPlan[] {
  let videoSelected = false;
  let audioSelected = false;
  const preservesOgvAudio = profile.input === "ogv";
  const privateAac = !profile.public && "privateMkvMpeg4Aac" in profile && profile.privateMkvMpeg4Aac === true;
  return streams.map((stream, index) => {
    if (privateAac) {
      const codec = normalizedCodec(stream.codec);
      if (stream.mediaType === "audio")
        return codec === "AAC" ? planItem(stream, index, "copy", "Copy AAC packets with declared startup trim.")
          : planItem(stream, index, "reject", "Only AAC audio may be copied by this private MP4 profile.");
      if (stream.mediaType === "video" && (videoSelected || !["H.264", "HEVC"].includes(codec)))
        return planItem(stream, index, "reject", "Exactly one H.264 or HEVC video track is required.");
      if (stream.mediaType !== "video")
        return planItem(stream, index, "exclude", "The private MP4 encoder excludes subtitles, attachments and other data.");
    }
    if (!videoSelected && stream.mediaType === "video") {
      videoSelected = true;
      const sourceCodec = normalizedCodec(stream.codec);
      if (!VIDEO_REENCODE_DECODER_CODECS.has(sourceCodec)) {
        return planItem(
          stream,
          index,
          "reject",
          `The selected bounded video engine has no certified ${sourceCodec} decoder; it will not pretend to re-encode this stream.`,
        );
      }
      const defaultCodec =
        profile.output === "ogv"
          ? "Theora"
          : profile.output.includes("vp9")
            ? "VP9"
            : profile.output.includes("webm")
              ? "VP8"
              : "MPEG-4 Part 2";
      const codec =
        !videoOptions || videoOptions.codec === "automatic"
          ? defaultCodec
          : videoOptions.codec === "theora"
            ? "Theora"
          : videoOptions.codec === "vp8"
            ? "VP8"
            : videoOptions.codec === "vp9"
              ? "VP9"
              : "MPEG-4 Part 2";
      const webm = profile.output.includes("webm");
      const ogv = profile.output === "ogv";
      const widthPolicy = videoOptions?.maxWidth
        ? `at most ${videoOptions.maxWidth}px wide without upscaling`
        : webm || ogv
          ? "the certified 640px no-upscale width cap"
          : "the source dimensions";
      const bitrate = videoOptions?.bitRateBps
        ? `${videoOptions.bitRateBps / 1_000} kb/s`
        : ogv
          ? "quality-based VBR (no bitrate target)"
        : webm
          ? "the certified 600 kb/s target"
          : "the certified 2,000 kb/s target";
      const frameRate = videoOptions?.frameRateFps
        ? `a ${videoOptions.frameRateFps} fps cap (never frame-rate upconversion)`
        : profile.input === "m2v"
          ? "the detected encoded MPEG-2 sequence-header frame rate"
        : profile.input === "hevc"
          ? "a reconstructed 25 fps timeline (raw HEVC has no container timestamps)"
        : profile.input === "h264"
          ? "timing reconstructed from the detected H.264 frame rate"
        : privateAac ? "source presentation timestamps"
          : "the source average frame rate";
      const quality =
        !videoOptions || videoOptions.quality === "automatic"
          ? "the fastest certified automatic quality policy"
          : videoOptions.quality === "smaller"
            ? "the smaller-file quality policy"
            : videoOptions.quality === "balanced"
              ? "the balanced quality policy"
              : "the higher-visual-quality policy";
      return planItem(
        stream,
        index,
        "re-encode",
        `The first video stream is decoded and encoded as ${codec} using ${widthPolicy}, ${bitrate}, ${frameRate}, and ${quality}.`,
      );
    }
    if (
      preservesOgvAudio &&
      !audioSelected &&
      stream.mediaType === "audio" &&
      normalizedCodec(stream.codec) === "Vorbis"
    ) {
      audioSelected = true;
      return planItem(
        stream,
        index,
        "copy",
        "The first Vorbis audio stream is preserved without a second lossy encode.",
      );
    }
    return planItem(
      stream,
      index,
      "exclude",
      preservesOgvAudio && stream.mediaType === "audio"
        ? "Only the first Vorbis audio stream is preserved by this OGV profile."
        : "This fixed video profile excludes audio, subtitles, attachments, data, and additional video streams.",
    );
  });
}

/** Private production route. This preview is not registry publication or a
 * claim that the bounded header scan sees every stream, tag or attachment. */
export function planMpeg2Conversion(
  inspection: MediaSourceInspection,
  audioOptions?: AudioConversionOptions,
  videoOptions?: VideoConversionOptions,
): MediaConversionPlan {
  const blockingReasons: string[] = [];
  try { assertMpeg2Options(audioOptions, videoOptions); }
  catch (error) { blockingReasons.push((error instanceof Error ? error.message : String(error)).slice(0, 512)); }
  const inspected = sourceStreams(inspection);
  if (inspected.length > 32) blockingReasons.push("MPEG-2 permits at most 32 source streams; oversized inventories are rejected, not silently truncated.");
  let selected = false;
  const streams = inspected.slice(0, 32).map((stream, index) => {
    const codec = normalizedCodec(stream.codec);
    // Exact decoder inventory of the current private native build, including
    // FFmpeg's H.263/VP3 dependencies. This is not an AV1 software decoder.
    if (stream.mediaType === "video" && !selected) {
      selected = true;
      if (!["H.264", "HEVC", "MPEG-4 Part 2", "MPEG-2 Video", "Theora", "VP8", "VP9", "H.263", "VP3"].includes(codec)) {
        blockingReasons.push(`The private MPEG-2 engine has no ${codec.slice(0, 128)} video decoder.`);
        return planItem({ ...stream, codec: stream.codec.slice(0, 128) }, index, "reject", "No matching native decoder; the destination will not be opened.");
      }
      for (const [name, value, maximum] of [["width", stream.width, 4096], ["height", stream.height, 2160]] as const) {
        const resizing = videoOptions?.maxWidth && (stream.width === null || stream.width > videoOptions.maxWidth);
        if (value !== null && (!Number.isSafeInteger(value) || value < 2 || value > maximum || (!resizing && value % 2)))
          blockingReasons.push(`MPEG-2 source ${name} must fit the native 2–${maximum} limit and unscaled output must be even; no undisclosed crop or resize is allowed.`);
      }
      const width = videoOptions?.maxWidth ? `an explicit ${videoOptions.maxWidth}px no-upscale width cap` : "source dimensions";
      const rate = videoOptions?.frameRateFps ? `an explicit ${videoOptions.frameRateFps} fps no-upconvert cap` : "constant source timing";
      const bitrate = (videoOptions?.bitRateBps || 4_000_000) / 1_000_000;
      const quality = videoOptions?.quality ?? "automatic";
      return planItem({ ...stream, codec: stream.codec.slice(0, 128) }, index, "re-encode",
        `The first video stream is decoded and encoded as MPEG-2 at ${bitrate} Mbps, ${width} and ${rate}, with ${quality} quantizer policy. Native checks refuse VFR, full-range input or changing dimensions; 8-bit pixel-format conversion can be lossy. Non-default controls remain qualification-only until their browser gates pass.`);
    }
    if (stream.mediaType === "audio" && ["AAC", "MP3", "ALAC"].includes(codec))
      return planItem({ ...stream, codec: stream.codec.slice(0, 128) }, index, "copy",
        "This compatible audio stream is packet-copied, not re-encoded. Native MP4 validation remains authoritative; timestamps and priming still require independent output checks. No audio encoding setting is ignored.");
    return planItem({ ...stream, codec: stream.codec.slice(0, 128) }, index, "verify",
      "The native muxer checks this companion stream for standards-compliant MP4 packet copying. If it cannot be represented, an explicit exclusion warning is emitted. No additional video, audio or subtitle encoder is implied.");
  });
  if (!selected) blockingReasons.push("MPEG-2 conversion requires a video stream from bounded source inspection.");
  return { streams, blockingReasons: [...new Set(blockingReasons)], metadataSummary:
    "Private MPEG-2 route; not public or large-file acceptance. This bounded header preview is not a complete metadata inventory. The native muxer handles compatible tags, languages, chapters and stream side data and warns about nonrepresentable streams. Encoder provenance is relabelled for freshly encoded video. Attachments/artwork have an 8 MiB aggregate guard; text metadata has 4096-entry/2 MiB guards and chapters a 1024-entry guard. Destination-specific preservation still requires independent qualification." };
}

// Shared by the public picker and the worker. Never rely on batch item 1
// to establish codec compatibility for the remaining files.
export function mkvAvcMp4SourceProblem(inspection: MediaSourceInspection | null): string | null {
  const tracks = inspection?.streams;
  if (!tracks?.some(s => s.mediaType === "video") ||
      tracks.some(s => (s.mediaType === "video" && normalizedCodec(s.codec) !== "H.264") ||
        (s.mediaType === "audio" && normalizedCodec(s.codec) !== "AAC")))
    return "This MP4 stream-copy route requires H.264 video and accepts only AAC audio. HEVC is not supported.";
  return null;
}

export function hasHevcVideo(inspection: MediaSourceInspection | null): boolean {
  return !!inspection?.streams?.some(s => s.mediaType === "video" && normalizedCodec(s.codec) === "HEVC");
}

export function privateHevcSourceProblem(inspection: MediaSourceInspection | null, container: "MP4" | "MOV"): string | null {
  const streams = inspection?.streams;
  if (!streams?.some(s => s.mediaType === "video") ||
      streams.some(s => (s.mediaType === "video" && normalizedCodec(s.codec) !== "HEVC") ||
        (s.mediaType === "audio" && normalizedCodec(s.codec) !== "AAC")))
    return `The private HEVC ${container} writer requires HEVC video and accepts only AAC audio.`;
  return null;
}

export function mkvMovSourceProblem(inspection: MediaSourceInspection | null, privateHevc = false): string | null {
  if (privateHevc) return privateHevcSourceProblem(inspection, "MOV");
  const streams = inspection?.streams;
  if (!streams?.some(s => s.mediaType === "video"))
    return "MOV requires an inspected H.264 video track in this MKV.";
  if (hasHevcVideo(inspection))
    return "MOV is unavailable for HEVC in MKV. An earlier writer changed video timing and lost AAC trim. The corrected HEVC writer exceeded the browser memory limit during repeated saves.";
  if (streams.some(s => (s.mediaType === "video" && normalizedCodec(s.codec) !== "H.264") ||
      (s.mediaType === "audio" && normalizedCodec(s.codec) !== "AAC")))
    return "MKV to MOV supports H.264 video and AAC audio only.";
  return null;
}

function videoFlacPlan(inspection: MediaSourceInspection): MediaConversionPlan {
  const source = sourceStreams(inspection);
  const streams = source.map((track, i) => {
    const codec = normalizedCodec(track.codec);
    if (track.mediaType === "video" && (codec === "H.264" || codec === "HEVC"))
      return planItem(track, i, "copy", "Copy " + codec + " video packets without re-encoding. Matroska uses millisecond timestamps.");
    if (track.mediaType === "audio" && codec === "AAC")
      return planItem(track, i, "re-encode", "Decode AAC and encode 16-bit FLAC at the decoded sample rate and speaker layout.");
    if (track.mediaType === "subtitle" && codec === "SubRip")
      return planItem(track, i, "copy", "Copy SubRip subtitle packets.");
    return planItem(track, i, "reject", "Unsupported track for video with FLAC audio.");
  });
  const blockingReasons = streams.filter(s => s.action === "reject").map(s => s.detail);
  if (["video", "audio"].some(type => streams.filter(s => s.mediaType === type).length !== 1))
    blockingReasons.push("Requires exactly one H.264 or HEVC video track and one AAC audio track.");
  return { streams, blockingReasons, metadataSummary: "Streaming Matroska: compatible tags and chapters only. No seek index or container duration." };
}

export function planMediaConversion(
  profile: ConversionProfile,
  inspection: MediaSourceInspection,
  audioOptions?: AudioConversionOptions,
  videoOptions?: VideoConversionOptions,
): MediaConversionPlan | null {
  const chapters = planChapters(profile, inspection);
  if (isVideoFlac(profile.id)) return { ...videoFlacPlan(inspection), ...planAttachments(profile, inspection), ...chapters };
  if (profile.id === MPEG2_JOB_PROFILE)
    return { ...planMpeg2Conversion(inspection, audioOptions, videoOptions), ...planAttachments(profile, inspection), ...chapters };
  if (
    profile.engine !== "ffmpeg-remux" &&
    profile.engine !== "ffmpeg-audio" &&
    profile.engine !== "ffmpeg-video"
  ) {
    return null;
  }
  const streams = sourceStreams(inspection);
  const plannedStreams =
    profile.id === VP9_MP4_ID
      ? streams.map((stream,i)=>stream.mediaType === "video" && stream.codec === "VP9"
        ? planItem(stream,i,"copy","Copy VP9 packets without re-encoding the video.")
        : stream.mediaType === "audio" && stream.codec === "Opus"
        ? planItem(stream,i,"re-encode","Decode Opus to 16-bit PCM and encode ALAC at 48 kHz, preserving channel count. Audio may grow.")
        : planItem(stream,i,"reject","Only VP9 video and optional Opus audio are accepted."))
      : profile.route === "stream-copy"
      ? planStreamCopy(profile, streams)
      : profile.engine === "ffmpeg-audio"
        ? planAudioReencode(profile, streams, audioOptions)
        : planVideoReencode(profile, streams, videoOptions);
  const blockingReasons = plannedStreams
    .filter((stream) => stream.action === "reject")
    .map((stream) =>
      profile.output === "ivf"
        ? stream.detail
        : `Stream ${stream.streamIndex + 1} (${stream.codec}) is incompatible with this fixed profile.`,
    );
  if (profile.id === VP9_MP4_ID) {
    const reason = vp9Mp4Problem(inspection);
    if (reason) blockingReasons.push(reason);
  }
  if (profile.id === AVC_MP4_ID) {
    const reason = mkvAvcMp4SourceProblem(inspection);
    if (reason) blockingReasons.push(reason);
  }
  if (profile.id === HEVC_MP4_ID) {
    const reason = privateHevcSourceProblem(inspection, "MP4");
    if (reason) blockingReasons.push(reason);
  }
  if (profile.id === "mkv-to-mov") {
    const reason = mkvMovSourceProblem(inspection, isPrivateHevcMov(profile));
    if (reason) blockingReasons.push(reason);
  }
  if (profile.id === "mkv-to-m4a" && !blockingReasons.length && mkvAacTiming(inspection) === null)
    blockingReasons.push("Cannot safely preserve AAC timing. Check the declared sample rates, startup delays and track count.");
  if (profile.id === "h264-to-mp4" && !streams[0]?.avcCopyFrameRate) {
    blockingReasons.push("MP4 needs a progressive H.264 header with usable timing and no picture reordering. Choose a timestamped source instead.");
  }
  if (isAvcWebm(profile.id) && !streams[0]?.avcEncoderFrameRate) {
    blockingReasons.push("WebM needs a progressive H.264 header with usable timing. Choose a timestamped source instead.");
  }
  if (
    profile.route === "stream-copy" &&
    profile.output === "flv" &&
    !streams.some((stream) => stream.mediaType === "video")
  ) {
    blockingReasons.push("FLV stream copy requires a video stream.");
  }
  if (
    profile.route === "stream-copy" &&
    profile.output === "flv" &&
    !streams.some((stream) => stream.mediaType === "audio")
  ) {
    blockingReasons.push("FLV stream copy requires an audio stream.");
  }
  if (
    profile.route === "stream-copy" &&
    (VIDEO_ELEMENTARY_OUTPUTS.has(profile.output) ||
      profile.id === "m2v-to-mpeg-ts" ||
      profile.id === "m4v-to-mp4" ||
      profile.output === "webm-av1" ||
      profile.output === "ivf" ||
      profile.output === "ogv" ||
      profile.output === "avi") &&
    !streams.some((stream) => stream.mediaType === "video")
  ) {
    blockingReasons.push("This profile requires a video stream.");
  }
  if (
    profile.route === "stream-copy" &&
    AUDIO_EXTRACTION_CODECS[profile.output] &&
    !plannedStreams.some((stream) => stream.action === "copy")
  ) {
    blockingReasons.push(
      `This profile requires ${AUDIO_EXTRACTION_CODECS[profile.output]} audio.`,
    );
  }
  if (
    profile.engine === "ffmpeg-audio" &&
    !streams.some((stream) => stream.mediaType === "audio")
  ) {
    blockingReasons.push("This profile requires an audio stream.");
  }
  if (
    profile.engine === "ffmpeg-video" &&
    !streams.some((stream) => stream.mediaType === "video")
  ) {
    blockingReasons.push("This profile requires a video stream.");
  }
  if (
    profile.engine === "ffmpeg-video" &&
    profile.input === "ogv" &&
    !plannedStreams.some(
      (stream) => stream.mediaType === "audio" && stream.action === "copy",
    )
  ) {
    blockingReasons.push(
      "The certified OGV video profile requires a Vorbis audio stream so audio can be copied without another lossy encode.",
    );
  }
  return {
    streams: blockingReasons.length ? plannedStreams : plannedStreams.map((plan) => withPresentationNotes(profile, streams[plan.streamIndex], plan)),
    ...planAttachments(profile, inspection),
    ...chapters,
    blockingReasons: [...new Set(blockingReasons)],
    metadataSummary: isAvcWebm(profile.id) && streams[0]?.avcEncoderFrameRate
      ? `Timestamps are reconstructed at a constant ${Number(streams[0].avcEncoderFrameRate.toFixed(6))} fps from the first H.264 header before any frame-rate cap. Variable timing and clock changes cannot be recovered. Raw video has no audio or container metadata.`
      : profile.id === "h264-to-mp4" && streams[0]?.avcCopyFrameRate
      ? `Timestamps are reconstructed at a constant ${Number(streams[0].avcCopyFrameRate.toFixed(6))} fps from the first H.264 header. Variable timing and changes of frame rate cannot be recovered. No audio or container metadata.`
      : VIDEO_ELEMENTARY_OUTPUTS.has(profile.input)
      ? "Raw video has no container metadata or audio tracks to carry over. Timestamps are reconstructed; check the selected destination's timing and descriptor limitations."
      : metadataSummary(inspection),
  };
}

function coversSource(profile: ConversionProfile, sourceBytes: number) {
  return Number.isSafeInteger(sourceBytes) && sourceBytes > 0 &&
    profile.maxTestedBytes !== null && Number.isSafeInteger(profile.maxTestedBytes) &&
    sourceBytes <= profile.maxTestedBytes;
}

// Raw AAC is a deliberate option. Never silently change the extension,
// even if an alternative can retain a declared edit or additional tracks.
export function m4aCopyAlternative(
  selected: ConversionProfile,
  candidates: readonly ConversionProfile[],
  inspections: readonly MediaSourceInspection[],
  files: readonly Pick<Blob, "size">[],
): ConversionProfile | null {
  if (selected.id !== "mkv-to-aac" || !selected.public || selected.publicationHold ||
      selected.automatedTestStatus !== "passed" || selected.route !== "stream-copy" ||
      !inspections.length || inspections.length !== files.length) return null;
  const m4a = candidates.find(p => p.id === "mkv-to-m4a" && p.input === "mkv" && p.output === "m4a" &&
    p.route === "stream-copy" && p.engine === "ffmpeg-remux" && p.public &&
    !p.publicationHold && p.automatedTestStatus === "passed");
  if (!m4a) return null;
  let benefit = false;
  for (const [index, source] of inspections.entries()) {
    const audio = source.streams?.filter(s => s.mediaType === "audio");
    if (!coversSource(m4a, files[index].size) || !audio?.length || audio.length > MAX_M4A_EDIT_TRACKS ||
        audio.some(s => s.codec !== "AAC")) return null;
    const timing = mkvAacTiming(source);
    if (!timing) return null;
    if (audio.length > 1 || timing.length) benefit = true;
  }
  return benefit ? m4a : null;
}

// Offer a destination change only on request. Don't suggest a container
// for an audio/elementary extraction or if it would discard a known track.
export function chapterCopyAlternative(
  selected: ConversionProfile,
  candidates: readonly ConversionProfile[],
  inspections: readonly MediaSourceInspection[],
  files: readonly Pick<Blob, "size">[],
): ConversionProfile | null {
  if (!selected.public || selected.publicationHold || selected.automatedTestStatus !== "passed" ||
      selected.route !== "stream-copy" || !["mpeg-ts", "mov", "3gp", "flv", "mp4"].includes(selected.output) ||
      inspections.length !== files.length || !inspections.some(i => i.chapters)) return null;
  const mkv = candidates.find(p => p.input === selected.input && p.output === "mkv" &&
    p.route === "stream-copy" && p.engine === "ffmpeg-remux" && p.public && !p.publicationHold &&
    p.automatedTestStatus === "passed");
  if (!mkv) return null;
  return inspections.every((i, index) => {
    if (!coversSource(mkv, files[index].size) || !i.streams?.some(s => s.mediaType === "video")) return false;
    // The Matroska planner also accepts other native codecs. Only suggest
    // an ISO source combination covered by the public copy evidence.
    if (!["mp4", "mov", "3gp"].includes(mkv.input) || i.streams.some(s =>
      s.mediaType === "video" ? normalizedCodec(s.codec) !== "H.264" :
        s.mediaType !== "audio" || normalizedCodec(s.codec) !== "AAC")) return false;
    const plan = planMediaConversion(mkv, i);
    return plan && !plan.blockingReasons.length && !mediaPlanHasAction(plan, "exclude") &&
      plan.streams.every(s => s.action === "copy" && !s.dropsAudioTrim);
  }) ? mkv : null;
}

function avcOpening(source: MediaSourceInspection) {
  return source.streams?.find(s => s.mediaType === "video" &&
    normalizedCodec(s.codec) === "H.264" && s.avcStartup)?.avcStartup;
}

export function mkvStartupNotice(inspections: readonly MediaSourceInspection[], profileId?: string | null): string | null {
  for (const [index, source] of inspections.entries()) {
    const sample = avcOpening(source);
    if (!sample) continue;
    const prefix = inspections.length > 1 ? `File ${index + 1}: ` : "";
    const subject = sample.blocks === 1 ? "The first H.264 block fills" :
      `The first ${sample.blocks} H.264 blocks fill`;
    return prefix + subject + " the 2 MiB timing window. " + (profileId === AVC_MP4_ID
      ? "MP4 will check up to 5 MB for frame timing without re-encoding. Copy stops if the original timestamps can’t be verified."
      : "MOV and 3GP keep the 2 MiB limit. Copy may stop if the original frame times can’t be verified.");
  }
  return null;
}

// Only for the initial suggestion, never for a destination the user picked.
// A codec match is insufficient: an extractor may silently lose the audio,
// and a successful small-file test is not a large-file qualification.
export function initialMkvCopyProfile(
  candidates: readonly ConversionProfile[],
  inspection: MediaSourceInspection,
  sourceBytes: number,
): ConversionProfile | null {
  if (!Number.isSafeInteger(sourceBytes) || sourceBytes <= 0 ||
      !inspection.streams?.some(stream => stream.mediaType === "video")) return null;
  // Only the AVC MP4 writer has the wider probe. Never fall through to a
  // different container on a high-rate opening that we cannot validate.
  const highRate = avcOpening(inspection);
  if (highRate && mkvAvcSizeProblem([{size:sourceBytes}],[inspection])) return null;
  for (const output of ["mp4", "mov", "webm-av1", "ogv", "mpeg-ts"]) {
    const profile = candidates.find(candidate =>
      candidate.input === "mkv" && candidate.output === output && candidate.route === "stream-copy" &&
      candidate.public && !candidate.publicationHold && candidate.automatedTestStatus === "passed" &&
      coversSource(candidate, sourceBytes));
    if (!profile || (highRate && profile.id !== AVC_MP4_ID)) continue;
    const plan = planMediaConversion(profile, inspection);
    if (plan && !plan.blockingReasons.length && plan.streams.every(stream =>
      stream.mediaType === "subtitle" || (stream.action === "copy" && !stream.dropsAudioTrim))) return profile;
  }
  return null;
}

export function planMediaBatch(
  profile: ConversionProfile,
  inspections: readonly MediaSourceInspection[],
  audioOptions?: AudioConversionOptions,
  videoOptions?: VideoConversionOptions,
) {
  if (inspections.length < 2) return null;
  const plans: MediaConversionPlan[] = [];
  for (const inspection of inspections) {
    const plan = planMediaConversion(profile, inspection, audioOptions, videoOptions);
    if (!plan) return null;
    plans.push(plan);
  }
  const affected = (action: MediaPlanAction) => plans.filter(plan => mediaPlanHasAction(plan, action)).length;
  const rejected = plans.filter(plan => plan.blockingReasons.length > 0);
  return {
    plans,
    rejected: rejected.length,
    firstRejected: plans.findIndex(plan => plan.blockingReasons.length > 0),
    exclusions: affected("exclude"),
    trimChanges: plans.filter(plan => plan.streams.some(s => s.dropsAudioTrim)).length,
    reencoded: affected("re-encode"),
    deferred: affected("verify"),
  };
}

// A batch has one destination profile. Never use a first-file preference
// to send the remaining files down a different or untested path.
export function initialMkvBatchProfile(
  candidates: readonly ConversionProfile[],
  inspections: readonly MediaSourceInspection[],
  files: readonly Pick<Blob, "size">[],
): ConversionProfile | null {
  if (!inspections.length || files.length !== inspections.length) return null;
  const common = candidates.filter(candidate => candidate.route === "stream-copy" &&
    inspections.every((inspection, i) => initialMkvCopyProfile([candidate], inspection, files[i].size) !== null));
  return initialMkvCopyProfile(common, inspections[0], files[0].size);
}

export function selectAutomaticMediaProfile(
  selectedProfile: ConversionProfile,
  candidates: readonly ConversionProfile[],
  inspection: MediaSourceInspection,
  sourceBytes: number,
): AutomaticMediaProfileSelection {
  const selectedPlan = planMediaConversion(selectedProfile, inspection);
  const outputFamily = mediaOutputFamily(selectedProfile.output);
  let tooLarge: ConversionProfile | undefined;

  // A generic destination means "best compatible route". Prefer a lossless
  // packet-copy profile before accepting a decode/re-encode path. Codec-specific
  // destinations such as webm-vp9 remain explicit user choices.
  if (
    selectedProfile.route === "re-encode" &&
    !isVideoFlac(selectedProfile.id) &&
    selectedProfile.output === outputFamily
  ) {
    for (const candidate of candidates) {
      if (
        !candidate.public || candidate.publicationHold || candidate.automatedTestStatus !== "passed" ||
        candidate.id === selectedProfile.id ||
        candidate.input !== selectedProfile.input ||
        candidate.route !== "stream-copy" ||
        mediaOutputFamily(candidate.output) !== outputFamily
      ) {
        continue;
      }
      const candidatePlan = planMediaConversion(candidate, inspection);
      if (!candidatePlan || candidatePlan.blockingReasons.length) continue;
      if (!coversSource(candidate, sourceBytes)) {
        tooLarge = candidate;
        continue;
      }
      return {
        profile: candidate,
        plan: candidatePlan,
        changed: true,
        reason: `The bounded source inspection found a standards-compliant ${outputFamily.toUpperCase()} stream-copy route. The converter automatically selected ${candidate.id} to preserve the compatible compressed streams without decoding or re-encoding.`,
      };
    }
  }

  if (tooLarge) {
    const limit = tooLarge.maxTestedBytes?.toLocaleString("en-US");
    return {
      profile: selectedProfile, plan: selectedPlan, changed: false,
      reason: `The compatible ${outputFamily.toUpperCase()} copy has not been verified at this file size${limit ? " (tested through " + limit + " bytes)" : ""}. No automatic switch was made. Check the stream plan before choosing a destination.`,
    };
  }

  if (
    selectedProfile.route !== "stream-copy" ||
    !selectedPlan?.blockingReasons.length
  ) {
    return {
      profile: selectedProfile,
      plan: selectedPlan,
      changed: false,
      reason: null,
    };
  }

  for (const candidate of candidates) {
    if (
      !candidate.public || candidate.publicationHold || candidate.automatedTestStatus !== "passed" ||
      candidate.id === selectedProfile.id ||
      candidate.input !== selectedProfile.input ||
      candidate.route !== "re-encode" ||
      mediaOutputFamily(candidate.output) !== outputFamily
    ) {
      continue;
    }
    const candidatePlan = planMediaConversion(candidate, inspection);
    if (!candidatePlan || candidatePlan.blockingReasons.length) continue;
    if (!coversSource(candidate, sourceBytes)) {
      tooLarge = candidate;
      continue;
    }
    return {
      profile: candidate,
      plan: candidatePlan,
      changed: true,
      reason: `The bounded source inspection found that ${selectedProfile.id} cannot copy every required stream into ${outputFamily.toUpperCase()}. The converter automatically selected the certified ${candidate.id} decode-and-re-encode fallback.`,
    };
  }

  return {
    profile: selectedProfile,
    plan: selectedPlan,
    changed: false,
    reason: tooLarge
      ? `No compatible ${outputFamily.toUpperCase()} encoding fallback has been verified at this file size. The requested copy cannot proceed.`
      : null,
  };
}
