import { AVC_WEBM_LIMIT } from "./avc-webm.ts";
import { MP4_IVF_LIMITS } from "./mp4-ivf.ts";
import { VIDEO_FLAC_INPUTS } from "./video-flac-qualification.ts";
import { AVC_MP4_ID, AVC_MP4_LIMIT, AVC_WIDE_LIMIT } from "./mkv-iso-clock-qualification.ts";
import { isTimedTextQualification, MKV_SUBRIP_ID, MKV_SUBRIP_LIMIT, TIMED_TEXT_QUALIFICATION_INPUTS } from "./timed-text-qualification.ts";

export type EngineId =
  | "compression-stream"
  | "bzip2-wasm"
  | "xz-wasm"
  | "compression-codec-pipeline"
  | "archive-codec-pipeline"
  | "libarchive7z-wasm"
  | "archive-browser"
  | "document-stream"
  | "ebook-stream"
  | "odf-stream"
  | "presentation-stream"
  | "spreadsheet-stream"
  | "subtitle-stream"
  | "records-stream"
  | "xml-stream"
  | "image-browser"
  | "svg-browser"
  | "libtiff-wasm"
  | "libjxl-wasm"
  | "libjxl-encoder-wasm"
  | "libaom-avif-encoder-wasm"
  | "libavif-wasm"
  | "ffmpeg-remux"
  | "ffmpeg-audio"
  | "ffmpeg-video";

export type FormatCategory =
  | "compression"
  | "archive"
  | "subtitle"
  | "data"
  | "document"
  | "ebook"
  | "presentation"
  | "spreadsheet"
  | "image"
  | "video"
  | "audio";

export interface FormatDefinition {
  id: string;
  label: string;
  extensions: readonly string[];
  mimeTypes: readonly string[];
  category: FormatCategory;
}

export type AutomatedTestStatus = "passed" | "pending" | "failed";

export interface ConversionProfile {
  id: string;
  input: string;
  output: string;
  engine: EngineId;
  route: "stream" | "stream-copy" | "re-encode";
  browserRequirements: readonly string[];
  cpuClass: "low" | "medium" | "high";
  memoryClass: "bounded-low" | "bounded-medium";
  metadataLimitations: readonly string[];
  fidelityLimitations: readonly string[];
  maxTestedBytes: number | null;
  automatedTestStatus: AutomatedTestStatus;
  public: boolean;
  /** Temporary publication withdrawal; implementation/requalification remains required. */
  publicationHold?: {
    title: string;
    reason: string;
    evidenceFiles: readonly string[];
  };
}

export const boundedAudioArtworkDisclosure =
  "The first attached JPEG or PNG cover is packet-copied without decoding when it is at most 4 MiB, at most 4096 pixels on each side, and at most 16 megapixels.";
export const boundedAudioArtworkExclusions =
  "Additional pictures, unsupported image codecs, oversized or malformed pictures, and artwork the destination cannot represent are explicitly excluded with warnings.";

function withBoundedAudioArtworkDisclosure(
  profile: ConversionProfile,
): ConversionProfile {
  if (profile.output !== "mp3" && profile.output !== "flac") return profile;
  return {
    ...profile,
    metadataLimitations: [
      ...profile.metadataLimitations,
      boundedAudioArtworkDisclosure,
      boundedAudioArtworkExclusions,
    ],
  };
}

const legacyContainerWebmEvidence = {
  "3gp": 146_854_522,
  "mpeg-ts": 150_441_548,
  flv: 146_903_539,
} as const;

function legacyContainerWebmProfile(
  input: "3gp" | "mpeg-ts" | "flv",
  vp9: boolean,
): ConversionProfile {
  const codec = vp9 ? "VP9" : "VP8";
  return {
    id: `${input}-to-webm${vp9 ? "-vp9" : ""}`,
    input,
    output: vp9 ? "webm-vp9" : "webm",
    engine: "ffmpeg-video",
    route: "re-encode",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "high",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      "The certified input combination is H.264 video with AAC audio; other container codec combinations require separately verified routes.",
      "Only the first non-attached video stream is converted; audio, subtitles, data, additional streams, and chapters are explicitly excluded.",
      "Variable frame timing and rotation side data are not preserved; output uses the average source frame rate.",
      "Compatible aspect-ratio, color, stream, and general metadata are copied where WebM can represent them.",
    ],
    fidelityLimitations: [
      `H.264 video is decoded, downscaled to at most 640 pixels wide, and encoded as lossy ${codec} at 600 kbit/s${vp9 ? " in realtime mode" : ""} with no lookahead.`,
    ],
    maxTestedBytes: legacyContainerWebmEvidence[input],
    automatedTestStatus: "passed",
    public: true,
  };
}

function aviWebmProfile(vp9: boolean): ConversionProfile {
  const codec = vp9 ? "VP9" : "VP8";
  return {
    id: `avi-to-webm${vp9 ? "-vp9" : ""}`,
    input: "avi",
    output: vp9 ? "webm-vp9" : "webm",
    engine: "ffmpeg-video",
    route: "re-encode",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "high",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      "The certified input combination is MPEG-4 Part 2 video with MP3 audio; other AVI codec combinations require separately verified routes.",
      "Only the first non-attached video stream is converted; audio, subtitles, data, additional streams, and chapters are explicitly excluded.",
      "Variable frame timing and rotation side data are not preserved; output uses the average source frame rate.",
      "Compatible aspect-ratio, color, stream, and general metadata are copied where WebM can represent them.",
    ],
    fidelityLimitations: [
      `MPEG-4 Part 2 video is decoded, downscaled to at most 640 pixels wide, and encoded as lossy ${codec} at 600 kbit/s${vp9 ? " in realtime mode" : ""} with no lookahead.`,
    ],
    maxTestedBytes: 159_500_442,
    automatedTestStatus: "passed",
    public: true,
  };
}

function containerFlacProfile(
  input: "mkv" | "mp4" | "mov" | "3gp" | "mpeg-ts" | "flv" | "avi" | "ogv",
): ConversionProfile {
  const sourceCodec =
    input === "avi"
      ? "MP3"
      : input === "ogv"
        ? "Vorbis"
        : input === "3gp"
          ? "AAC or AMR-NB"
          : "AAC";
  const evidence = {
    mkv: 146_855_294,
    mp4: 146_854_557,
    mov: 146_854_612,
    "3gp": 156_907_373,
    "mpeg-ts": 150_441_548,
    flv: 146_903_486,
    avi: 159_500_442,
    ogv: 137_218_662,
  }[input];
  return {
    id: `${input}-to-flac`,
    input,
    output: "flac",
    engine: "ffmpeg-audio",
    route: "re-encode",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "medium",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      `The certified input combination uses ${sourceCodec} audio; other audio codecs require separately verified extraction routes.`,
      "Only the first audio stream is converted; video, subtitles, non-artwork attachments, data, additional audio streams, and chapters are explicitly excluded.",
      "Compatible text and language metadata are copied where FLAC can represent them; container-specific fields are excluded.",
    ],
    fidelityLimitations: [
      `FLAC losslessly preserves the decoded signed 16-bit ${sourceCodec} representation but cannot restore information already discarded by ${sourceCodec} compression.`,
    ],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: true,
  };
}

type StandaloneAiffInput =
  "m4a" | "aac" | "amr" | "mp3" | "flac" | "wav" | "wma" | "ogg" | "opus";

const standaloneAiffEvidence: Record<StandaloneAiffInput, number | null> = {
  m4a: 140_941_469,
  aac: 134_367_785,
  amr: 134_229_414,
  mp3: 50_401_224,
  flac: 138_185_686,
  wav: 153_600_106,
  wma: 142_503_082,
  ogg: 144_431_506,
  opus: 147_964_541,
};

function standaloneAiffProfile(input: StandaloneAiffInput): ConversionProfile {
  const sourceCodec = {
    m4a: "AAC or 16-bit ALAC",
    aac: "AAC in ADTS",
    amr: "AMR-NB",
    mp3: "MP3",
    flac: "FLAC",
    wav: "signed 16-bit little-endian PCM WAV",
    wma: "WMA2",
    ogg: "Vorbis in Ogg",
    opus: "Opus in Ogg",
  }[input];
  const losslessInput = input === "flac" || input === "wav";
  const evidence = standaloneAiffEvidence[input];
  return {
    id: `${input}-to-aiff`,
    input,
    output: "aiff",
    engine: "ffmpeg-audio",
    route: "re-encode",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "medium",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      `The certified input codec is ${sourceCodec}.`,
      "Only the first audio stream is converted; chapters, artwork, attachments, additional streams, and container-specific metadata are explicitly excluded.",
      "AIFF native chunks can represent title, author, copyright, and comment, but source mappings are incomplete. In the audited M4A case title and comment survived, artist was omitted despite AIFF's AUTH field, and album, genre, date, and track were not represented. Stream-scoped source tags and language remain unverified or unsupported.",
    ],
    fidelityLimitations: losslessInput
      ? [
          "Output is signed 16-bit big-endian PCM; source samples above 16 bits are reduced to 16 bits.",
        ]
      : [
          `${sourceCodec} is decoded to signed 16-bit big-endian PCM; AIFF cannot restore information already discarded by lossy source encoding.`,
        ],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: true,
  };
}

type ContainerAiffInput =
  "mkv" | "mp4" | "mov" | "mpeg-ts" | "flv" | "avi" | "ogv" | "webm";

const containerAiffEvidence: Record<ContainerAiffInput, number | null> = {
  mkv: 146_855_294,
  mp4: 146_854_557,
  mov: 146_854_612,
  "mpeg-ts": 150_441_548,
  flv: 146_903_486,
  avi: 159_500_442,
  ogv: 137_218_662,
  webm: 222_941_314,
};

function containerAiffProfile(input: ContainerAiffInput): ConversionProfile {
  const sourceCodec = {
    mkv: "AAC in Matroska",
    mp4: "AAC in MP4",
    mov: "AAC in QuickTime MOV",
    "mpeg-ts": "AAC in MPEG-TS",
    flv: "AAC in FLV",
    avi: "MP3 in AVI",
    ogv: "Vorbis in Ogg Video",
    webm: "Opus in WebM",
  }[input];
  const evidence = containerAiffEvidence[input];
  return {
    id: `${input}-to-aiff`,
    input,
    output: "aiff",
    engine: "ffmpeg-audio",
    route: "re-encode",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "medium",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      `The certified input combination uses ${sourceCodec}; other audio codecs require separately verified routes.`,
      "Only the first audio stream is converted; video, subtitles, attachments, data, chapters, artwork, additional audio streams, and container-specific metadata are explicitly excluded.",
      "AIFF native chunks can represent title, author, copyright, and comment, but source mappings are incomplete. In the audited M4A case title and comment survived, artist was omitted despite AIFF's AUTH field, and album, genre, date, and track were not represented. Stream-scoped source tags and language remain unverified or unsupported.",
    ],
    fidelityLimitations: [
      `${sourceCodec} is decoded to signed 16-bit big-endian PCM; AIFF cannot restore information already discarded by the lossy source codec.`,
      "Layouts above stereo are downmixed to stereo; the certified mono sources preserve their source sample rate and channel count.",
    ],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: evidence !== null,
  };
}

type ContainerAmrOutputInput = Exclude<ContainerAiffInput, "webm">;

const containerAmrOutputEvidence: Record<
  ContainerAmrOutputInput,
  number | null
> = {
  mkv: 145_730_306,
  mp4: 145_729_798,
  mov: 145_729_853,
  "mpeg-ts": 149_289_672,
  flv: 145_778_223,
  avi: 159_500_442,
  ogv: null,
};

const containerAudioSourceCodec: Record<ContainerAmrOutputInput, string> = {
  mkv: "AAC in Matroska",
  mp4: "AAC in MP4",
  mov: "AAC in QuickTime MOV",
  "mpeg-ts": "AAC in MPEG-TS",
  flv: "AAC in FLV",
  avi: "MP3 in AVI",
  ogv: "Vorbis in Ogg Video",
};

function containerAmrOutputProfile(
  input: ContainerAmrOutputInput,
): ConversionProfile {
  const sourceCodec = containerAudioSourceCodec[input];
  const evidence = containerAmrOutputEvidence[input];
  return {
    id: `${input}-to-amr`,
    input,
    output: "amr",
    engine: "ffmpeg-audio",
    route: "re-encode",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "medium",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      `The certified input combination uses ${sourceCodec}; other audio codecs require separately verified routes.`,
      "Only the first audio stream is converted; video, subtitles, attachments, data, chapters, artwork, additional audio streams, and container-specific metadata are explicitly excluded.",
      "Raw AMR-NB output does not preserve source metadata or artwork.",
    ],
    fidelityLimitations: [
      `${sourceCodec} is downmixed and resampled to 8 kHz mono before lossy 12.2 kb/s AMR-NB encoding; this voice profile is not transparent for music.`,
    ],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "failed" : "passed",
    public: evidence !== null,
  };
}

type LegacyContainerAacOutputInput = Extract<
  ContainerAmrOutputInput,
  "avi" | "ogv"
>;

const legacyContainerAacOutputEvidence: Record<
  LegacyContainerAacOutputInput,
  number | null
> = {
  avi: 159_500_442,
  ogv: 137_218_662,
};

function legacyContainerAacOutputProfile(
  input: LegacyContainerAacOutputInput,
): ConversionProfile {
  const sourceCodec = containerAudioSourceCodec[input];
  const evidence = legacyContainerAacOutputEvidence[input];
  return {
    id: `${input}-to-aac`,
    input,
    output: "aac",
    engine: "ffmpeg-audio",
    route: "re-encode",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "medium",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      `The certified input combination uses ${sourceCodec}; other audio codecs require separately verified routes.`,
      "Only the first audio stream is converted; video, subtitles, attachments, data, chapters, artwork, additional audio streams, and container-specific metadata are explicitly excluded.",
      "Raw ADTS AAC output does not preserve source metadata or artwork.",
    ],
    fidelityLimitations: [
      `${sourceCodec} is decoded and lossily re-encoded as AAC-LC; this cannot restore source information.`,
      "The certified mono source retains its standard sample rate and one channel at 128 kb/s.",
    ],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: evidence !== null,
  };
}

type ContainerLossyAudioInput =
  "mp4" | "mov" | "mpeg-ts" | "flv" | "avi" | "ogv";
type ContainerLossyAudioOutput = "mp3" | "opus" | "ogg";

const containerLossyAudioEvidence: Record<string, number | null> = {
  "mp4-to-opus": 145_729_798,
  "mov-to-opus": 145_729_853,
  "mpeg-ts-to-opus": 149_289_672,
  "flv-to-opus": 145_778_223,
  "avi-to-opus": 159_500_442,
  "ogv-to-opus": 137_218_662,
  "mp4-to-ogg": 145_729_798,
  "mov-to-ogg": 145_729_853,
  "mpeg-ts-to-ogg": 149_289_672,
  "flv-to-ogg": 145_778_223,
  "avi-to-ogg": 159_500_442,
  "ogv-to-mp3": 137_218_662,
};

function containerLossyAudioProfile(
  input: ContainerLossyAudioInput,
  output: ContainerLossyAudioOutput,
): ConversionProfile {
  const id = `${input}-to-${output}`;
  const sourceCodec = containerAudioSourceCodec[input];
  const outputDescription = {
    mp3: "128 kb/s mono MP3",
    opus: "64 kb/s VBR mono Opus in Ogg",
    ogg: "quality-4 mono Vorbis in Ogg",
  }[output];
  const evidence = containerLossyAudioEvidence[id];
  return {
    id,
    input,
    output,
    engine: "ffmpeg-audio",
    route: "re-encode",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "medium",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      `The certified input combination uses ${sourceCodec}; other audio codecs require separately verified routes.`,
      output === "mp3"
        ? "Only the first audio stream is converted; video, subtitles, non-artwork attachments, data, chapters, additional audio streams, and container-specific metadata are explicitly excluded."
        : "Only the first audio stream is converted; video, subtitles, attachments, data, chapters, artwork, additional audio streams, and container-specific metadata are explicitly excluded.",
      output === "mp3"
        ? "Compatible text tags are mapped to ID3 where possible; stream language and container-only fields may not be retained."
        : "Compatible text tags are copied into Ogg comments where possible; stream language and container-only fields may not be retained.",
    ],
    fidelityLimitations: [
      `${sourceCodec} is decoded and lossily re-encoded as ${outputDescription}; this cannot restore source information.`,
      output === "mp3"
        ? "The certified mono source is normalized to a LAME-supported rate through 48 kHz."
        : output === "opus"
          ? "The measured fastest libopus complexity setting preserves supported source rates through 48 kHz and signals the standard 48 kHz Opus clock."
          : "Reference libvorbis quality 4 preserves source rates through 48 kHz.",
    ],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: evidence !== null,
  };
}

const containerM4aSourceCodec = {
  avi: "MP3 in AVI",
  ogv: "Vorbis in Ogg Video",
  webm: "Opus in WebM",
} as const;

const containerM4aEvidence: Record<
  keyof typeof containerM4aSourceCodec,
  number
> = {
  avi: 159_500_442,
  ogv: 137_218_662,
  webm: 222_941_314,
};

function containerM4aProfile(
  input: keyof typeof containerM4aSourceCodec,
): ConversionProfile {
  const evidence = containerM4aEvidence[input];
  const sourceCodec = containerM4aSourceCodec[input];
  return {
    id: `${input}-to-m4a`,
    input,
    output: "m4a",
    engine: "ffmpeg-audio",
    route: "re-encode",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "medium",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      `The certified input combination uses ${sourceCodec}; other audio codecs require separately verified routes.`,
      "Only the first audio stream is converted; video, subtitles, attachments, data, chapters, artwork, additional audio streams, and container-specific metadata are explicitly excluded.",
      "Compatible text tags are copied where M4A can represent them; source stream language and container-only fields may not be retained.",
    ],
    fidelityLimitations: [
      `${sourceCodec} is decoded and lossily re-encoded as AAC-LC in fragmented M4A; this cannot restore source information.`,
      "The fastest certified AAC coder settings preserve standard source rates through 48 kHz and encode at 128 kb/s mono or 192 kb/s stereo.",
    ],
    maxTestedBytes: evidence,
    automatedTestStatus: "passed",
    public: true,
  };
}

const threeGpAmrExtractionProfile: ConversionProfile = {
  id: "3gp-to-amr",
  input: "3gp",
  output: "amr",
  engine: "ffmpeg-remux",
  route: "stream-copy",
  browserRequirements: [
    "WebAssembly",
    "SharedArrayBuffer",
    "cross-origin isolation",
    "File System Access",
  ],
  cpuClass: "low",
  memoryClass: "bounded-low",
  metadataLimitations: [
    "The certified input combination uses AMR-NB audio in 3GP; AAC and other audio codecs require separately verified routes.",
    "Only the first AMR-NB audio stream is copied; video, subtitles, attachments, data, chapters, artwork, additional audio streams, and container metadata are explicitly excluded.",
    "Raw AMR-NB output cannot represent 3GP metadata or language tags.",
  ],
  fidelityLimitations: [
    "Compressed 8 kHz mono AMR-NB packets are copied without decoding or re-encoding, so their encoded audio content is unchanged.",
  ],
  maxTestedBytes: 156_907_373,
  automatedTestStatus: "passed",
  public: true,
};

type WebmAudioOutput = "wav" | "flac" | "amr" | "mp3" | "aac";

const webmAudioOutputEvidence: Record<WebmAudioOutput, number | null> = {
  wav: 222_941_314,
  flac: 222_941_314,
  amr: 222_941_314,
  mp3: 222_941_314,
  aac: 222_941_314,
};

function webmAudioOutputProfile(output: WebmAudioOutput): ConversionProfile {
  const outputDescription = {
    wav: "signed 16-bit little-endian PCM WAV",
    flac: "lossless 16-bit FLAC",
    amr: "12.2 kb/s AMR-NB voice audio",
    mp3: "128 kb/s mono MP3",
    aac: "128 kb/s mono AAC-LC in ADTS",
  }[output];
  const evidence = webmAudioOutputEvidence[output];
  return {
    id: `webm-to-${output}`,
    input: "webm",
    output,
    engine: "ffmpeg-audio",
    route: "re-encode",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "medium",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      "The certified input is AV1 video with one 48 kHz mono Opus audio stream in WebM; other WebM audio codecs require separate evidence.",
      output === "flac" || output === "mp3"
        ? "Only the first audio stream is converted; video, subtitles, non-artwork attachments, data, chapters, additional streams, and container-specific metadata are explicitly excluded."
        : "Only the first audio stream is converted; video, subtitles, attachments, data, chapters, artwork, additional streams, and container-specific metadata are explicitly excluded.",
      output === "flac"
        ? "Compatible text and language metadata are copied where FLAC can represent them."
        : output === "mp3"
          ? "Compatible text tags are mapped to ID3 where possible; WebM-only fields are excluded."
          : output === "wav"
            ? "WebM metadata and artwork are excluded because this bounded PCM WAV profile does not preserve them."
            : "Raw AMR-NB and ADTS outputs do not preserve WebM metadata or artwork.",
    ],
    fidelityLimitations: [
      output === "wav" || output === "flac"
        ? `Opus is decoded to ${outputDescription}; this preserves the decoded 16-bit representation but cannot restore information already discarded by Opus.`
        : output === "amr"
          ? "Opus is downmixed and resampled to 8 kHz mono before lossy AMR-NB encoding; this voice profile is not transparent for music."
          : `Opus is decoded and lossily re-encoded as ${outputDescription}; this cannot restore source information.`,
      output === "wav" || output === "flac"
        ? "The certified mono source retains its 48 kHz sample rate and channel count."
        : output === "amr"
          ? "Output is fixed to one 8 kHz mono channel."
          : "The certified mono source retains its 48 kHz rate and one channel.",
    ],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: evidence !== null,
  };
}

type StandaloneAmrOutputInput = Exclude<StandaloneAiffInput, "amr"> | "aiff";

const standaloneAmrOutputEvidence: Record<
  StandaloneAmrOutputInput,
  number | null
> = {
  m4a: 140_941_469,
  aac: 134_367_785,
  mp3: 50_401_224,
  flac: 138_185_686,
  wav: 153_600_106,
  wma: 142_503_082,
  aiff: 201_600_102,
  ogg: 144_431_506,
  opus: 147_964_541,
};

function standaloneAmrOutputProfile(
  input: StandaloneAmrOutputInput,
): ConversionProfile {
  const sourceCodec = {
    m4a: "AAC or 16-bit ALAC",
    aac: "AAC in ADTS",
    mp3: "MP3",
    flac: "FLAC",
    wav: "signed 16-bit little-endian PCM WAV",
    wma: "WMA2",
    aiff: "signed 16-bit big-endian PCM AIFF",
    ogg: "Vorbis in Ogg",
    opus: "Opus in Ogg",
  }[input];
  const evidence = standaloneAmrOutputEvidence[input];
  return {
    id: `${input}-to-amr`,
    input,
    output: "amr",
    engine: "ffmpeg-audio",
    route: "re-encode",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "medium",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      `The certified input codec is ${sourceCodec}.`,
      "Only the first audio stream is converted; chapters, artwork, attachments, additional streams, and source metadata are explicitly excluded.",
      "AMR-NB output is fixed to one 8 kHz mono voice channel at 12.2 kb/s.",
    ],
    fidelityLimitations: [
      `${sourceCodec} is downmixed and resampled to 8 kHz mono before lossy AMR-NB encoding; this voice profile is not transparent for music.`,
    ],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: evidence !== null,
  };
}

type StandaloneMp3OutputInput = Exclude<StandaloneAiffInput, "mp3"> | "aiff";

const standaloneMp3OutputEvidence: Record<
  StandaloneMp3OutputInput,
  number | null
> = {
  m4a: 140_941_469,
  aac: 134_367_785,
  amr: 134_229_414,
  flac: 138_185_686,
  wav: 153_600_106,
  wma: 142_503_082,
  aiff: 201_600_102,
  ogg: 144_431_506,
  opus: 147_964_541,
};

function standaloneMp3OutputProfile(
  input: StandaloneMp3OutputInput,
): ConversionProfile {
  const sourceCodec = {
    m4a: "AAC or 16-bit ALAC",
    aac: "AAC in ADTS",
    amr: "8 kHz mono AMR-NB",
    flac: "FLAC",
    wav: "signed 16-bit little-endian PCM WAV",
    wma: "WMA2",
    aiff: "signed 16-bit big-endian PCM AIFF",
    ogg: "Vorbis in Ogg",
    opus: "Opus in Ogg",
  }[input];
  const evidence = standaloneMp3OutputEvidence[input];
  return {
    id: `${input}-to-mp3`,
    input,
    output: "mp3",
    engine: "ffmpeg-audio",
    route: "re-encode",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "medium",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      `The certified input codec is ${sourceCodec}.`,
      "Only the first audio stream is converted; chapters, non-artwork attachments, and additional streams are explicitly excluded.",
      "Compatible text tags are mapped to ID3 where possible; stream language and container-specific fields may not be retained.",
      "Mono output is fixed at 128 kb/s and one channel; stereo output is fixed at 192 kb/s and at most two channels.",
    ],
    fidelityLimitations: [
      `${sourceCodec} is decoded and lossily encoded as MP3; the output is normalized to a LAME-supported 32, 44.1, or 48 kHz rate for a broadly compatible bitrate profile.`,
    ],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: true,
  };
}

type StandaloneAacOutputInput = Exclude<StandaloneAiffInput, "aac"> | "aiff";

const standaloneAacOutputEvidence: Record<
  StandaloneAacOutputInput,
  number | null
> = {
  m4a: 140_941_469,
  amr: 134_229_414,
  mp3: 50_401_224,
  flac: 138_185_686,
  wav: 153_600_106,
  wma: 142_503_082,
  aiff: 201_600_102,
  ogg: 144_431_506,
  opus: 147_964_541,
};

function standaloneAacOutputProfile(
  input: StandaloneAacOutputInput,
): ConversionProfile {
  const sourceCodec = {
    m4a: "AAC or 16-bit ALAC",
    amr: "8 kHz mono AMR-NB",
    mp3: "MP3",
    flac: "FLAC",
    wav: "signed 16-bit little-endian PCM WAV",
    wma: "WMA2",
    aiff: "signed 16-bit big-endian PCM AIFF",
    ogg: "Vorbis in Ogg",
    opus: "Opus in Ogg",
  }[input];
  const evidence = standaloneAacOutputEvidence[input];
  return {
    id: `${input}-to-aac`,
    input,
    output: "aac",
    engine: "ffmpeg-audio",
    route: "re-encode",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "medium",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      `The certified input codec is ${sourceCodec}.`,
      "Only the first audio stream is converted; chapters, artwork, attachments, additional streams, and all source tags are explicitly excluded because raw ADTS cannot represent them.",
      "Mono output is fixed at 128 kb/s and one channel; stereo output is fixed at 192 kb/s and at most two channels.",
    ],
    fidelityLimitations: [
      `${sourceCodec} is decoded and lossily encoded as AAC-LC with FFmpeg's measured fast-search coder; standard source rates from 8 through 48 kHz are preserved, while nonstandard or higher rates are rounded up or capped to the nearest supported rate through 48 kHz.`,
      "The fastest certified profile disables TNS, PNS, intensity-stereo, and M/S-stereo tools after comparative ASDR testing found no quality regression on the reference program and WMA fixtures.",
    ],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: evidence !== null,
  };
}

type StandaloneOpusOutputInput = Exclude<StandaloneAiffInput, "opus"> | "aiff";

const standaloneOpusOutputEvidence: Record<
  StandaloneOpusOutputInput,
  number | null
> = {
  m4a: 140_941_469,
  aac: 134_367_785,
  amr: 134_229_414,
  mp3: 50_401_224,
  flac: 138_185_686,
  wav: 153_600_106,
  wma: 142_503_082,
  aiff: 201_600_102,
  ogg: 144_431_506,
};

function standaloneOpusOutputProfile(
  input: StandaloneOpusOutputInput,
): ConversionProfile {
  const sourceCodec = {
    m4a: "AAC or 16-bit ALAC",
    aac: "AAC in ADTS",
    amr: "8 kHz mono AMR-NB",
    mp3: "MP3",
    flac: "FLAC",
    wav: "signed 16-bit little-endian PCM WAV",
    wma: "WMA2",
    aiff: "signed 16-bit big-endian PCM AIFF",
    ogg: "Vorbis in Ogg",
  }[input];
  const evidence = standaloneOpusOutputEvidence[input];
  return {
    id: `${input}-to-opus`,
    input,
    output: "opus",
    engine: "ffmpeg-audio",
    route: "re-encode",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "medium",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      `The certified input codec is ${sourceCodec}.`,
      "Only the first audio stream is converted; chapters, artwork, attachments, and additional streams are explicitly excluded.",
      "Compatible text tags are copied into Ogg comments where possible; stream language and container-specific fields may not be retained.",
      "Mono output targets 64 kb/s VBR and one channel; stereo output targets 128 kb/s VBR and at most two channels.",
    ],
    fidelityLimitations: [
      `${sourceCodec} is decoded and lossily encoded as Opus with the measured fastest libopus complexity setting; supported 8, 12, 16, 24, and 48 kHz source rates are preserved, while unsupported or higher rates are rounded up or capped through 48 kHz.`,
      "Complexity 0 was retained only after comparative ASDR testing found no quality regression against complexity 5 or 10 on the protected reference source.",
    ],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: evidence !== null,
  };
}

type StandaloneVorbisOutputInput =
  Exclude<StandaloneAiffInput, "ogg"> | "aiff" | "amr-wb";

const standaloneVorbisOutputEvidence: Record<
  StandaloneVorbisOutputInput,
  number | null
> = {
  m4a: 140_941_469,
  aac: 134_367_785,
  amr: 134_229_414,
  "amr-wb": 137_420_809,
  mp3: 50_401_224,
  flac: 138_185_686,
  wav: 153_600_106,
  wma: 142_503_082,
  aiff: 201_600_102,
  opus: 147_964_541,
};

function standaloneVorbisOutputProfile(
  input: StandaloneVorbisOutputInput,
): ConversionProfile {
  const sourceCodec = {
    m4a: "AAC or 16-bit ALAC",
    aac: "AAC in ADTS",
    amr: "8 kHz mono AMR-NB",
    "amr-wb": "16 kHz mono AMR-WB in 3GP/ISOBMFF .awb",
    mp3: "MP3",
    flac: "FLAC",
    wav: "signed 16-bit little-endian PCM WAV",
    wma: "WMA2",
    aiff: "signed 16-bit big-endian PCM AIFF",
    opus: "Opus in Ogg",
  }[input];
  // Old Opus q4 stress evidence cannot qualify a changed automatic q7 policy.
  // Keep the exact route private until new repeat/stress/recovery evidence exists.
  const evidence = input === "opus" ? null : standaloneVorbisOutputEvidence[input];
  return {
    id: `${input}-to-ogg`,
    input,
    output: "ogg",
    engine: "ffmpeg-audio",
    route: "re-encode",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "medium",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      `The certified input codec is ${sourceCodec}.`,
      "Only the first audio stream is converted; chapters, artwork, attachments, and additional streams are explicitly excluded.",
      "Compatible text tags are copied into Vorbis comments where possible; stream language and container-specific fields may not be retained.",
      input === "opus"
        ? "Automatic now uses reference libvorbis quality 7; the previous quality-4 default failed the additional-generation fidelity gate. Public requalification is pending; at most two channels."
        : "Output uses the measured quality-4 reference libvorbis VBR profile and at most two channels.",
    ],
    fidelityLimitations: [
      `${sourceCodec} is decoded and lossily encoded as Vorbis; source sample rates through 48 kHz are preserved and higher rates are capped at 48 kHz.`,
      input === "opus"
        ? "The existing quality-7 control passed a small full-PCM comparison where quality 4 failed; this is not a fastest-policy or large-file memory claim. Explicit quality choices remain unchanged."
        : "Reference libvorbis quality 4 was retained after comparative speed, output-size, and ASDR testing rejected FFmpeg's slower experimental native encoder and the lower-fidelity quality-3 setting.",
    ],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: evidence !== null,
  };
}

type ThreeGpAmrOutput = "aiff" | "mp3" | "opus" | "ogg";

function threeGpAmrOutputProfile(output: ThreeGpAmrOutput): ConversionProfile {
  const outputDescription = {
    aiff: "signed 16-bit big-endian PCM AIFF",
    mp3: "32 kb/s mono MP3",
    opus: "64 kb/s mono Opus in Ogg",
    ogg: "quality-4 mono Vorbis in Ogg",
  }[output];
  const rateDescription = {
    aiff: "the source sample rate (8 kHz for AMR-NB or 48 kHz for the certified AAC-LC variant)",
    mp3: "the source 8 kHz sample rate",
    opus: "the source 8 kHz rate internally; Ogg signals the standard 48 kHz Opus clock",
    ogg: "the source 8 kHz sample rate",
  }[output];
  return {
    id: `3gp-to-${output}`,
    input: "3gp",
    output,
    engine: "ffmpeg-audio",
    route: "re-encode",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "medium",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      output === "aiff"
        ? "The certified input variants are a 3GP container whose first audio stream is either 8 kHz mono AMR-NB or 48 kHz mono AAC-LC; other codecs require separate evidence."
        : "The certified input is a 3GP container whose first audio stream is 8 kHz mono AMR-NB; AAC-in-3GP retains its separately tested routes.",
      "The 128 MiB-class bounded profile uses a genuine 720-second H.264/AMR-NB 3GP and traverses the large interleaved video payload; pathological multi-hour files with millions of audio packets and packet-count-sized indexes remain excluded.",
      output === "mp3"
        ? "Only the first audio stream is converted; video, subtitles, data, chapters, and additional streams are explicitly excluded."
        : "Only the first audio stream is converted; video, subtitles, data, chapters, artwork, and additional streams are explicitly excluded.",
      `Output is ${outputDescription}; compatible text tags are copied only where the destination can represent them.`,
    ],
    fidelityLimitations: [
      output === "aiff"
        ? "AMR-NB or AAC-LC is decoded to signed 16-bit PCM; AIFF cannot restore information already discarded by the source codec."
        : `AMR-NB is decoded and lossily encoded as ${outputDescription}; this cannot restore source information.`,
      `The bounded encoder uses ${rateDescription} and one channel without unnecessary high-rate upsampling.`,
    ],
    maxTestedBytes: 156_907_373,
    automatedTestStatus: "passed",
    public: true,
  };
}

type StandaloneWmaInput =
  "m4a" | "aac" | "amr-wb" | "mp3" | "aiff" | "ogg" | "opus";

function standaloneWmaOutputProfile(
  input: StandaloneWmaInput,
): ConversionProfile {
  const evidence: Record<StandaloneWmaInput, number | null> = {
    m4a: 140_941_469,
    aac: 134_367_785,
    "amr-wb": 137_420_809,
    mp3: 136_002_312,
    aiff: 201_600_102,
    ogg: 144_431_506,
    opus: 147_964_541,
  };
  const inputDescription = {
    m4a: "AAC or ALAC in M4A",
    aac: "raw AAC-LC ADTS",
    "amr-wb": "mono 16 kHz AMR-WB in 3GP/ISOBMFF .awb",
    mp3: "MP3",
    aiff: "signed 16-bit PCM AIFF",
    ogg: "Ogg Vorbis",
    opus: "Ogg Opus",
  }[input];
  return {
    id: `${input}-to-wma`,
    input,
    output: "wma",
    engine: "ffmpeg-audio",
    route: "re-encode",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "medium",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      `The certified input is ${inputDescription}; other codec variants require separate evidence.`,
      "Only the first audio stream is converted; artwork, chapters, and container-only metadata are excluded.",
      "Compatible text tags are copied into ASF where representable.",
    ],
    fidelityLimitations: [
      input === "amr-wb"
        ? "AMR-WB is resampled to 32 kHz and encoded as mono WMA2 at 64 kbit/s using the fastest quality-valid measured speech policy."
        : "Audio is resampled to 48 kHz when needed and encoded as lossy WMA2 at 320 kbit/s; layouts above stereo are downmixed to stereo.",
      input === "aiff"
        ? "Lossless PCM input becomes lossy WMA2."
        : `WMA2 adds another lossy generation to ${inputDescription}${input === "m4a" ? " when its codec is AAC; ALAC input becomes lossy" : ""}.`,
    ],
    maxTestedBytes: evidence[input],
    automatedTestStatus: evidence[input] === null ? "pending" : "passed",
    public: evidence[input] !== null,
  };
}

type ContainerWmaInput =
  "mkv" | "mp4" | "mov" | "3gp" | "mpeg-ts" | "flv" | "avi" | "ogv" | "webm";

const containerWmaEvidence: Record<ContainerWmaInput, number | null> = {
  mkv: 146_855_294,
  mp4: 146_854_557,
  mov: 146_854_612,
  "3gp": 146_854_456,
  "mpeg-ts": 150_441_548,
  flv: 146_903_486,
  avi: 159_500_442,
  ogv: 137_218_662,
  webm: 222_941_314,
};

function containerWmaOutputProfile(
  input: ContainerWmaInput,
): ConversionProfile {
  const inputDescription = {
    mkv: "AAC in Matroska",
    mp4: "AAC in MP4",
    mov: "AAC in QuickTime MOV",
    "3gp": "AAC in 3GP",
    "mpeg-ts": "AAC in MPEG-TS",
    flv: "AAC in FLV",
    avi: "MP3 in AVI",
    ogv: "Vorbis in Ogg Video",
    webm: "Opus in WebM",
  }[input];
  const evidence = containerWmaEvidence[input];
  return {
    id: `${input}-to-wma`,
    input,
    output: "wma",
    engine: "ffmpeg-audio",
    route: "re-encode",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "medium",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      `The certified input is ${inputDescription}; other codec variants require separate evidence.`,
      "Only the first audio stream is converted; video, subtitles, attachments, data, chapters, artwork, and additional streams are explicitly excluded.",
      "Compatible text and language tags are copied into ASF where representable; container-specific metadata is excluded.",
    ],
    fidelityLimitations: [
      "Audio is resampled to 48 kHz when needed and encoded as lossy WMA2 at 320 kbit/s; layouts above stereo are downmixed to stereo.",
      `WMA2 adds another lossy generation to ${inputDescription}.`,
    ],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: evidence !== null,
  };
}

const h264ElementaryEvidence = {
  "h264-to-mp4": 145_801_019,
  "h264-to-webm": AVC_WEBM_LIMIT,
  "h264-to-webm-vp9": AVC_WEBM_LIMIT,
  "mkv-to-h264": 146_855_294,
  "mp4-to-h264": 146_854_557,
  "mov-to-h264": 146_854_612,
  "3gp-to-h264": 146_854_456,
  "mpeg-ts-to-h264": 150_441_548,
  "flv-to-h264": 146_903_486,
} as const satisfies Record<string, number | null>;

function h264InputProfile(
  output: "mp4" | "webm" | "webm-vp9",
): ConversionProfile {
  const id = `h264-to-${output}` as keyof typeof h264ElementaryEvidence;
  const evidence = h264ElementaryEvidence[id];
  const webm = output !== "mp4";
  const codec = output === "webm-vp9" ? "VP9" : "VP8";
  return {
    id,
    input: "h264",
    output,
    engine: webm ? "ffmpeg-video" : "ffmpeg-remux",
    route: webm ? "re-encode" : "stream-copy",
    browserRequirements: [
      "WebAssembly",
      ...(webm ? ["WebAssembly JSPI", "Web Workers", "BYOB byte streams"] : []),
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: webm ? "high" : "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      "The input is a single Annex B H.264 elementary video stream with no audio, subtitles, chapters, attachments, or general container metadata.",
      webm
        ? "WebM reconstructs constant timing from the first progressive H.264 sequence clock. Variable timing and clock changes cannot be recovered. A lower frame-rate cap drops pictures."
        : "MP4 reconstructs a constant rate from one progressive H.264 sequence clock. Variable timing, clock changes and reordered pictures are not supported.",
      webm
        ? "Compatible aspect-ratio and color descriptors are copied where WebM can represent them."
        : "Compatible video descriptors are copied into fragmented MP4.",
    ],
    fidelityLimitations: webm
      ? [
          `H.264 is decoded and re-encoded as lossy ${codec} by default. The default width limit is 640 pixels without upscaling and the default target is 600 kbit/s. Both are adjustable.`,
        ]
      : [],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: true,
  };
}

function hevcInputProfile(output: "webm" | "webm-vp9"): ConversionProfile {
  const codec = output === "webm-vp9" ? "VP9" : "VP8";
  const passed = output === "webm";
  return {
    id: `hevc-to-${output}`,
    input: "hevc",
    output,
    engine: "ffmpeg-video",
    route: "re-encode",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "high",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      "The input is a single Annex B HEVC/H.265 elementary video stream with no audio, subtitles, chapters, attachments, or general container metadata.",
      "Raw Annex B has no container presentation timestamps, so frame timing is reconstructed at FFmpeg's explicit 25 fps raw-HEVC demuxer default.",
      "Compatible aspect-ratio and color descriptors are copied where WebM can represent them.",
    ],
    fidelityLimitations: [
      `HEVC video is decoded, downscaled to at most 640 pixels wide, and encoded as lossy ${codec} at 600 kbit/s${output === "webm-vp9" ? " in realtime mode" : ""} with no lookahead; timing is normalized to 25 fps.`,
    ],
    maxTestedBytes: passed ? 134_752_786 : null,
    automatedTestStatus: passed ? "passed" : "failed",
    public: passed,
  };
}

function containerH264Profile(
  input: "mkv" | "mp4" | "mov" | "3gp" | "mpeg-ts" | "flv",
): ConversionProfile {
  const id = `${input}-to-h264` as keyof typeof h264ElementaryEvidence;
  const evidence = h264ElementaryEvidence[id];
  return {
    id,
    input,
    output: "h264",
    engine: "ffmpeg-remux",
    route: "stream-copy",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      "The certified input combination uses H.264 video; other video codecs require a separately verified conversion route.",
      "Only the first non-attached H.264 video stream is extracted; audio, subtitles, attachments, data, additional video streams, and chapters are explicitly excluded.",
      "An H.264 elementary stream cannot preserve container packet timestamps, general metadata, language tags, rotation metadata, or chapter timing; playback timing is reconstructed from the detected elementary frame rate.",
    ],
    fidelityLimitations: [],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: true,
  };
}

const hevcElementaryEvidence = {
  "mkv-to-hevc": 148_952_609,
  "mp4-to-hevc": 149_251_863,
  "mov-to-hevc": 149_251_969,
  "mpeg-ts-to-hevc": 157_710_004,
} as const satisfies Record<string, number | null>;

function containerHevcProfile(
  input: "mkv" | "mp4" | "mov" | "mpeg-ts",
): ConversionProfile {
  const id = `${input}-to-hevc` as keyof typeof hevcElementaryEvidence;
  const evidence = hevcElementaryEvidence[id];
  return {
    id,
    input,
    output: "hevc",
    engine: "ffmpeg-remux",
    route: "stream-copy",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      "The certified input combination uses HEVC video; other video codecs require a separately verified conversion route.",
      "Only the first non-attached HEVC video stream is extracted; audio, subtitles, attachments, data, additional video streams, and chapters are explicitly excluded.",
      "An HEVC elementary stream cannot preserve container packet timestamps, general metadata, language tags, rotation metadata, or chapter timing; playback timing is reconstructed from the detected elementary frame rate.",
    ],
    fidelityLimitations: [],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: true,
  };
}

const matroskaCopyEvidence = {
  "mp4-to-mkv": 147_136_623,
  "mov-to-mkv": 147_136_647,
  "3gp-to-mkv": 146_854_522,
  "mpeg-ts-to-mkv": 150_441_548,
  "flv-to-mkv": 146_903_539,
  "avi-to-mkv": 159_500_442,
  "webm-to-mkv": 222_941_314,
  "ogv-to-mkv": 137_218_662,
} as const satisfies Record<string, number | null>;

function containerMatroskaProfile(
  input: "mp4" | "mov" | "3gp" | "mpeg-ts" | "flv" | "avi" | "webm" | "ogv",
): ConversionProfile {
  const id = `${input}-to-mkv` as keyof typeof matroskaCopyEvidence;
  const evidence = matroskaCopyEvidence[id];
  return {
    id,
    input,
    output: "mkv",
    engine: "ffmpeg-remux",
    route: "stream-copy",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      "The certified codec combinations are H.264/AAC in MP4, MOV, 3GP, MPEG-TS, and FLV; MPEG-4 Part 2/MP3 in AVI; AV1/Opus in WebM; and Theora/Vorbis in OGV.",
      "Compatible video, audio, subtitle, attachment, chapter, stream, and general metadata are copied without re-encoding.",
      "Up to eight bounded JPEG or PNG attached pictures (4 MiB, 4,096 pixels per side, and 16 megapixels each; 8 MiB total) are copied byte-for-byte into native Matroska attachments. FFmpeg-compatible players expose the primary cover attachment as an attached picture; unsupported, oversized, or excess pictures are explicitly excluded.",
      input === "avi"
        ? "AVI uses five-second/5 MiB Matroska clusters plus a compact cue index because FFmpeg live mode writes invalid VFW duration metadata; the measured indexed route preserves accurate duration and seeking within the certified memory ceiling."
        : "The bounded live-Matroska layout omits a duration field and cue index so muxer memory cannot grow with file duration; sequential playback remains valid, while accurate seeking or displayed duration may require a player scan.",
    ],
    fidelityLimitations: [],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: true,
  };
}

const containerMpegTsEvidence = {
  "mkv-to-mpeg-ts": 147_131_071,
  "mp4-to-mpeg-ts": 147_136_623,
  "mov-to-mpeg-ts": 147_136_646,
  "3gp-to-mpeg-ts": 146_854_522,
  "flv-to-mpeg-ts": 146_903_539,
  "avi-to-mpeg-ts": 159_500_442,
} as const satisfies Record<string, number | null>;

function containerMpegTsProfile(
  input: "mkv" | "mp4" | "mov" | "3gp" | "flv" | "avi",
): ConversionProfile {
  const id = `${input}-to-mpeg-ts` as keyof typeof containerMpegTsEvidence;
  const evidence = containerMpegTsEvidence[id];
  return {
    id,
    input,
    output: "mpeg-ts",
    engine: "ffmpeg-remux",
    route: "stream-copy",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      input === "avi"
        ? "The certified AVI input accepts H.264 or MPEG-4 Part 2 video with AAC or MP3 audio and packet-copies compatible streams without re-encoding; other codecs require a separately verified route."
        : "The certified inputs contain H.264 or HEVC video with AAC audio; other codecs require a separately verified route.",
      input === "avi"
        ? "Compatible video and audio streams are copied without re-encoding. AVI stream language tags, subtitles, attachments, attached pictures, chapters, dispositions, display rotation, and general container metadata are explicitly excluded because this MPEG-TS profile cannot preserve them reliably."
        : "All compatible video and audio streams are copied without re-encoding; compatible stream language tags and explicit H.264 color fields are preserved. Subtitles, attachments, attached pictures, chapters, dispositions, display rotation, and general container metadata are explicitly excluded because this MPEG-TS profile cannot preserve them reliably.",
      "MPEG-TS starts on a transport timestamp offset and cannot carry MKV, MP4 or MOV AAC priming metadata. Extra audio may play at the start even though compressed AAC access units are unchanged.",
      ...(input === "avi"
        ? ["Direct saves temporarily stage the converted MPEG-TS in browser-private storage, then copy it to the selected destination through one backpressured 256 KiB buffer and delete the temporary file on success, cancellation, or failure. Sufficient temporary storage quota is required."]
        : []),
    ],
    fidelityLimitations: input === "mkv" ? [
      "MPEG-TS copy from MKV is limited to the tested input size per file. A 2.96 GB run exceeded the 250 MiB browser memory limit. One optimized save passed, but repeated saves remain unverified.",
    ] : [],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: evidence !== null,
  };
}

const containerThreeGpEvidence = {
  "mkv-to-3gp": 163_327_853,
  "mp4-to-3gp": 147_136_621,
  "mov-to-3gp": 147_136_645,
  "mpeg-ts-to-3gp": 150_441_548,
  "flv-to-3gp": 146_903_539,
  "avi-to-3gp": 159_500_442,
} as const satisfies Record<string, number | null>;

const mkvIsoTimingLimit =
  "H.264 and AAC packet copy preserves declared AAC startup trim using an edit list. Players must honor track edits. Missing initial decode times require verifiable frame order within a bounded prefix; ambiguous timing is rejected. Some track flags and custom tags may not transfer.";

function containerThreeGpProfile(
  input: "mkv" | "mp4" | "mov" | "mpeg-ts" | "flv" | "avi",
): ConversionProfile {
  const id = `${input}-to-3gp` as keyof typeof containerThreeGpEvidence;
  const evidence = containerThreeGpEvidence[id];
  return {
    id,
    input,
    output: "3gp",
    engine: "ffmpeg-remux",
    route: "stream-copy",
    browserRequirements: [
      "WebAssembly",
      ...(input === "mkv" ? ["WebAssembly JSPI", "Web Workers", "BYOB byte streams"] : []),
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      input === "avi"
        ? "Certified AVI input accepts H.264 or MPEG-4 Part 2 video and packet-copies it without re-encoding. AAC audio is retained when present; incompatible AVI audio, including MP3, is explicitly excluded. Other video codecs require a separately verified route."
        : "The certified inputs contain H.264 video with AAC audio; other codecs require a separately verified route.",
      input === "avi"
        ? "Compatible compressed video and AAC streams are copied without re-encoding; incompatible AVI audio is explicitly excluded. Compatible stream language tags, display rotation, aspect, and color fields are preserved; subtitles, attachments, attached pictures, chapters, and unsupported container metadata are explicitly excluded."
        : "All compatible video and audio streams are copied without re-encoding; compatible stream language tags, display rotation, aspect, and color fields are preserved; subtitles, attachments, attached pictures, chapters, and unsupported container metadata are explicitly excluded.",
      "When a media type has no source-default track, the bounded 3GP muxer marks its first compatible track as default; compressed payloads are unchanged.",
      "The bounded fragmented-3GP layout avoids duration-sized muxer indexes. Some older players may need to scan fragments before displaying an accurate duration or seeking.",
      ...(input === "avi"
        ? ["Direct saves stage the converted 3GP in browser-private storage, then copy it to the selected destination through one 256 KiB buffer and delete the temporary file on success, cancellation, or failure. Sufficient temporary storage quota is required."]
        : []),
    ],
    fidelityLimitations: input === "mkv" ? [mkvIsoTimingLimit] : [],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: evidence !== null,
  };
}

const containerMovEvidence = {
  "mkv-to-mov": 163_327_853,
  "mp4-to-mov": 147_136_624,
  "3gp-to-mov": 146_854_522,
  "mpeg-ts-to-mov": 150_441_548,
  "flv-to-mov": 146_903_539,
  "avi-to-mov": 159_500_442,
} as const satisfies Record<string, number | null>;

function containerMovProfile(
  input: "mkv" | "mp4" | "3gp" | "mpeg-ts" | "flv" | "avi",
): ConversionProfile {
  const id = `${input}-to-mov` as keyof typeof containerMovEvidence;
  const evidence = containerMovEvidence[id];
  return {
    id,
    input,
    output: "mov",
    engine: "ffmpeg-remux",
    route: "stream-copy",
    browserRequirements: [
      "WebAssembly",
      ...(input === "mkv" ? ["WebAssembly JSPI", "Web Workers", "BYOB byte streams"] : []),
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      input === "avi"
        ? "Certified AVI input accepts H.264 or MPEG-4 Part 2 video and packet-copies it without re-encoding. AAC audio is retained when present; incompatible AVI audio, including MP3, is explicitly excluded. Other video codecs require a separately verified route."
        : input === "mkv"
          ? "MKV to MOV requires H.264 video with AAC audio. HEVC is withheld because repeated saves exceeded the browser memory limit."
          : "The certified inputs contain H.264 or HEVC video with AAC audio; other codecs require a separately verified route.",
      input === "avi"
        ? "Compatible compressed video and AAC streams are copied without re-encoding; incompatible AVI audio is explicitly excluded. Compatible stream language/general tags, display rotation, aspect, and color fields are preserved; subtitles, attachments, attached pictures, chapters, and unsupported metadata are explicitly excluded."
        : "All compatible video and audio streams are copied without re-encoding; compatible stream language/general tags, display rotation, aspect, and color fields are preserved; subtitles, attachments, attached pictures, chapters, and unsupported metadata are explicitly excluded.",
      "When a media type has no source-default track, the bounded MOV muxer marks its first compatible track as default; compressed payloads are unchanged.",
      "The bounded fragmented-QuickTime layout avoids duration-sized muxer indexes. Some players may need to scan fragments before displaying an accurate duration or seeking.",
    ],
    fidelityLimitations: input === "mkv" ? [mkvIsoTimingLimit] : [],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: evidence !== null,
  };
}

const containerFlvEvidence = {
  "mkv-to-flv": 147_131_070,
  "mp4-to-flv": 147_136_622,
  "mov-to-flv": 147_136_646,
  "3gp-to-flv": 146_854_522,
  "mpeg-ts-to-flv": 150_441_548,
  "avi-to-flv": 145_328_774,
} as const satisfies Record<string, number | null>;

function containerFlvProfile(
  input: "mkv" | "mp4" | "mov" | "3gp" | "mpeg-ts" | "avi",
): ConversionProfile {
  const id = `${input}-to-flv` as keyof typeof containerFlvEvidence;
  const evidence = containerFlvEvidence[id];
  return {
    id,
    input,
    output: "flv",
    engine: "ffmpeg-remux",
    route: "stream-copy",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      input === "avi"
        ? "Certified AVI input accepts H.264 video with AAC or MP3 audio and packet-copies both streams without re-encoding; other codecs require a separately verified route."
        : "The certified inputs contain H.264 video with AAC audio; other codecs require a separately verified route.",
      input === "avi"
        ? "FLV carries only the first H.264 video stream and first compatible AAC or MP3 audio stream without re-encoding. AVI language tags, additional streams, subtitles, attachments, attached pictures, chapters, display rotation, and unsupported general metadata are explicitly excluded."
        : "FLV carries only the first H.264 video stream and first AAC audio stream without re-encoding; compatible H.264 color fields and supported title metadata are preserved. Additional streams, subtitles, attachments, attached pictures, chapters, language tags, display rotation, and unsupported general metadata are explicitly excluded.",
      "The FLV trailer seeks back only to update fixed-size duration and file-size metadata; output memory remains bounded independently of total duration and file size.",
    ],
    fidelityLimitations: [],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: evidence !== null,
  };
}

const mpeg2ElementaryEvidence = {
  "m2v-to-mpeg-ts": 136_166_136,
  "mkv-to-m2v": 136_294_704,
  "mp4-to-m2v": 136_284_917,
  "mov-to-m2v": 136_284_843,
  "avi-to-m2v": 136_465_056,
  "mpeg-ts-to-m2v": 142_273_136,
} as const satisfies Record<string, number | null>;

function mpeg2TransportProfile(): ConversionProfile {
  const evidence = mpeg2ElementaryEvidence["m2v-to-mpeg-ts"];
  return {
    id: "m2v-to-mpeg-ts",
    input: "m2v",
    output: "mpeg-ts",
    engine: "ffmpeg-remux",
    route: "stream-copy",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      "The input is a single MPEG-2 elementary video stream with no audio, subtitles, chapters, attachments, or general container metadata.",
      "Frame timestamps are synthesized from the detected elementary-stream frame rate before MPEG-TS muxing.",
      "The output is a video-only transport stream; adding or converting audio requires a separately verified profile.",
    ],
    fidelityLimitations: [],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: true,
  };
}

function containerMpeg2Profile(
  input: "mkv" | "mp4" | "mov" | "avi" | "mpeg-ts",
): ConversionProfile {
  const id = `${input}-to-m2v` as keyof typeof mpeg2ElementaryEvidence;
  const evidence = mpeg2ElementaryEvidence[id];
  return {
    id,
    input,
    output: "m2v",
    engine: "ffmpeg-remux",
    route: "stream-copy",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      "The certified input combination uses MPEG-2 video; other video codecs require a separately verified conversion route.",
      "Only the first non-attached MPEG-2 video stream is extracted; audio, subtitles, attachments, data, additional video streams, and chapters are explicitly excluded.",
      "An MPEG-2 elementary stream cannot preserve container packet timestamps, general metadata, language tags, rotation metadata, or chapter timing; playback timing is reconstructed from the detected elementary frame rate.",
    ],
    fidelityLimitations: [],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: true,
  };
}

const m4vElementaryEvidence = {
  "m4v-to-mp4": 179_609_473,
  "mkv-to-m4v": 180_576_319,
  "mp4-to-m4v": 179_625_218,
  "mov-to-m4v": 179_625_169,
  "avi-to-m4v": 179_650_578,
  "3gp-to-m4v": 173_294_378,
} as const satisfies Record<string, number | null>;

function m4vMp4Profile(): ConversionProfile {
  const evidence = m4vElementaryEvidence["m4v-to-mp4"];
  return {
    id: "m4v-to-mp4",
    input: "m4v",
    output: "mp4",
    engine: "ffmpeg-remux",
    route: "stream-copy",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      "The input is a single MPEG-4 Part 2 elementary video stream with no audio, subtitles, chapters, attachments, or general container metadata.",
      "Frame timestamps are reconstructed from the elementary stream before fragmented MP4 muxing.",
      "The output is video-only; adding or converting audio requires a separately verified profile.",
    ],
    fidelityLimitations: [],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: true,
  };
}

function containerM4vProfile(
  input: "mkv" | "mp4" | "mov" | "avi" | "3gp",
): ConversionProfile {
  const id = `${input}-to-m4v` as keyof typeof m4vElementaryEvidence;
  const evidence = m4vElementaryEvidence[id];
  return {
    id,
    input,
    output: "m4v",
    engine: "ffmpeg-remux",
    route: "stream-copy",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      "The certified input combination uses MPEG-4 Part 2 video; other video codecs require a separately verified conversion route.",
      "Only the first non-attached MPEG-4 Part 2 video stream is extracted; audio, subtitles, attachments, data, additional video streams, and chapters are explicitly excluded.",
      "An M4V elementary stream cannot preserve container packet timestamps, general metadata, language tags, rotation metadata, or chapter timing; playback timing is reconstructed from the encoded video headers.",
      ...(["3gp", "mp4", "mov"].includes(input) ? [
        "Requires an unambiguous mp4v description and a visual layer header in the video or its decoder configuration. Players may estimate a different average frame rate. Keep a container if precise timing matters.",
      ] : []),
    ],
    fidelityLimitations: [],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: evidence !== null,
  };
}

const av1WebmEvidence = {
  "mkv-to-webm-av1": 222_942_211,
  "mp4-to-webm-av1": 170_433_726,
} as const satisfies Record<string, number | null>;

function av1WebmProfile(
  input: "mkv" | "mp4",
): ConversionProfile {
  const id = `${input}-to-webm-av1` as keyof typeof av1WebmEvidence;
  const evidence = av1WebmEvidence[id];
  return {
    id,
    input,
    output: "webm-av1",
    engine: "ffmpeg-remux",
    route: "stream-copy",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      "The first non-attached video stream must be AV1, VP8, or VP9. All compatible WebM video streams and Opus or Vorbis audio streams are copied without re-encoding.",
      "Incompatible video or audio, subtitles, attachments, data streams, and chapters are explicitly excluded with warnings.",
      "Compatible stream dispositions, language tags, codec descriptors, and general metadata are copied where WebM can represent them.",
      ...(input === "mp4"
        ? [
            "MP4 Opus priming is read from the first compressed audio packet within a fixed 2 MiB or 4,096-packet prefetch ceiling and represented as WebM CodecDelay; audio payloads are not decoded or re-encoded.",
          ]
        : []),
      "The bounded live-WebM layout omits a duration field and cue index so muxer memory cannot grow with file duration; players can still decode sequentially but may need to scan before seeking accurately.",
    ],
    fidelityLimitations: input === "mkv" ? [
      "WebM stream copy from MKV is limited to the tested input size per file. A 5.38 GB run exceeded the 250 MiB browser memory limit.",
    ] : [],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: evidence !== null,
  };
}

const ivfExtractionEvidence = {
  mkv: 170_427_228,
  webm: 170_426_767,
  mp4: MP4_IVF_LIMITS.VP9,
} as const satisfies Record<"mkv" | "webm" | "mp4", number>;

function ivfExtractionProfile(
  input: keyof typeof ivfExtractionEvidence,
): ConversionProfile {
  return {
    id: `${input}-to-ivf`,
    input,
    output: "ivf",
    engine: "ffmpeg-remux",
    route: "stream-copy",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      input === "mp4"
        ? `The first non-attached video stream must be AV1 (MP4 limit ${MP4_IVF_LIMITS.AV1.toLocaleString("en-US")} bytes) or VP9 (MP4 limit ${MP4_IVF_LIMITS.VP9.toLocaleString("en-US")} bytes). Other codecs are rejected.`
        : "The first non-attached video stream must be AV1, VP8, or VP9; an incompatible first video stream is rejected even if a later stream is compatible.",
      "Audio, subtitles, attachments, data, additional video streams, chapters, language, rotation, aspect-ratio, color, and general container metadata are explicitly excluded because IVF cannot represent them.",
      "IVF has one fixed frame-rate time base. A valid average source frame rate is required, and variable frame timing is normalized to that rate.",
    ],
    fidelityLimitations: [
      `${input === "mp4" ? "VP9" : "VP8 and VP9"} compressed packets are copied byte-for-byte. AV1 remains compressed and is not decoded or re-encoded, but FFmpeg adds the temporal-delimiter OBU framing required by its IVF path; independently decoded frames remain exact.`,
    ],
    maxTestedBytes: ivfExtractionEvidence[input],
    automatedTestStatus: "passed",
    public: true,
  };
}

const ivfInputEvidence = {
  "ivf-to-webm": 169_519_329,
  "ivf-to-mkv": 169_519_329,
} as const;

function ivfInputProfile(output: "webm-av1" | "mkv"): ConversionProfile {
  const webm = output === "webm-av1";
  const id = webm ? "ivf-to-webm" : "ivf-to-mkv";
  return {
    id,
    input: "ivf",
    output,
    engine: "ffmpeg-remux",
    route: "stream-copy",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      "The IVF stream must contain AV1, VP8, or VP9 video. It is packet-copied without video decoding or re-encoding.",
      `IVF contains one video stream and no audio, subtitles, attachments, chapters, language tags, rotation, or general metadata, so the ${webm ? "WebM" : "Matroska"} output cannot restore those absent elements.`,
      webm
        ? "The bounded live-WebM layout omits a duration field and cue index so muxer memory cannot grow with file duration; players can still decode sequentially but may need to scan before seeking accurately."
        : "The bounded live-Matroska layout omits a duration field and cue index so muxer memory cannot grow with file duration; sequential playback remains valid, while accurate seeking or displayed duration may require a player scan.",
    ],
    fidelityLimitations: [
      "VP8 and VP9 compressed packets are copied byte-for-byte. AV1 remains compressed and is not decoded or re-encoded, but FFmpeg normalizes temporal-delimiter OBU framing when moving between IVF and Matroska-family containers; independently decoded frames remain exact.",
    ],
    maxTestedBytes: ivfInputEvidence[id],
    automatedTestStatus: "passed",
    public: true,
  };
}

const mp3ExtractionEvidence = {
  mkv: 181_340_062,
  mp4: 181_344_111,
  mov: 181_344_078,
  avi: 182_803_272,
  "mpeg-ts": 185_645_300,
  flv: 181_377_794,
} as const satisfies Record<string, number | null>;

function containerMp3Profile(
  input: keyof typeof mp3ExtractionEvidence,
): ConversionProfile {
  const evidence = mp3ExtractionEvidence[input];
  return {
    id: `${input}-to-mp3`,
    input,
    output: "mp3",
    engine: "ffmpeg-remux",
    route: "stream-copy",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      "The first compatible MP3 audio stream is copied without decoding or re-encoding; a source without MP3 audio is rejected rather than transcoded implicitly.",
      "Video, subtitles, attachments, data, chapters, and additional or incompatible audio streams are explicitly excluded with warnings.",
      "Compatible text metadata is mapped to ID3 where the MP3 muxer can represent it; container timing, stream language, and container-specific fields may not be retained.",
    ],
    fidelityLimitations: [],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: true,
  };
}

const aacExtractionEvidence = {
  mkv: 2_958_573_265,
  mp4: 146_854_557,
  mov: 146_854_612,
  "3gp": 146_854_456,
  "mpeg-ts": 150_441_548,
  flv: 146_903_486,
} as const satisfies Record<string, number | null>;

function containerAacProfile(
  input: keyof typeof aacExtractionEvidence,
): ConversionProfile {
  const evidence = aacExtractionEvidence[input];
  return {
    id: `${input}-to-aac`,
    input,
    output: "aac",
    engine: "ffmpeg-remux",
    route: "stream-copy",
    browserRequirements: [
      "WebAssembly",
      ...(input === "mkv" ? ["WebAssembly JSPI", "Web Workers", "BYOB byte streams"] : []),
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      "The first compatible AAC audio stream is copied without decoding or re-encoding; a source without AAC audio is rejected rather than transcoded implicitly.",
      "Video, subtitles, attachments, data, chapters, and additional or incompatible audio streams are explicitly excluded with warnings.",
      "Compatible general text metadata is written as ID3v2 where raw ADTS AAC can represent it; container timing, stream language, artwork, dispositions, and container-specific fields are not retained.",
    ],
    fidelityLimitations: input === "mkv" ? [
      "Raw AAC cannot carry MKV startup trim. Extra audio may play at the start. For AAC-only audio tracks, M4A can keep multiple tracks and their declared startup trim.",
    ] : [],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: true,
  };
}

const oggAudioExtractionEvidence = {
  "mkv-to-ogg": 222_125_242,
  "webm-to-ogg": 222_124_822,
  "ogv-to-ogg": 137_218_662,
  "mkv-to-opus": 222_942_211,
  "webm-to-opus": 222_941_314,
} as const satisfies Record<string, number | null>;

function containerOggAudioProfile(
  input: "mkv" | "webm" | "ogv",
  output: "ogg" | "opus",
): ConversionProfile {
  const id = `${input}-to-${output}` as keyof typeof oggAudioExtractionEvidence;
  const evidence = oggAudioExtractionEvidence[id];
  const codec = output === "ogg" ? "Vorbis" : "Opus";
  return {
    id,
    input,
    output,
    engine: "ffmpeg-remux",
    route: "stream-copy",
    browserRequirements: [
      "WebAssembly",
      "SharedArrayBuffer",
      "cross-origin isolation",
      "File System Access",
    ],
    cpuClass: "low",
    memoryClass: "bounded-medium",
    metadataLimitations: [
      `The first compatible ${codec} audio stream is copied into Ogg without decoding or re-encoding; a source without ${codec} audio is rejected rather than transcoded implicitly.`,
      "Video, subtitles, attachments, data, chapters, and additional or incompatible audio streams are explicitly excluded with warnings.",
      "Compatible Ogg comments and language metadata are retained where representable; container timing, artwork, dispositions, and container-specific fields are not retained.",
    ],
    fidelityLimitations: [],
    maxTestedBytes: evidence,
    automatedTestStatus: evidence === null ? "pending" : "passed",
    public: true,
  };
}

export const formats = [
  {
    id: "binary",
    label: "Original bytes",
    extensions: [],
    mimeTypes: ["application/octet-stream"],
    category: "compression",
  },
  {
    id: "gzip",
    label: "GZIP",
    extensions: ["gz", "gzip"],
    mimeTypes: ["application/gzip", "application/x-gzip"],
    category: "compression",
  },
  {
    id: "bzip2",
    label: "BZIP2",
    extensions: ["bz2", "bzip2"],
    mimeTypes: ["application/x-bzip2"],
    category: "compression",
  },
  {
    id: "xz",
    label: "XZ",
    extensions: ["xz"],
    mimeTypes: ["application/x-xz"],
    category: "compression",
  },
  {
    id: "tar",
    label: "TAR archive",
    extensions: ["tar"],
    mimeTypes: ["application/x-tar"],
    category: "archive",
  },
  {
    id: "tar-gz",
    label: "Compressed TAR (TAR.GZ)",
    extensions: ["tar.gz", "tgz"],
    mimeTypes: ["application/gzip", "application/x-gtar"],
    category: "archive",
  },
  {
    id: "tar-bz2",
    label: "Compressed TAR (TAR.BZ2)",
    extensions: ["tar.bz2", "tbz2", "tbz"],
    mimeTypes: ["application/x-bzip2"],
    category: "archive",
  },
  {
    id: "tar-xz",
    label: "Compressed TAR (TAR.XZ)",
    extensions: ["tar.xz", "txz"],
    mimeTypes: ["application/x-xz"],
    category: "archive",
  },
  {
    id: "zip",
    label: "ZIP archive",
    extensions: ["zip"],
    mimeTypes: ["application/zip", "application/x-zip-compressed"],
    category: "archive",
  },
  {
    id: "sevenzip",
    label: "7Z archive",
    extensions: ["7z"],
    mimeTypes: ["application/x-7z-compressed"],
    category: "archive",
  },
  {
    id: "srt",
    label: "SubRip (SRT)",
    extensions: ["srt"],
    mimeTypes: ["application/x-subrip", "text/srt"],
    category: "subtitle",
  },
  {
    id: "vtt",
    label: "WebVTT",
    extensions: ["vtt"],
    mimeTypes: ["text/vtt"],
    category: "subtitle",
  },
  {
    id: "ass",
    label: "Advanced SubStation Alpha (ASS/SSA)",
    extensions: ["ass", "ssa"],
    mimeTypes: ["text/x-ssa", "text/x-ass"],
    category: "subtitle",
  },
  {
    id: "ttml",
    label: "Timed Text Markup Language (TTML)",
    extensions: ["ttml", "dfxp"],
    mimeTypes: ["application/ttml+xml"],
    category: "subtitle",
  },
  {
    id: "csv",
    label: "CSV",
    extensions: ["csv"],
    mimeTypes: ["text/csv"],
    category: "data",
  },
  {
    id: "tsv",
    label: "TSV",
    extensions: ["tsv", "tab"],
    mimeTypes: ["text/tab-separated-values"],
    category: "data",
  },
  {
    id: "ndjson",
    label: "NDJSON",
    extensions: ["ndjson", "jsonl"],
    mimeTypes: ["application/x-ndjson", "application/jsonl"],
    category: "data",
  },
  {
    id: "json",
    label: "JSON array",
    extensions: ["json"],
    mimeTypes: ["application/json"],
    category: "data",
  },
  {
    id: "xml",
    label: "XML",
    extensions: ["xml"],
    mimeTypes: ["application/xml", "text/xml"],
    category: "data",
  },
  {
    id: "txt",
    label: "Plain text",
    extensions: ["txt", "text"],
    mimeTypes: ["text/plain"],
    category: "document",
  },
  {
    id: "docx",
    label: "Word document (DOCX)",
    extensions: ["docx"],
    mimeTypes: [
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ],
    category: "document",
  },
  {
    id: "xlsx",
    label: "Excel workbook (XLSX)",
    extensions: ["xlsx"],
    mimeTypes: [
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ],
    category: "spreadsheet",
  },
  {
    id: "pptx",
    label: "PowerPoint presentation (PPTX)",
    extensions: ["pptx"],
    mimeTypes: [
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ],
    category: "presentation",
  },
  {
    id: "odt",
    label: "OpenDocument text (ODT)",
    extensions: ["odt"],
    mimeTypes: ["application/vnd.oasis.opendocument.text"],
    category: "document",
  },
  {
    id: "ods",
    label: "OpenDocument spreadsheet (ODS)",
    extensions: ["ods"],
    mimeTypes: ["application/vnd.oasis.opendocument.spreadsheet"],
    category: "spreadsheet",
  },
  {
    id: "odp",
    label: "OpenDocument presentation (ODP)",
    extensions: ["odp"],
    mimeTypes: ["application/vnd.oasis.opendocument.presentation"],
    category: "presentation",
  },
  {
    id: "epub",
    label: "EPUB ebook",
    extensions: ["epub"],
    mimeTypes: ["application/epub+zip"],
    category: "ebook",
  },
  {
    id: "md",
    label: "Markdown",
    extensions: ["md", "markdown", "mdown"],
    mimeTypes: ["text/markdown"],
    category: "document",
  },
  {
    id: "html",
    label: "HTML",
    extensions: ["html", "htm"],
    mimeTypes: ["text/html"],
    category: "document",
  },
  {
    id: "png",
    label: "PNG / APNG image",
    extensions: ["png", "apng"],
    mimeTypes: ["image/png", "image/apng"],
    category: "image",
  },
  {
    id: "apng",
    label: "Animated PNG (APNG)",
    extensions: ["apng"],
    mimeTypes: ["image/apng"],
    category: "image",
  },
  {
    id: "jpeg",
    label: "JPEG image",
    extensions: ["jpg", "jpeg"],
    mimeTypes: ["image/jpeg"],
    category: "image",
  },
  {
    id: "webp",
    label: "WebP image",
    extensions: ["webp"],
    mimeTypes: ["image/webp"],
    category: "image",
  },
  {
    id: "gif",
    label: "GIF image",
    extensions: ["gif"],
    mimeTypes: ["image/gif"],
    category: "image",
  },
  {
    id: "avif",
    label: "AVIF image",
    extensions: ["avif"],
    mimeTypes: ["image/avif"],
    category: "image",
  },
  {
    id: "jxl",
    label: "JPEG XL image",
    extensions: ["jxl"],
    mimeTypes: ["image/jxl"],
    category: "image",
  },
  {
    id: "bmp",
    label: "Bitmap image (BMP)",
    extensions: ["bmp", "dib"],
    mimeTypes: ["image/bmp"],
    category: "image",
  },
  {
    id: "ico",
    label: "Windows icon (ICO)",
    extensions: ["ico"],
    mimeTypes: ["image/x-icon", "image/vnd.microsoft.icon"],
    category: "image",
  },
  {
    id: "tiff",
    label: "TIFF image",
    extensions: ["tif", "tiff"],
    mimeTypes: ["image/tiff"],
    category: "image",
  },
  {
    id: "svg",
    label: "SVG vector image",
    extensions: ["svg"],
    mimeTypes: ["image/svg+xml"],
    category: "image",
  },
  {
    id: "mkv",
    label: "Matroska video",
    extensions: ["mkv"],
    mimeTypes: ["video/x-matroska"],
    category: "video",
  },
  {
    id: "mov",
    label: "QuickTime movie (MOV)",
    extensions: ["mov", "qt"],
    mimeTypes: ["video/quicktime"],
    category: "video",
  },
  {
    id: "3gp",
    label: "3GPP video (3GP)",
    extensions: ["3gp", "3gpp"],
    mimeTypes: ["video/3gpp", "audio/3gpp"],
    category: "video",
  },
  {
    id: "mpeg-ts",
    label: "MPEG transport stream",
    extensions: ["ts", "m2ts", "mts", "mpegts"],
    mimeTypes: ["video/mp2t"],
    category: "video",
  },
  {
    id: "flv",
    label: "Flash video (FLV)",
    extensions: ["flv", "f4v"],
    mimeTypes: ["video/x-flv"],
    category: "video",
  },
  {
    id: "avi",
    label: "Audio Video Interleave (AVI)",
    extensions: ["avi", "divx"],
    mimeTypes: ["video/x-msvideo", "video/avi"],
    category: "video",
  },
  {
    id: "mp4",
    label: "MP4 video",
    extensions: ["mp4"],
    mimeTypes: ["video/mp4"],
    category: "video",
  },
  {
    id: "m4a",
    label: "MPEG-4 audio (AAC or ALAC)",
    extensions: ["m4a"],
    mimeTypes: ["audio/mp4"],
    category: "audio",
  },
  {
    id: "alac",
    label: "Apple Lossless (ALAC in M4A)",
    extensions: ["m4a"],
    mimeTypes: ["audio/mp4"],
    category: "audio",
  },
  {
    id: "wma",
    label: "Windows Media Audio (tested WMA2)",
    extensions: ["wma"],
    mimeTypes: ["audio/x-ms-wma", "audio/x-ms-asf"],
    category: "audio",
  },
  {
    id: "aac",
    label: "Raw AAC audio (ADTS)",
    extensions: ["aac", "adts"],
    mimeTypes: ["audio/aac", "audio/aacp"],
    category: "audio",
  },
  {
    id: "amr",
    label: "Adaptive Multi-Rate Narrowband (AMR-NB)",
    extensions: ["amr"],
    mimeTypes: ["audio/amr"],
    category: "audio",
  },
  {
    id: "amr-wb",
    label: "Adaptive Multi-Rate Wideband (AMR-WB)",
    extensions: ["awb"],
    mimeTypes: ["audio/amr-wb"],
    category: "audio",
  },
  {
    id: "wav",
    label: "Waveform audio (WAV)",
    extensions: ["wav"],
    mimeTypes: ["audio/wav", "audio/x-wav"],
    category: "audio",
  },
  {
    id: "mp3",
    label: "MP3 audio",
    extensions: ["mp3"],
    mimeTypes: ["audio/mpeg"],
    category: "audio",
  },
  {
    id: "flac",
    label: "FLAC audio",
    extensions: ["flac"],
    mimeTypes: ["audio/flac", "audio/x-flac"],
    category: "audio",
  },
  {
    id: "aiff",
    label: "AIFF audio",
    extensions: ["aiff", "aif", "aifc"],
    mimeTypes: ["audio/aiff", "audio/x-aiff"],
    category: "audio",
  },
  {
    id: "ogg",
    label: "Ogg Vorbis audio",
    extensions: ["ogg", "oga"],
    mimeTypes: ["audio/ogg"],
    category: "audio",
  },
  {
    id: "opus",
    label: "Opus audio",
    extensions: ["opus"],
    mimeTypes: ["audio/opus", "audio/ogg"],
    category: "audio",
  },
  {
    id: "webm",
    label: "WebM video",
    extensions: ["webm"],
    mimeTypes: ["video/webm"],
    category: "video",
  },
  {
    id: "webm-vp9",
    label: "WebM video (VP9)",
    extensions: ["webm"],
    mimeTypes: ["video/webm"],
    category: "video",
  },
  {
    id: "webm-av1",
    label: "WebM video (compatible stream copy)",
    extensions: ["webm"],
    mimeTypes: ["video/webm"],
    category: "video",
  },
  {
    id: "ivf",
    label: "IVF elementary video (AV1/VP8/VP9)",
    extensions: ["ivf"],
    mimeTypes: ["video/x-ivf"],
    category: "video",
  },
  {
    id: "ogv",
    label: "Ogg video (OGV)",
    extensions: ["ogv", "ogm"],
    mimeTypes: ["video/ogg"],
    category: "video",
  },
  {
    id: "m2v",
    label: "MPEG-2 elementary video (M2V)",
    extensions: ["m2v", "mpv", "mpeg2"],
    mimeTypes: ["video/mpeg"],
    category: "video",
  },
  {
    id: "m4v",
    label: "MPEG-4 Part 2 elementary video (M4V)",
    extensions: ["m4v"],
    mimeTypes: ["video/x-m4v", "video/m4v"],
    category: "video",
  },
  {
    id: "h264",
    label: "H.264 elementary video (Annex B)",
    extensions: ["h264", "264", "avc"],
    mimeTypes: ["video/h264"],
    category: "video",
  },
  {
    id: "hevc",
    label: "HEVC/H.265 elementary video (Annex B)",
    extensions: ["hevc", "h265", "265"],
    mimeTypes: ["video/h265", "video/hevc"],
    category: "video",
  },
  {
    id: "mp4-mpeg4",
    label: "MP4 (MPEG-4 video)",
    extensions: ["mp4"],
    mimeTypes: ["video/mp4"],
    category: "video",
  },
  {
    id: "mp4-mpeg2",
    label: "MP4 (MPEG-2 video, private qualification)",
    extensions: ["mp4"],
    mimeTypes: ["video/mp4"],
    category: "video",
  },
] as const satisfies readonly FormatDefinition[];

const recordProfiles = [
  ["csv-to-tsv", "csv", "tsv"],
  ["tsv-to-csv", "tsv", "csv"],
  ["csv-to-ndjson", "csv", "ndjson"],
  ["csv-to-json", "csv", "json"],
  ["tsv-to-ndjson", "tsv", "ndjson"],
  ["tsv-to-json", "tsv", "json"],
  ["ndjson-to-csv", "ndjson", "csv"],
  ["ndjson-to-tsv", "ndjson", "tsv"],
  ["ndjson-to-json", "ndjson", "json"],
  ["json-to-ndjson", "json", "ndjson"],
  ["json-to-csv", "json", "csv"],
  ["json-to-tsv", "json", "tsv"],
] as const;

const recordMaxTestedBytes = {
  csv: 134_423_894,
  tsv: 134_423_894,
  ndjson: 288_143_880,
  json: 293_633_883,
} as const;

const imageProfiles = [
  ["png-to-jpeg", "png", "jpeg"],
  ["png-to-webp", "png", "webp"],
  ["jpeg-to-png", "jpeg", "png"],
  ["jpeg-to-webp", "jpeg", "webp"],
  ["webp-to-png", "webp", "png"],
  ["webp-to-jpeg", "webp", "jpeg"],
  ["gif-to-png", "gif", "png"],
  ["gif-to-jpeg", "gif", "jpeg"],
  ["gif-to-webp", "gif", "webp"],
  ["avif-to-png", "avif", "png"],
  ["avif-to-jpeg", "avif", "jpeg"],
  ["avif-to-webp", "avif", "webp"],
  ["bmp-to-png", "bmp", "png"],
  ["bmp-to-jpeg", "bmp", "jpeg"],
  ["bmp-to-webp", "bmp", "webp"],
  ["png-to-bmp", "png", "bmp"],
  ["jpeg-to-bmp", "jpeg", "bmp"],
  ["webp-to-bmp", "webp", "bmp"],
  ["gif-to-bmp", "gif", "bmp"],
  ["avif-to-bmp", "avif", "bmp"],
] as const;

const jxlOutputProfiles = [
  ["png-to-jxl", "png"],
  ["jpeg-to-jxl", "jpeg"],
  ["webp-to-jxl", "webp"],
  ["gif-to-jxl", "gif"],
  ["avif-to-jxl", "avif"],
  ["bmp-to-jxl", "bmp"],
] as const;

const avifOutputProfiles = [
  ["png-to-avif", "png"],
  ["jpeg-to-avif", "jpeg"],
  ["webp-to-avif", "webp"],
  ["gif-to-avif", "gif"],
  ["bmp-to-avif", "bmp"],
] as const;

const avifOutputMaxTestedBytes = {
  png: 482_505,
  jpeg: 51_804,
  webp: 185_794,
  gif: 281_853,
  bmp: 2_359_350,
} as const;

const icoOutputProfiles = [
  ["png-to-ico", "png"],
  ["jpeg-to-ico", "jpeg"],
  ["webp-to-ico", "webp"],
  ["gif-to-ico", "gif"],
  ["avif-to-ico", "avif"],
  ["bmp-to-ico", "bmp"],
] as const;

const animatedFrameArchiveProfiles = [
  ["png-to-zip", "png"],
  ["gif-to-zip", "gif"],
  ["webp-to-zip", "webp"],
] as const;

const animatedApngOutputProfiles = [
  ["gif-to-apng", "gif"],
  ["webp-to-apng", "webp"],
] as const;

const animatedGifOutputProfiles = [
  ["png-to-gif", "png"],
  ["webp-to-gif", "webp"],
] as const;

const animatedGifOutputMaxTestedBytes = {
  png: 482_505,
  webp: 185_794,
} as const;

const animatedApngOutputMaxTestedBytes = {
  gif: 281_853,
  webp: 185_794,
} as const;

const animatedFrameArchiveMaxTestedBytes = {
  png: 482_505,
  gif: 281_853,
  webp: 185_794,
} as const;

const imageMaxTestedBytes = {
  png: 780_611,
  jpeg: 418_486,
  webp: 263_320,
  gif: 281_853,
  avif: 100_464,
  bmp: 24_883_254,
} as const;

export const conversionProfiles: readonly ConversionProfile[] = (
  [
    {
      id: "gzip-compress",
      input: "binary",
      output: "gzip",
      engine: "compression-stream",
      route: "stream",
      browserRequirements: [
        "CompressionStream with GZIP",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "GZIP stores a single byte stream, not a directory tree.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_435_456,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "gzip-decompress",
      input: "gzip",
      output: "binary",
      engine: "compression-stream",
      route: "stream",
      browserRequirements: [
        "DecompressionStream with GZIP",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "The original filename is inferred from the .gz suffix.",
        "Decompression stops above 64 GiB or a 100:1 expansion ratio after the first MiB.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_517_399,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "bzip2-compress",
      input: "binary",
      output: "bzip2",
      engine: "bzip2-wasm",
      route: "stream",
      browserRequirements: ["WebAssembly", "Web Workers", "File System Access"],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "BZIP2 stores a single byte stream, not a directory tree or original filename.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_435_456,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "bzip2-decompress",
      input: "bzip2",
      output: "binary",
      engine: "bzip2-wasm",
      route: "stream",
      browserRequirements: ["WebAssembly", "Web Workers", "File System Access"],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "The original filename is inferred from the .bz2 suffix.",
        "Concatenated BZIP2 members and trailing data are rejected.",
        "Decompression stops above 64 GiB or a 100:1 expansion ratio after the first MiB.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 270_593_081,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "tar-to-tar-bz2",
      input: "tar",
      output: "tar-bz2",
      engine: "bzip2-wasm",
      route: "stream",
      browserRequirements: ["WebAssembly", "Web Workers", "File System Access"],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "This bounded route accepts UTF-8 USTAR headers and rejects GNU/PAX extended records.",
        "Archives are validated but not extracted; original TAR entry bytes are preserved before compression.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_436_992,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "tar-bz2-to-tar",
      input: "tar-bz2",
      output: "tar",
      engine: "bzip2-wasm",
      route: "stream",
      browserRequirements: ["WebAssembly", "Web Workers", "File System Access"],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "This bounded route accepts UTF-8 USTAR headers and rejects GNU/PAX extended records.",
        "Archives are validated but not extracted; original TAR entry bytes are preserved after decompression.",
        "Concatenated BZIP2 members and trailing data are rejected.",
        "Decompression stops above 64 GiB or a 100:1 expansion ratio after the first MiB.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 270_592_763,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "tar-bz2-to-zip",
      input: "tar-bz2",
      output: "zip",
      engine: "bzip2-wasm",
      route: "stream",
      browserRequirements: [
        "WebAssembly",
        "Web Workers",
        "CompressionStream with raw DEFLATE",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Accepts BZIP2-compressed UTF-8 USTAR files and directories; rejects GNU/PAX records, links, special files, duplicate names, unsafe paths, concatenated members, and trailing data.",
        "Writes deterministic ZIP32 DEFLATE output and does not preserve USTAR owners, groups, modes, or device fields.",
        "ZIP64 output is not supported, so each entry and the completed ZIP must remain below 4 GiB; the central directory is capped at 8 MiB.",
        "Decompression stops above 64 GiB or a 100:1 expansion ratio after the first MiB.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 270_592_763,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "tar-to-tar-gz",
      input: "tar",
      output: "tar-gz",
      engine: "compression-stream",
      route: "stream",
      browserRequirements: [
        "CompressionStream with GZIP",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "This bounded route accepts UTF-8 USTAR headers and rejects GNU/PAX extended records.",
        "Archives are validated but not extracted; the original TAR entry bytes are preserved.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_436_992,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "xz-compress",
      input: "binary",
      output: "xz",
      engine: "xz-wasm",
      route: "stream",
      browserRequirements: ["WebAssembly", "Web Workers", "File System Access"],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "XZ stores a single byte stream, not a directory tree or original filename.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_435_456,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "xz-decompress",
      input: "xz",
      output: "binary",
      engine: "xz-wasm",
      route: "stream",
      browserRequirements: ["WebAssembly", "Web Workers", "File System Access"],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "The original filename is inferred from the .xz suffix.",
        "Concatenated XZ streams and trailing data are rejected.",
        "Streams requiring more than 32 MiB of decoder memory are rejected.",
        "Decompression stops above 64 GiB or a 100:1 expansion ratio after the first MiB.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_448_840,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "gzip-to-bzip2",
      input: "gzip",
      output: "bzip2",
      engine: "compression-codec-pipeline",
      route: "stream",
      browserRequirements: [
        "DecompressionStream with GZIP",
        "WebAssembly",
        "Web Workers",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Streams GZIP decoding directly into fixed-memory BZIP2 encoding; no decompressed intermediate file is stored.",
        "GZIP filenames and timestamps are not carried into the BZIP2 stream.",
        "Decompression stops above 64 GiB or a 100:1 expansion ratio after the first MiB.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_517_399,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "gzip-to-xz",
      input: "gzip",
      output: "xz",
      engine: "compression-codec-pipeline",
      route: "stream",
      browserRequirements: [
        "DecompressionStream with GZIP",
        "WebAssembly",
        "Web Workers",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Streams GZIP decoding directly into fixed-memory XZ encoding; no decompressed intermediate file is stored.",
        "GZIP filenames and timestamps are not carried into the XZ stream.",
        "Decompression stops above 64 GiB or a 100:1 expansion ratio after the first MiB.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_517_399,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "bzip2-to-gzip",
      input: "bzip2",
      output: "gzip",
      engine: "compression-codec-pipeline",
      route: "stream",
      browserRequirements: [
        "WebAssembly",
        "Web Workers",
        "CompressionStream with GZIP",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Streams fixed-memory BZIP2 decoding directly into GZIP encoding; no decompressed intermediate file is stored.",
        "Concatenated BZIP2 members and trailing data are rejected.",
        "Decompression stops above 64 GiB or a 100:1 expansion ratio after the first MiB.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 270_593_081,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "bzip2-to-xz",
      input: "bzip2",
      output: "xz",
      engine: "compression-codec-pipeline",
      route: "stream",
      browserRequirements: ["WebAssembly", "Web Workers", "File System Access"],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Streams fixed-memory BZIP2 decoding directly into fixed-memory XZ encoding; no decompressed intermediate file is stored.",
        "Concatenated BZIP2 members and trailing data are rejected.",
        "Decompression stops above 64 GiB or a 100:1 expansion ratio after the first MiB.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 270_593_081,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "xz-to-gzip",
      input: "xz",
      output: "gzip",
      engine: "compression-codec-pipeline",
      route: "stream",
      browserRequirements: [
        "WebAssembly",
        "Web Workers",
        "CompressionStream with GZIP",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Streams fixed-memory XZ decoding directly into GZIP encoding; no decompressed intermediate file is stored.",
        "XZ streams requiring more than 32 MiB of decoder memory, concatenated streams, and trailing data are rejected.",
        "Decompression stops above 64 GiB or a 100:1 expansion ratio after the first MiB.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_448_840,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "xz-to-bzip2",
      input: "xz",
      output: "bzip2",
      engine: "compression-codec-pipeline",
      route: "stream",
      browserRequirements: ["WebAssembly", "Web Workers", "File System Access"],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Streams fixed-memory XZ decoding directly into fixed-memory BZIP2 encoding; no decompressed intermediate file is stored.",
        "XZ streams requiring more than 32 MiB of decoder memory, concatenated streams, and trailing data are rejected.",
        "Decompression stops above 64 GiB or a 100:1 expansion ratio after the first MiB.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_448_840,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "tar-to-tar-xz",
      input: "tar",
      output: "tar-xz",
      engine: "xz-wasm",
      route: "stream",
      browserRequirements: ["WebAssembly", "Web Workers", "File System Access"],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "This bounded route accepts UTF-8 USTAR headers and rejects GNU/PAX extended records.",
        "Archives are validated but not extracted; original TAR entry bytes are preserved before compression.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_436_992,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "tar-xz-to-tar",
      input: "tar-xz",
      output: "tar",
      engine: "xz-wasm",
      route: "stream",
      browserRequirements: ["WebAssembly", "Web Workers", "File System Access"],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "This bounded route accepts UTF-8 USTAR headers and rejects GNU/PAX extended records.",
        "Archives are validated but not extracted; original TAR entry bytes are preserved after decompression.",
        "Concatenated XZ streams and trailing data are rejected.",
        "Streams requiring more than 32 MiB of decoder memory are rejected.",
        "Decompression stops above 64 GiB or a 100:1 expansion ratio after the first MiB.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_449_796,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "tar-xz-to-zip",
      input: "tar-xz",
      output: "zip",
      engine: "xz-wasm",
      route: "stream",
      browserRequirements: [
        "WebAssembly",
        "Web Workers",
        "CompressionStream with raw DEFLATE",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Accepts XZ-compressed UTF-8 USTAR files and directories; rejects GNU/PAX records, links, special files, duplicate names, unsafe paths, concatenated streams, and trailing data.",
        "Writes deterministic ZIP32 DEFLATE output and does not preserve USTAR owners, groups, modes, or device fields.",
        "ZIP64 output is not supported, so each entry and the completed ZIP must remain below 4 GiB; the central directory is capped at 8 MiB.",
        "Streams requiring more than 32 MiB of decoder memory are rejected; decompression also stops above 64 GiB or a 100:1 expansion ratio after the first MiB.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_449_796,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "tar-gz-to-tar",
      input: "tar-gz",
      output: "tar",
      engine: "compression-stream",
      route: "stream",
      browserRequirements: [
        "DecompressionStream with GZIP",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "This bounded route accepts UTF-8 USTAR headers and rejects GNU/PAX extended records.",
        "Archives are validated but not extracted; the original TAR entry bytes are preserved.",
        "Decompression stops above 64 GiB or a 100:1 expansion ratio after the first MiB.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_517_551,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "tar-gz-to-tar-bz2",
      input: "tar-gz",
      output: "tar-bz2",
      engine: "archive-codec-pipeline",
      route: "stream",
      browserRequirements: [
        "DecompressionStream with GZIP",
        "WebAssembly",
        "Web Workers",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Streams GZIP decode through the bounded UTF-8 USTAR validator directly into fixed-memory BZIP2 encoding; no intermediate TAR is stored.",
        "GNU/PAX records, duplicate names, unsafe paths, more than 10,000 entries, more than 64 GiB of payload, and expansion above 100:1 are rejected.",
        "USTAR entry bytes are preserved exactly; only the outer compression stream is replaced.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_517_551,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "tar-gz-to-tar-xz",
      input: "tar-gz",
      output: "tar-xz",
      engine: "archive-codec-pipeline",
      route: "stream",
      browserRequirements: [
        "DecompressionStream with GZIP",
        "WebAssembly",
        "Web Workers",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Streams GZIP decode through the bounded UTF-8 USTAR validator directly into fixed-memory XZ encoding; no intermediate TAR is stored.",
        "GNU/PAX records, duplicate names, unsafe paths, more than 10,000 entries, more than 64 GiB of payload, and expansion above 100:1 are rejected.",
        "USTAR entry bytes are preserved exactly; only the outer compression stream is replaced.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_517_551,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "tar-bz2-to-tar-gz",
      input: "tar-bz2",
      output: "tar-gz",
      engine: "archive-codec-pipeline",
      route: "stream",
      browserRequirements: [
        "WebAssembly",
        "Web Workers",
        "CompressionStream with GZIP",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Streams fixed-memory BZIP2 decode through the bounded UTF-8 USTAR validator directly into GZIP encoding; no intermediate TAR is stored.",
        "GNU/PAX records, duplicate names, unsafe paths, more than 10,000 entries, more than 64 GiB of payload, and expansion above 100:1 are rejected.",
        "USTAR entry bytes are preserved exactly; only the outer compression stream is replaced.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 270_592_763,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "tar-bz2-to-tar-xz",
      input: "tar-bz2",
      output: "tar-xz",
      engine: "archive-codec-pipeline",
      route: "stream",
      browserRequirements: ["WebAssembly", "Web Workers", "File System Access"],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Streams fixed-memory BZIP2 decode through the bounded UTF-8 USTAR validator directly into fixed-memory XZ encoding; no intermediate TAR is stored.",
        "GNU/PAX records, duplicate names, unsafe paths, more than 10,000 entries, more than 64 GiB of payload, and expansion above 100:1 are rejected.",
        "USTAR entry bytes are preserved exactly; only the outer compression stream is replaced.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 270_592_763,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "tar-xz-to-tar-gz",
      input: "tar-xz",
      output: "tar-gz",
      engine: "archive-codec-pipeline",
      route: "stream",
      browserRequirements: [
        "WebAssembly",
        "Web Workers",
        "CompressionStream with GZIP",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Streams fixed-memory XZ decode through the bounded UTF-8 USTAR validator directly into GZIP encoding; no intermediate TAR is stored.",
        "XZ streams requiring more than 32 MiB of decoder memory, concatenated streams, trailing data, unsafe USTAR paths, duplicate names, and expansion above 100:1 are rejected.",
        "USTAR entry bytes are preserved exactly; only the outer compression stream is replaced.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_449_796,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "tar-xz-to-tar-bz2",
      input: "tar-xz",
      output: "tar-bz2",
      engine: "archive-codec-pipeline",
      route: "stream",
      browserRequirements: ["WebAssembly", "Web Workers", "File System Access"],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Streams fixed-memory XZ decode through the bounded UTF-8 USTAR validator directly into fixed-memory BZIP2 encoding; no intermediate TAR is stored.",
        "XZ streams requiring more than 32 MiB of decoder memory, concatenated streams, trailing data, unsafe USTAR paths, duplicate names, and expansion above 100:1 are rejected.",
        "USTAR entry bytes are preserved exactly; only the outer compression stream is replaced.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_449_796,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "zip-to-tar",
      input: "zip",
      output: "tar",
      engine: "archive-browser",
      route: "stream",
      browserRequirements: [
        "DecompressionStream with raw DEFLATE",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Accepts ZIP32 archives with stored or DEFLATE entries and UTF-8 or ASCII names.",
        "Rejects encryption, ZIP64, multi-disk archives, links, special files, duplicate names, and unsafe paths.",
        "The bounded USTAR destination cannot preserve ZIP comments, extra fields, or permissions.",
        "Expansion stops above 64 GiB, 10,000 entries, or a 100:1 ratio after the first MiB.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_517_517,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "tar-to-sevenzip",
      input: "tar",
      output: "sevenzip",
      engine: "libarchive7z-wasm",
      route: "stream",
      browserRequirements: [
        "WebAssembly",
        "Web Workers",
        "Origin Private File System",
        "CompressionStream with GZIP",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "This bounded route accepts regular files and directories in UTF-8 USTAR archives; GNU/PAX records, links, special files, duplicate names, and unsafe paths are rejected.",
        "A bounded 256 KiB sample selects mainstream LZMA2 preset 0 when compression is useful and lossless 7Z COPY when recompression would only waste time or increase size.",
        "Owners and permissions are sanitized; TAR padding and archive-level metadata are not preserved.",
        "The encoded payload is staged in app-owned private browser storage using bounded 64 KiB I/O and is deleted after success, failure, or cancellation.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_436_992,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "tar-gz-to-sevenzip",
      input: "tar-gz",
      output: "sevenzip",
      engine: "libarchive7z-wasm",
      route: "stream",
      browserRequirements: [
        "WebAssembly",
        "Web Workers",
        "Origin Private File System",
        "DecompressionStream with GZIP",
        "CompressionStream with GZIP",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Streams GZIP decompression directly into the UTF-8 USTAR validator and 7Z writer; no complete intermediate TAR is stored.",
        "GNU/PAX records, links, special files, duplicate names, unsafe paths, more than 10,000 entries, more than 64 GiB of payload, and expansion above 100:1 are rejected.",
        "A bounded 256 KiB decompressed sample selects LZMA2 preset 0 only when useful and otherwise selects lossless 7Z COPY.",
        "The seekable 7Z payload uses app-owned private browser scratch with bounded 64 KiB I/O and is deleted after success, failure, or cancellation.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_517_551,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "tar-bz2-to-sevenzip",
      input: "tar-bz2",
      output: "sevenzip",
      engine: "libarchive7z-wasm",
      route: "stream",
      browserRequirements: [
        "WebAssembly",
        "Web Workers",
        "Origin Private File System",
        "CompressionStream with GZIP",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Streams fixed-memory BZIP2 decompression directly into the UTF-8 USTAR validator and 7Z writer; no complete intermediate TAR is stored.",
        "GNU/PAX records, links, special files, duplicate names, unsafe paths, more than 10,000 entries, more than 64 GiB of payload, and expansion above 100:1 are rejected.",
        "A bounded 256 KiB decompressed sample selects LZMA2 preset 0 only when useful and otherwise selects lossless 7Z COPY.",
        "The seekable 7Z payload uses app-owned private browser scratch with bounded 64 KiB I/O and is deleted after success, failure, or cancellation.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 270_592_763,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "tar-xz-to-sevenzip",
      input: "tar-xz",
      output: "sevenzip",
      engine: "libarchive7z-wasm",
      route: "stream",
      browserRequirements: [
        "WebAssembly",
        "Web Workers",
        "Origin Private File System",
        "CompressionStream with GZIP",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Streams a fixed 24 MiB decode-only XZ module directly into the UTF-8 USTAR validator and 7Z writer; no complete intermediate TAR is stored.",
        "The specialist XZ decoder enforces a 16 MiB liblzma allocation limit, sufficient for mainstream preset-6 streams with an 8 MiB dictionary; larger custom dictionaries are rejected.",
        "GNU/PAX records, links, special files, duplicate names, unsafe paths, more than 10,000 entries, more than 64 GiB of payload, and expansion above 100:1 are rejected.",
        "A bounded 256 KiB decompressed sample selects LZMA2 preset 0 only when useful and otherwise selects lossless 7Z COPY.",
        "The seekable 7Z payload uses app-owned private browser scratch with bounded 64 KiB I/O and is deleted after success, failure, or cancellation.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_449_796,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "zip-to-sevenzip",
      input: "zip",
      output: "sevenzip",
      engine: "libarchive7z-wasm",
      route: "stream",
      browserRequirements: [
        "WebAssembly",
        "Web Workers",
        "Origin Private File System",
        "DecompressionStream with raw DEFLATE",
        "CompressionStream with GZIP",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Accepts ZIP32 stored or DEFLATE entries and streams deterministic USTAR directly into the 7Z writer without storing a complete intermediate TAR.",
        "Encryption, ZIP64, multi-disk archives, links, special files, duplicate names, unsafe paths, more than 10,000 entries, more than 64 GiB of payload, and expansion above 100:1 are rejected.",
        "A bounded 256 KiB generated-USTAR sample selects LZMA2 preset 0 only when useful and otherwise selects lossless 7Z COPY.",
        "ZIP comments, extra fields, owners, permissions, and container metadata are not preserved; 7Z scratch is deleted after every terminal outcome.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_517_517,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "sevenzip-to-tar",
      input: "sevenzip",
      output: "tar",
      engine: "libarchive7z-wasm",
      route: "stream",
      browserRequirements: ["WebAssembly", "Web Workers", "File System Access"],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Accepts regular files and directories encoded with COPY, LZMA1, LZMA2, or PPMd; other 7Z codecs are rejected.",
        "Rejects encryption, links, special files, duplicate names, unsafe paths, more than 10,000 entries, more than 64 GiB of payload, and expansion above 100:1 after the first MiB.",
        "The deterministic USTAR output sanitizes permissions and owners and cannot preserve 7Z attributes or archive metadata.",
        "Fixed 56 MiB Wasm memory can safely reject unusually memory-intensive solid, large-dictionary, or BCJ2 archives.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_435_574,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "sevenzip-to-tar-gz",
      input: "sevenzip",
      output: "tar-gz",
      engine: "libarchive7z-wasm",
      route: "stream",
      browserRequirements: [
        "WebAssembly",
        "Web Workers",
        "CompressionStream with GZIP",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Accepts regular files and directories encoded with COPY, LZMA1, LZMA2, or PPMd; other 7Z codecs are rejected.",
        "Rejects encryption, links, special files, duplicate names, unsafe paths, more than 10,000 entries, more than 64 GiB of payload, and expansion above 100:1 after the first MiB.",
        "The streamed deterministic USTAR payload sanitizes permissions and owners before GZIP compression and cannot preserve 7Z attributes or archive metadata.",
        "Fixed 56 MiB Wasm memory can safely reject unusually memory-intensive solid, large-dictionary, or BCJ2 archives.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_435_574,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "sevenzip-to-tar-bz2",
      input: "sevenzip",
      output: "tar-bz2",
      engine: "libarchive7z-wasm",
      route: "stream",
      browserRequirements: ["WebAssembly", "Web Workers", "File System Access"],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Accepts regular files and directories encoded with COPY, LZMA1, LZMA2, or PPMd; other 7Z codecs are rejected.",
        "Rejects encryption, links, special files, duplicate names, unsafe paths, more than 10,000 entries, more than 64 GiB of payload, and expansion above 100:1 after the first MiB.",
        "Streams deterministic USTAR directly from the fixed-memory 7Z reader into BZIP2 level 1 with one bounded 64 KiB write outstanding and no complete intermediate archive.",
        "Owners, permissions, 7Z attributes, and archive-level metadata are not preserved.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_435_574,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "sevenzip-to-tar-xz",
      input: "sevenzip",
      output: "tar-xz",
      engine: "libarchive7z-wasm",
      route: "stream",
      browserRequirements: ["WebAssembly", "Web Workers", "File System Access"],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Accepts regular files and directories encoded with COPY, LZMA1, LZMA2, or PPMd; other 7Z codecs are rejected.",
        "Rejects encryption, links, special files, duplicate names, unsafe paths, more than 10,000 entries, more than 64 GiB of payload, and expansion above 100:1 after the first MiB.",
        "Streams deterministic USTAR directly from the fixed-memory 7Z reader into XZ preset 0 with one bounded 64 KiB write outstanding and no complete intermediate archive.",
        "Owners, permissions, 7Z attributes, and archive-level metadata are not preserved.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_435_574,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "sevenzip-to-zip",
      input: "sevenzip",
      output: "zip",
      engine: "libarchive7z-wasm",
      route: "stream",
      browserRequirements: [
        "WebAssembly",
        "Web Workers",
        "CompressionStream with raw DEFLATE",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Accepts regular files and directories encoded with COPY, LZMA1, LZMA2, or PPMd; other 7Z codecs are rejected.",
        "Rejects encryption, links, special files, duplicate names, unsafe paths, more than 10,000 entries, more than 64 GiB of payload, and expansion above 100:1 after the first MiB.",
        "Writes deterministic ZIP32 DEFLATE output through a bounded USTAR bridge and does not preserve 7Z attributes, owners, permissions, or archive metadata.",
        "ZIP64 output is not supported, so each entry and the completed ZIP must remain below 4 GiB; the central directory is capped at 8 MiB.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_435_574,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "zip-to-tar-gz",
      input: "zip",
      output: "tar-gz",
      engine: "archive-browser",
      route: "stream",
      browserRequirements: [
        "DecompressionStream with raw DEFLATE",
        "CompressionStream with GZIP",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Accepts ZIP32 archives with stored or DEFLATE entries and UTF-8 or ASCII names.",
        "Rejects encryption, ZIP64, multi-disk archives, links, special files, duplicate names, and unsafe paths.",
        "The bounded USTAR payload cannot preserve ZIP comments, extra fields, or permissions before GZIP compression.",
        "Expansion stops above 64 GiB, 10,000 entries, or a 100:1 ratio after the first MiB.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_517_517,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "zip-to-tar-bz2",
      input: "zip",
      output: "tar-bz2",
      engine: "bzip2-wasm",
      route: "stream",
      browserRequirements: [
        "WebAssembly",
        "Web Workers",
        "DecompressionStream with raw DEFLATE",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Accepts ZIP32 archives with stored or DEFLATE entries and UTF-8 or ASCII names; rejects encryption, ZIP64, multi-disk archives, links, special files, duplicate names, and unsafe paths.",
        "Builds deterministic USTAR with sanitized owners and permissions, then compresses it with BZIP2 level 1 through a bounded nested stream.",
        "ZIP comments, extra fields, permissions, and other container-specific metadata are not preserved.",
        "Expansion stops above 64 GiB, 10,000 entries, or a 100:1 ratio after the first MiB.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_517_517,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "zip-to-tar-xz",
      input: "zip",
      output: "tar-xz",
      engine: "xz-wasm",
      route: "stream",
      browserRequirements: [
        "WebAssembly",
        "Web Workers",
        "DecompressionStream with raw DEFLATE",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Accepts ZIP32 archives with stored or DEFLATE entries and UTF-8 or ASCII names; rejects encryption, ZIP64, multi-disk archives, links, special files, duplicate names, and unsafe paths.",
        "Builds deterministic USTAR with sanitized owners and permissions, then compresses it with XZ preset 0 and a CRC64 integrity check through a bounded nested stream.",
        "ZIP comments, extra fields, permissions, and other container-specific metadata are not preserved.",
        "Expansion stops above 64 GiB, 10,000 entries, or a 100:1 ratio after the first MiB.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_517_517,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "tar-to-zip",
      input: "tar",
      output: "zip",
      engine: "archive-browser",
      route: "stream",
      browserRequirements: [
        "CompressionStream with raw DEFLATE",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Accepts bounded UTF-8 USTAR files and directories; rejects GNU/PAX extensions, links, special files, duplicate names, and unsafe paths.",
        "Writes deterministic ZIP32 DEFLATE output and does not preserve USTAR owners, groups, modes, or device fields.",
        "ZIP64 output is not supported, so each entry and the completed ZIP must remain below 4 GiB.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_436_992,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "tar-gz-to-zip",
      input: "tar-gz",
      output: "zip",
      engine: "archive-browser",
      route: "stream",
      browserRequirements: [
        "DecompressionStream with GZIP",
        "CompressionStream with raw DEFLATE",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Accepts bounded UTF-8 USTAR files and directories; rejects GNU/PAX extensions, links, special files, duplicate names, and unsafe paths.",
        "Writes deterministic ZIP32 DEFLATE output and does not preserve USTAR owners, groups, modes, or device fields.",
        "ZIP64 output is not supported, so each entry and the completed ZIP must remain below 4 GiB.",
        "Decompression stops above 64 GiB or a 100:1 expansion ratio after the first MiB.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 268_517_551,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "srt-to-vtt",
      input: "srt",
      output: "vtt",
      engine: "subtitle-stream",
      route: "stream",
      browserRequirements: ["Web Workers", "File System Access"],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Numeric SRT sequence numbers are omitted because WebVTT cues do not require them; SRT has no document-level metadata to map.",
      ],
      fidelityLimitations: [
        "Cue timing, multiline text, entities, and basic italic, bold, and underline markup are preserved; SRT has no native WebVTT positioning, region, or speaker metadata.",
      ],
      maxTestedBytes: 67_327_792,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "vtt-to-srt",
      input: "vtt",
      output: "srt",
      engine: "subtitle-stream",
      route: "stream",
      browserRequirements: ["Web Workers", "File System Access"],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "WebVTT header metadata and cue identifiers are not representable in this numbered SRT profile and are removed.",
      ],
      fidelityLimitations: [
        "Cue timing, multiline text, and basic italic, bold, and underline markup are preserved; cue positioning and region settings are removed.",
        "WebVTT voice, class, and ruby markup is carried through as cue markup rather than mapped to SRT-native speaker or style metadata, which SRT does not define.",
      ],
      maxTestedBytes: 73_788_904,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "srt-to-ass",
      input: "srt",
      output: "ass",
      engine: "subtitle-stream",
      route: "stream",
      browserRequirements: ["Web Workers", "File System Access"],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "A deterministic default ASS style is generated because SRT has no script-level style sheet, canvas size, or font metadata.",
        "ASS stores centisecond timestamps; input times are rounded to the nearest centisecond and cues shorter than one centisecond are expanded to one centisecond.",
      ],
      fidelityLimitations: [
        "Cue timing, multiline text, entities, and basic italic, bold, and underline markup are preserved; unsupported HTML-like tags are removed.",
      ],
      maxTestedBytes: 67_327_792,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "vtt-to-ass",
      input: "vtt",
      output: "ass",
      engine: "subtitle-stream",
      route: "stream",
      browserRequirements: ["Web Workers", "File System Access"],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "A deterministic default ASS style is generated; WebVTT header metadata, cue identifiers, positioning, regions, CSS classes, and unsupported markup are explicitly excluded.",
        "ASS stores centisecond timestamps; input times are rounded to the nearest centisecond and cues shorter than one centisecond are expanded to one centisecond.",
      ],
      fidelityLimitations: [
        "Cue timing, multiline text, entities, voice labels, and basic italic, bold, and underline markup are preserved.",
      ],
      maxTestedBytes: 73_788_904,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "ass-to-srt",
      input: "ass",
      output: "srt",
      engine: "subtitle-stream",
      route: "stream",
      browserRequirements: ["Web Workers", "File System Access"],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "ASS script metadata, styles, positioning, karaoke, and effects are not representable in SRT.",
      ],
      fidelityLimitations: [
        "Dialogue text and speaker names are preserved; ASS override tags are removed.",
      ],
      maxTestedBytes: 101_393_068,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "ass-to-vtt",
      input: "ass",
      output: "vtt",
      engine: "subtitle-stream",
      route: "stream",
      browserRequirements: ["Web Workers", "File System Access"],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "ASS script metadata, styles, positioning, karaoke, and effects are not represented in this WebVTT profile.",
      ],
      fidelityLimitations: [
        "Dialogue text and speaker names are preserved; ASS override tags are removed.",
      ],
      maxTestedBytes: 101_393_068,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "srt-to-ttml",
      input: "srt",
      output: "ttml",
      engine: "subtitle-stream",
      route: "stream",
      browserRequirements: ["Web Workers", "File System Access"],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "SRT has no TTML regions, style sheets, language metadata, or document metadata.",
        "Numeric SRT sequence numbers are omitted and a minimal deterministic TTML document wrapper is generated.",
      ],
      fidelityLimitations: [
        "Cue timing, line breaks, and basic italic, bold, and underline markup are represented; SRT has no native speaker field, so any speaker label already present as cue text remains text.",
      ],
      maxTestedBytes: 67_327_792,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "vtt-to-ttml",
      input: "vtt",
      output: "ttml",
      engine: "subtitle-stream",
      route: "stream",
      browserRequirements: ["Web Workers", "File System Access"],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "WebVTT regions, cue positioning, header metadata, cue identifiers, and CSS classes are not represented; a minimal deterministic TTML document wrapper is generated.",
      ],
      fidelityLimitations: [
        "Cue timing, line breaks, and basic italic, bold, and underline markup are represented; WebVTT voice labels become visible bracketed speaker text rather than TTML speaker metadata.",
      ],
      maxTestedBytes: 73_788_904,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "ttml-to-srt",
      input: "ttml",
      output: "srt",
      engine: "subtitle-stream",
      route: "stream",
      browserRequirements: ["Web Workers", "File System Access"],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Accepts UTF-8 TTML with clock, seconds, or millisecond time expressions; DTDs and custom entities are rejected.",
        "TTML cue identifiers, regions, animations, metadata, and advanced styling are not representable in SRT and are removed.",
      ],
      fidelityLimitations: [
        "Basic italic, bold, underline, and line-break markup is preserved.",
      ],
      maxTestedBytes: 82_349_061,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "ttml-to-vtt",
      input: "ttml",
      output: "vtt",
      engine: "subtitle-stream",
      route: "stream",
      browserRequirements: ["Web Workers", "File System Access"],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Accepts UTF-8 TTML with clock, seconds, or millisecond time expressions; DTDs and custom entities are rejected.",
        "TTML cue identifiers, regions, animations, metadata, and advanced styling are not represented in this WebVTT profile and are removed.",
      ],
      fidelityLimitations: [
        "Basic italic, bold, underline, and line-break markup is preserved.",
      ],
      maxTestedBytes: 82_349_061,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "txt-to-html",
      input: "txt",
      output: "html",
      engine: "document-stream",
      route: "stream",
      browserRequirements: ["Web Workers", "File System Access"],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Plain text has no document title, language, semantic headings, links, or embedded media metadata.",
      ],
      fidelityLimitations: [
        "Text and whitespace are preserved in a safe preformatted HTML document.",
      ],
      maxTestedBytes: 67_130_000,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "txt-to-docx",
      input: "txt",
      output: "docx",
      engine: "document-stream",
      route: "stream",
      browserRequirements: [
        "Web Workers",
        "CompressionStream with raw DEFLATE",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Plain text has no document title, author, language, headings, styles, links, tables, embedded media, or package metadata to preserve.",
        "Input must be valid UTF-8 with lines no longer than 1 MiB; XML 1.0-forbidden control characters are rejected.",
        "The non-ZIP64 output is limited to 4 GiB and uses bounded streaming DEFLATE.",
      ],
      fidelityLimitations: [
        "Each source line becomes one Word paragraph, empty lines remain empty paragraphs, tabs become Word tab elements, and Unicode text and spaces are preserved.",
        "The output intentionally applies no inferred formatting or page layout.",
      ],
      maxTestedBytes: 67_130_000,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "txt-to-odt",
      input: "txt",
      output: "odt",
      engine: "document-stream",
      route: "stream",
      browserRequirements: [
        "Web Workers",
        "CompressionStream with raw DEFLATE",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Plain text has no document title, author, language, headings, styles, links, tables, embedded media, or package metadata to preserve.",
        "Input must be valid UTF-8 with lines no longer than 1 MiB; XML 1.0-forbidden control characters are rejected.",
        "The non-ZIP64 ODF 1.3 package is limited to 4 GiB.",
      ],
      fidelityLimitations: [
        "Each source line becomes one OpenDocument paragraph; empty lines, leading and trailing spaces, repeated spaces, tabs, and Unicode text are represented explicitly.",
        "The output intentionally applies no inferred formatting or page layout.",
      ],
      maxTestedBytes: 67_130_000,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "txt-to-epub",
      input: "txt",
      output: "epub",
      engine: "document-stream",
      route: "stream",
      browserRequirements: [
        "Web Workers",
        "Web Crypto",
        "CompressionStream with raw DEFLATE",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Plain text has no title, author, language, headings, chapters, links, cover art, styling, or ebook metadata to preserve.",
        "Input must be valid UTF-8; XML 1.0-forbidden control characters are rejected.",
        "The non-ZIP64 EPUB 3.3 package is limited to 4 GiB.",
        "A deterministic content-derived UUID is generated because plain text does not carry a publication identifier.",
      ],
      fidelityLimitations: [
        "The entire source becomes one reflowable XHTML spine document; whitespace, tabs, line endings, Unicode text, and blank lines are preserved in a preformatted block.",
        "The output uses a generated title, undetermined language, minimal navigation, and no inferred formatting.",
      ],
      maxTestedBytes: 67_130_000,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "docx-to-txt",
      input: "docx",
      output: "txt",
      engine: "document-stream",
      route: "stream",
      browserRequirements: [
        "Web Workers",
        "DecompressionStream with raw DEFLATE",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Extracts the main Word document only; comments, headers, footers, notes, relationships, and document properties are omitted.",
        "Macro-enabled packages, unsafe ZIP paths, encrypted entries, ZIP64, DTDs, custom entities, and unsupported compression methods are rejected.",
      ],
      fidelityLimitations: [
        "Preserves paragraph order, tabs, line breaks, Unicode text, and accepted tracked insertions; tracked deletions are excluded.",
        "Formatting, images, drawings, fields, hyperlinks, styles, page layout, and table structure are not represented in plain text.",
      ],
      maxTestedBytes: 134_218_659,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "epub-to-txt",
      input: "epub",
      output: "txt",
      engine: "ebook-stream",
      route: "stream",
      browserRequirements: [
        "Web Workers",
        "DecompressionStream with raw DEFLATE",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Follows the OPF linear spine; non-linear resources, navigation controls, annotations, and package metadata are omitted.",
        "Encrypted or obfuscated resources, unsafe ZIP paths or references, ZIP64, archive bombs, DTDs, external entities, and non-UTF-8 XML/XHTML are rejected.",
      ],
      fidelityLimitations: [
        "Preserves visible chapter order, headings, paragraphs, lists, table-cell boundaries, and Unicode text.",
        "CSS, fonts, links, images, cover art, SVG, MathML, audio, video, scripts, and page layout are not represented in plain text.",
      ],
      maxTestedBytes: 134_219_595,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "xlsx-to-csv",
      input: "xlsx",
      output: "csv",
      engine: "spreadsheet-stream",
      route: "stream",
      browserRequirements: [
        "Web Workers",
        "DecompressionStream with raw DEFLATE",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Exports only the first visible worksheet; other visible and hidden worksheets, workbook metadata, charts, drawings, comments, hyperlinks, images, and print layout are omitted.",
        "Macro-enabled packages, unsafe ZIP paths or references, encrypted entries, ZIP64, archive bombs, malformed XML, DTDs, custom entities, and non-UTF-8 XML are rejected.",
        "Shared strings are bounded to 262,144 items, 8 MiB of characters, and 1 MiB per cell.",
      ],
      fidelityLimitations: [
        "Preserves worksheet coordinates and gaps, numbers, Booleans, errors, inline strings, Unicode, and bounded rich shared strings.",
        "Formulas are not recalculated; stored cached results are exported, and formulas without cached results become empty fields.",
        "Excel number formats and styles are not rendered, so date serials and formatted numbers are emitted as stored values.",
      ],
      maxTestedBytes: 135_267_834,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "pptx-to-txt",
      input: "pptx",
      output: "txt",
      engine: "presentation-stream",
      route: "stream",
      browserRequirements: [
        "Web Workers",
        "DecompressionStream with raw DEFLATE",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Follows declared slide order and includes hidden-slide text; comments, speaker notes, masters, themes, and package metadata are omitted.",
        "Macro-enabled packages, unsafe ZIP paths or references, encrypted entries, ZIP64, archive bombs, malformed XML, DTDs, custom entities, and non-UTF-8 XML are rejected.",
        "Presentation metadata parts are bounded to 2 MiB and presentations to 10,000 declared slides.",
      ],
      fidelityLimitations: [
        "Preserves DrawingML text-run order, paragraphs, tabs, line breaks, and Unicode text.",
        "Fonts, styling, positions, layouts, transitions, animations, charts, diagrams, equations, images, media, hyperlinks, and embedded objects are not represented in plain text.",
      ],
      maxTestedBytes: 135_296_355,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "odt-to-txt",
      input: "odt",
      output: "txt",
      engine: "odf-stream",
      route: "stream",
      browserRequirements: [
        "Web Workers",
        "DecompressionStream with raw DEFLATE",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Extracts the office:text body; headers, footers, annotations, tracked-change history, document properties, and embedded objects are omitted.",
        "Encrypted, macro-bearing, or scripted packages, unsafe ZIP paths, ZIP64, archive bombs, malformed XML, DTDs, custom entities, and non-UTF-8 XML are rejected.",
      ],
      fidelityLimitations: [
        "Preserves paragraph and heading order, tabs, explicit spaces, line breaks, Unicode text, and table-cell paragraphs.",
        "Styles, page layout, fields, drawings, images, equations, links, and indexes are not represented in plain text.",
      ],
      maxTestedBytes: 135_267_233,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "ods-to-csv",
      input: "ods",
      output: "csv",
      engine: "odf-stream",
      route: "stream",
      browserRequirements: [
        "Web Workers",
        "DecompressionStream with raw DEFLATE",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Exports only the first visible sheet; other visible and hidden sheets, named ranges, validation, annotations, drawings, charts, images, and print layout are omitted.",
        "Encrypted, macro-bearing, or scripted packages, unsafe ZIP paths, ZIP64, archive bombs, malformed XML, DTDs, custom entities, and non-UTF-8 XML are rejected.",
        "Cells and rows are bounded to 1 MiB of text, 16,384 columns, and 1,048,576 output rows.",
      ],
      fidelityLimitations: [
        "Preserves cell order, repeated rows and columns, text, numbers, Booleans, dates, times, and cached formula values.",
        "Formulas are not recalculated and styles or number formats are not rendered.",
      ],
      maxTestedBytes: 135_267_401,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "odp-to-txt",
      input: "odp",
      output: "txt",
      engine: "odf-stream",
      route: "stream",
      browserRequirements: [
        "Web Workers",
        "DecompressionStream with raw DEFLATE",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Follows declared page order and includes hidden-page text; speaker notes, masters, styles, and package metadata are omitted.",
        "Encrypted, macro-bearing, or scripted packages, unsafe ZIP paths, ZIP64, archive bombs, malformed XML, DTDs, custom entities, and non-UTF-8 XML are rejected.",
        "Presentations are bounded to 10,000 declared pages.",
      ],
      fidelityLimitations: [
        "Preserves text paragraph order, tabs, explicit spaces, line breaks, and Unicode text.",
        "Positions, transitions, animations, charts, drawings, images, media, links, equations, and embedded objects are not represented in plain text.",
      ],
      maxTestedBytes: 135_272_481,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "md-to-html",
      input: "md",
      output: "html",
      engine: "document-stream",
      route: "stream",
      browserRequirements: ["Web Workers", "File System Access"],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "YAML front matter, footnotes, tables, task lists, definition lists, and Markdown extensions are not interpreted.",
        "Raw HTML is escaped instead of executed.",
      ],
      fidelityLimitations: [
        "Supports bounded headings, paragraphs, lists, blockquotes, rules, fenced code, links, emphasis, strong text, and inline code.",
      ],
      maxTestedBytes: 141_110_000,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "md-to-epub",
      input: "md",
      output: "epub",
      engine: "document-stream",
      route: "stream",
      browserRequirements: [
        "Web Workers",
        "Web Crypto",
        "CompressionStream with raw DEFLATE",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "YAML front matter, footnotes, tables, task lists, definition lists, and Markdown extensions are not interpreted.",
        "Raw HTML is escaped instead of executed; input must be valid UTF-8 with lines and accumulated paragraphs no longer than 1 MiB.",
        "The non-ZIP64 EPUB 3.3 package is limited to 4 GiB and uses a generated content-derived UUIDv8 because Markdown carries no standardized publication identifier.",
      ],
      fidelityLimitations: [
        "One reflowable XHTML spine document preserves bounded headings, paragraphs, lists, blockquotes, rules, fenced code, safe links, emphasis, strong text, and inline code.",
        "The output uses a generated title, undetermined language, minimal navigation, and no inferred cover art or book metadata.",
      ],
      maxTestedBytes: 141_110_000,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "html-to-txt",
      input: "html",
      output: "txt",
      engine: "document-stream",
      route: "stream",
      browserRequirements: ["Web Workers", "File System Access"],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "Scripts, styles, templates, SVG, canvas, metadata, layout, images, links, and form controls are removed.",
        "The bounded decoder accepts numeric entities and amp, apos, gt, lt, nbsp, and quot named entities.",
      ],
      fidelityLimitations: [
        "Visible text, block boundaries, basic lists, and table cell boundaries are retained.",
      ],
      maxTestedBytes: 143_850_123,
      automatedTestStatus: "passed",
      public: true,
    },
    ...recordProfiles.map(([id, input, output]) => ({
      id,
      input,
      output,
      engine: "records-stream" as const,
      route: "stream" as const,
      browserRequirements: ["Web Workers", "File System Access"],
      cpuClass: "low" as const,
      memoryClass: "bounded-low" as const,
      metadataLimitations: [
        "Records larger than 1 MiB or wider than 4,096 fields are rejected to enforce the memory budget.",
        ...((input === "ndjson" || input === "json") &&
        output !== "json" &&
        output !== "ndjson"
          ? [
              "Columns are fixed by the first object; later extra keys are reported and ignored.",
              "Nested arrays and objects are stored as compact JSON inside one delimited field. Duplicate top-level keys are rejected.",
            ]
          : (input === "csv" || input === "tsv") &&
              (output === "ndjson" || output === "json")
            ? [
                "Delimited fields are emitted as JSON strings; this route does not guess numeric, Boolean, or null types.",
                "Fields beyond the header width are reported and ignored; missing fields become empty strings.",
              ]
            : []),
      ],
      fidelityLimitations:
        (input === "ndjson" && output === "json") || (input === "json" && output === "ndjson")
          ? ["Values are validated and copied as JSON text, retaining numeric precision, object member order and spelling. Framing and line breaks are normalized; downstream JSON readers can still interpret numbers or duplicate keys differently."]
          : (input === "json" || input === "ndjson") && (output === "csv" || output === "tsv")
          ? ["Exact numeric text is retained, including in nested JSON cells. Missing and null values become empty fields; spreadsheet import can still reinterpret numbers."]
          : output === "json"
          ? [
              "JSON whitespace and equivalent lexical representations are normalized during streaming serialization.",
            ]
          : [],
      maxTestedBytes: recordMaxTestedBytes[input],
      automatedTestStatus: "passed" as const,
      public: true,
    })),
    {
      id: "xml-to-ndjson",
      input: "xml",
      output: "ndjson",
      engine: "xml-stream",
      route: "stream",
      browserRequirements: ["Web Workers", "File System Access"],
      cpuClass: "low",
      memoryClass: "bounded-low",
      metadataLimitations: [
        "The output is an ordered NDJSON event stream rather than an inferred application-specific object model.",
        "Qualified names and namespace declarations are preserved lexically; namespace URIs are not resolved.",
        "DTDs, custom entities, external entities, and non-UTF-8 XML declarations are rejected.",
      ],
      fidelityLimitations: [
        "Element and attribute order, empty-element syntax, text, CDATA distinction, comments, and processing instructions are represented; XML line endings and entity spellings are normalized.",
      ],
      maxTestedBytes: 134_218_700,
      automatedTestStatus: "passed",
      public: true,
    },
    ...imageProfiles.map(([id, input, output]) => ({
      id,
      input,
      output,
      engine: "image-browser" as const,
      route: "re-encode" as const,
      browserRequirements: input === "bmp"
        ? ["OffscreenCanvas", "File System Access"]
        : ["ImageDecoder", "OffscreenCanvas", "File System Access"],
      cpuClass: "medium" as const,
      memoryClass: "bounded-medium" as const,
      metadataLimitations:
        output === "webp" && (input === "png" || input === "gif")
          ? [
              "Animated PNG/APNG and GIF inputs preserve every browser-decoded composited frame, equivalent playback repetition semantics, and millisecond-rounded timing in animated WebP; static inputs remain static.",
              "EXIF, ICC profiles, textual metadata, source compression settings, frame rectangles, disposal operations, and blend operations are not copied.",
              "At most 1,000 frames, 8,388,608 pixels per frame, a 1,000:1 aggregate decoded expansion ratio, WebP's 24-bit millisecond duration field, and the 64 MiB encoded-output safety limit are accepted.",
            ]
          : [
              "EXIF, ICC profiles, textual metadata, and animation are not preserved by this bounded still-image profile.",
              ...(input === "bmp" ? ["BMP input is decoded from bounded rows and accepts uncompressed 24-bit or 32-bit Windows BMP pixels only; the BI_RGB fourth byte is treated as opaque."] : []),
            ],
      fidelityLimitations:
        output === "jpeg"
          ? ["JPEG output is lossy and cannot preserve transparency."]
          : output === "webp"
            ? [
                input === "png" || input === "gif"
                  ? input === "png"
                    ? "Static PNG input uses lossy WebP quality 0.90; animated PNG/APNG input encodes each complete frame at the browser encoder's lossless maximum quality and preserves alpha."
                    : "Static or animated GIF input encodes every applicable complete frame at the browser WebP encoder's lossless maximum quality and preserves alpha."
                  : "WebP output uses lossy quality 0.90.",
                ...(input === "png" || input === "gif"
                  ? [
                      "Animated frame timing is rounded to the nearest nonzero millisecond because WebP cannot represent finer timing.",
                    ]
                  : []),
              ]
            : output === "bmp"
              ? [
                  "BMP output uses 24-bit color and cannot preserve transparency.",
                ]
              : [],
      maxTestedBytes: imageMaxTestedBytes[input],
      automatedTestStatus: "passed" as const,
      public: true,
    })),
    ...jxlOutputProfiles.map(([id, input]) => ({
      id,
      input,
      output: "jxl",
      engine: "libjxl-encoder-wasm" as const,
      route: "re-encode" as const,
      browserRequirements:
        input === "bmp"
          ? ["WebAssembly", "Web Workers", "File System Access"]
          : [
              "ImageDecoder",
              "WebAssembly",
              "Web Workers",
              "File System Access",
            ],
      cpuClass: "medium" as const,
      memoryClass: "bounded-medium" as const,
      metadataLimitations: [
        "Static and animated inputs preserve every browser-decoded complete composited frame; animation uses an exact microsecond timebase and equivalent playback repetition semantics.",
        "EXIF, ICC profiles, textual metadata, source compression settings, frame rectangles, disposal operations, and blend operations are not copied.",
        "At most 1,000 frames, 8,388,608 pixels per frame, a 1,000:1 aggregate decoded expansion ratio, 64 GiB aggregate decoded data, and 128 MiB encoded output are accepted.",
        ...(input === "bmp"
          ? [
              "BMP input is decoded directly from bounded rows and accepts uncompressed 24-bit or 32-bit Windows BMP pixel arrays; compressed, paletted, and bitfield BMP variants are rejected.",
            ]
          : []),
      ],
      fidelityLimitations: [
        "Pinned libjxl 0.12.0 effort 1 losslessly preserves Chromium's decoded 8-bit sRGB or sRGBA pixels; higher source bit depths and source color profiles are converted by Chromium before encoding.",
      ],
      maxTestedBytes: imageMaxTestedBytes[input],
      automatedTestStatus: "passed" as const,
      public: true,
    })),
    ...avifOutputProfiles.map(([id, input]) => ({
      id,
      input,
      output: "avif",
      engine: "libaom-avif-encoder-wasm" as const,
      route: "re-encode" as const,
      browserRequirements:
        input === "bmp"
          ? ["WebAssembly", "Web Workers", "File System Access"]
          : [
              "ImageDecoder",
              "WebAssembly",
              "Web Workers",
              "File System Access",
            ],
      cpuClass: "high" as const,
      memoryClass: "bounded-medium" as const,
      metadataLimitations: [
        "Static and animated inputs preserve every browser-decoded complete composited frame; animation uses an exact microsecond timebase and equivalent playback repetition semantics.",
        "EXIF, ICC profiles, textual metadata, source compression settings, frame rectangles, disposal operations, and blend operations are not copied.",
        "At most 1,000 frames, 786,432 pixels per frame, a 1,000:1 aggregate decoded expansion ratio, 64 GiB aggregate decoded data, and 128 MiB encoded output are accepted by the measured complete-Chromium memory ceiling.",
        ...(input === "bmp"
          ? [
              "BMP input is decoded directly from bounded rows and accepts uncompressed 24-bit or 32-bit Windows BMP pixel arrays; compressed, paletted, and bitfield BMP variants are rejected.",
            ]
          : []),
      ],
      fidelityLimitations: [
        "Pinned libaom 3.13.2 realtime encoding uses one thread, cpu-used 8, zero lookahead, YUV 4:2:0 color at CRF 32, and lossless grayscale alpha; higher source bit depths and source color profiles are converted by Chromium before encoding.",
      ],
      maxTestedBytes: avifOutputMaxTestedBytes[input],
      automatedTestStatus: "passed" as const,
      public: true,
    })),
    ...icoOutputProfiles.map(([id, input]) => ({
      id,
      input,
      output: "ico",
      engine: "image-browser" as const,
      route: "re-encode" as const,
      browserRequirements: input === "bmp"
        ? ["OffscreenCanvas", "File System Access"]
        : ["ImageDecoder", "OffscreenCanvas", "File System Access"],
      cpuClass: "medium" as const,
      memoryClass: "bounded-medium" as const,
      metadataLimitations: [
        "The output contains one PNG-compressed icon image; alternate icon sizes, EXIF, ICC profiles, textual metadata, and animation are not preserved.",
        ...(input === "bmp" ? ["BMP input is decoded from bounded rows and accepts uncompressed 24-bit or 32-bit Windows BMP pixels only; the BI_RGB fourth byte is treated as opaque."] : []),
      ],
      fidelityLimitations: [
        "Images larger than 256 pixels on either edge are scaled down proportionally to fit the ICO limit.",
      ],
      maxTestedBytes: imageMaxTestedBytes[input],
      automatedTestStatus: "passed" as const,
      public: true,
    })),
    ...animatedFrameArchiveProfiles.map(([id, input]) => ({
      id,
      input,
      output: "zip",
      engine: "image-browser" as const,
      route: "re-encode" as const,
      browserRequirements: [
        "ImageDecoder",
        "OffscreenCanvas",
        "File System Access",
      ],
      cpuClass: "medium" as const,
      memoryClass: "bounded-medium" as const,
      metadataLimitations: [
        "Every complete animation frame is rendered to a numbered PNG in a ZIP archive; frame timestamps, durations, dimensions, and repetition count are recorded in animation.json.",
        "EXIF, ICC profiles, textual metadata, and format-specific animation metadata outside frame timing and repetition count are not preserved.",
        "At most 1,000 frames, 8,388,608 pixels per frame, a 1,000:1 aggregate decoded expansion ratio, and ZIP32 output are accepted.",
      ],
      fidelityLimitations: [
        "PNG frames losslessly preserve the browser-decoded composited pixels, but the original animation compression and disposal operations are not retained as editable source data.",
      ],
      maxTestedBytes: animatedFrameArchiveMaxTestedBytes[input],
      automatedTestStatus: "passed" as const,
      public: true,
    })),
    ...animatedApngOutputProfiles.map(([id, input]) => ({
      id,
      input,
      output: "apng",
      engine: "image-browser" as const,
      route: "re-encode" as const,
      browserRequirements: [
        "ImageDecoder",
        "CompressionStream with DEFLATE",
        "File System Access",
      ],
      cpuClass: "medium" as const,
      memoryClass: "bounded-medium" as const,
      metadataLimitations: [
        "Every browser-decoded composited frame is encoded as a complete APNG frame with its source duration and loop count; RGBA is copied and PNG-Sub filtered in strips no larger than 256 KiB.",
        "EXIF, ICC profiles, textual metadata, source compression settings, frame rectangles, disposal operations, and blend operations are not copied.",
        "At most 1,000 frames, 8,388,608 pixels per frame, a 1,000:1 aggregate decoded expansion ratio, and durations representable by APNG's 16-bit rational fields are accepted.",
      ],
      fidelityLimitations: [
        "APNG losslessly preserves Chromium's decoded composited pixels; timing is exact when its reduced rational fits APNG and otherwise uses the closest bounded 16-bit rational.",
      ],
      maxTestedBytes: animatedApngOutputMaxTestedBytes[input],
      automatedTestStatus: "passed" as const,
      public: true,
    })),
    ...animatedGifOutputProfiles.map(([id, input]) => ({
      id,
      input,
      output: "gif",
      engine: "image-browser" as const,
      route: "re-encode" as const,
      browserRequirements: ["ImageDecoder", "File System Access"],
      cpuClass: "medium" as const,
      memoryClass: "bounded-medium" as const,
      metadataLimitations: [
        "Every browser-decoded composited frame is encoded as a complete GIF frame with equivalent playback repetition semantics; RGBA is copied and quantized in strips no larger than 256 KiB.",
        "EXIF, ICC profiles, textual metadata, source compression settings, frame rectangles, disposal operations, and blend operations are not copied.",
        "At most 1,000 frames, 8,388,608 pixels per frame, a 1,000:1 aggregate decoded expansion ratio, and durations representable by GIF's 16-bit centisecond field are accepted.",
      ],
      fidelityLimitations: [
        "GIF uses one deterministic RGB332 global palette with binary transparency; color is reduced to at most 255 opaque colors and alpha below 50% becomes transparent.",
        "Animated frame timing is rounded to the nearest nonzero centisecond because GIF cannot represent finer timing; a still frame without source timing uses GIF's valid zero delay.",
      ],
      maxTestedBytes: animatedGifOutputMaxTestedBytes[input],
      automatedTestStatus: "passed" as const,
      public: true,
    })),
    {
      id: "avif-to-zip",
      input: "avif",
      output: "zip",
      engine: "libavif-wasm",
      route: "re-encode",
      browserRequirements: ["WebAssembly", "Web Workers", "File System Access"],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Extracts up to 1,000 frames from an AVIF animation track at 8, 10, 12, or 16-bit source depth, with an 8,192-pixel edge, 8,388,608-pixel limit, and 16 MiB decoded-surface limit per frame; still-item-only AVIF is rejected by this animation profile.",
        "Each decoded frame is written incrementally as a stored PNG ZIP entry; exact timescale positions, durations, dimensions, channel counts, decoded sizes, and repetition count are recorded in animation.json.",
        "ICC profiles up to 4 MiB are embedded in each PNG; EXIF, XMP, crop, rotation, mirror transforms, and format-specific metadata outside frame timing and repetition count are rejected or not copied.",
      ],
      fidelityLimitations: [
        "PNG preserves the bounded RGB or RGBA frames decoded by pinned libavif/libaom and FFmpeg color conversion; chroma-subsampled lossy AVIF cannot reconstruct the pre-encoding source exactly.",
      ],
      maxTestedBytes: 23_391,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "svg-to-png",
      input: "svg",
      output: "png",
      engine: "svg-browser",
      route: "re-encode",
      browserRequirements: ["WebAssembly", "Web Workers", "File System Access"],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Only self-contained UTF-8 SVG with explicit paired width and height, or the standard 300\u00d7150 intrinsic default, is accepted within a 4 MiB source and 8-megapixel raster budget.",
        "One self-contained mask and one bounded Gaussian blur, offset, flood, composite, merge, or blend filter chain may each be applied once within a 6-megapixel effect budget and eight total filter primitives; every effect region must be explicit and remain inside the raster.",
        "Scripts, event handlers, external resources, and links are rejected before rasterization; URL references are limited to declared local paint, clip, filter, and mask fragments.",
        "Text is rejected because system fonts are disabled and no pinned font set is shipped; CSS and use-element expansion are rejected because the current lexical preflight cannot safely bound their cascade, resource, or expanded-element costs.",
        "Animation is rejected because the static renderer exposes no bounded deterministic timeline or frame interface; unsupported filter primitives, DTDs, custom entities, CDATA, and processing instructions are also rejected.",
        "Vector structure, text editability, metadata, and color profiles are not retained in PNG output.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 470_390,
      // Historical functional reports remain retained, but source/fixed-cap,
      // current-browser fidelity, memory and recovery qualification are open.
      automatedTestStatus: "pending",
      public: false,
    },
    {
      id: "tiff-to-zip",
      input: "tiff",
      output: "zip",
      engine: "libtiff-wasm",
      route: "re-encode",
      browserRequirements: ["WebAssembly", "Web Workers", "File System Access"],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Every accepted TIFF image directory is decoded to a numbered PNG and streamed immediately into ZIP32 output; pages.json records ordered dimensions, sample depth, channel count, and decoded size.",
        "At most 1,000 pages, 16,777,216 pixels per page, 64 GiB aggregate decoded data, a 1,000:1 aggregate expansion ratio, and ZIP32 output are accepted.",
        "EXIF, ICC profiles, resolution, textual metadata, thumbnails, and private TIFF tags are not copied to PNG pages.",
      ],
      fidelityLimitations: [
        "Associated alpha is converted to PNG's unassociated alpha representation with bounded 8- or 16-bit rounding.",
      ],
      maxTestedBytes: 50_374_456,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "tiff-to-png",
      input: "tiff",
      output: "png",
      engine: "libtiff-wasm",
      route: "re-encode",
      browserRequirements: ["WebAssembly", "Web Workers", "File System Access"],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Accepts one strip- or tile-organized contiguous or separated-planar grayscale, RGB, or RGBA image at 8 or 16 bits per sample; 8-bit palette images are also accepted.",
        "Supports none, PackBits, LZW, Deflate, and baseline JPEG compression plus TIFF orientations 1 through 8; transposed orientations use bounded output-row stripes, and multipage input converts only the first page with an explicit warning.",
        "EXIF, ICC profiles, resolution, textual metadata, thumbnails, and private TIFF tags are not copied to PNG.",
      ],
      fidelityLimitations: [
        "Associated alpha is converted to PNG's unassociated alpha representation with bounded 8- or 16-bit rounding.",
      ],
      maxTestedBytes: 50_348_250,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "jxl-to-png",
      input: "jxl",
      output: "png",
      engine: "libjxl-wasm",
      route: "re-encode",
      browserRequirements: ["WebAssembly", "Web Workers", "File System Access"],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Accepts grayscale, grayscale-alpha, RGB, and RGBA JPEG XL images with integer samples up to 16 bits, an 8,192-pixel edge limit, and an 8,388,608-pixel image limit.",
        "The encoded orientation is applied, associated alpha is converted to PNG's unassociated representation, and the target-data ICC profile is embedded when libjxl supplies one.",
        "Animation converts only the first fully rendered frame with an explicit warning; EXIF, XMP, preview images, thumbnails, text boxes, and non-alpha extra channels are not preserved as independent PNG metadata or channels.",
      ],
      fidelityLimitations: [
        "PNG losslessly preserves the bounded 8- or 16-bit pixels rendered by libjxl; lossy JPEG XL source information cannot be restored, and floating-point JPEG XL samples are not accepted by this profile.",
      ],
      maxTestedBytes: 630_393,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "jxl-to-zip",
      input: "jxl",
      output: "zip",
      engine: "libjxl-wasm",
      route: "re-encode",
      browserRequirements: ["WebAssembly", "Web Workers", "File System Access"],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Extracts up to 1,000 coalesced displayed frames from grayscale, grayscale-alpha, RGB, or RGBA JPEG XL at integer depths up to 16 bits, with an 8,192-pixel edge, 8,388,608-pixel limit, and 16 MiB decoded-surface limit per frame.",
        "Each frame is written incrementally as a stored PNG ZIP entry; animation timing, timebase, timecodes, last-frame state, and loop count are recorded in animation.json.",
        "The encoded orientation is applied and the target-data ICC profile is embedded in each PNG; EXIF, XMP, previews, thumbnails, frame names, text boxes, and non-alpha extra channels are not copied as independent metadata.",
      ],
      fidelityLimitations: [
        "PNG losslessly preserves each bounded coalesced frame rendered by libjxl; lossy JPEG XL source information cannot be restored, and floating-point JPEG XL samples are not accepted.",
      ],
      maxTestedBytes: 1_315_111,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: AVC_MP4_ID,
      input: "mkv",
      output: "mp4",
      engine: "ffmpeg-remux",
      route: "stream-copy",
      browserRequirements: ["WebAssembly", "WebAssembly JSPI", "Web Workers", "BYOB byte streams", "SharedArrayBuffer", "cross-origin isolation", "File System Access"],
      cpuClass: "low",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Copies H.264 video and AAC audio tracks without re-encoding. HEVC and other codecs are not accepted.",
        "Subtitles, attachments and chapters are excluded. Compatible language tags are copied; unsupported container metadata may be omitted.",
        "Writes fragmented MP4 directly to the selected destination. Players must support fragments and track edit lists for synchronized playback.",
      ],
      fidelityLimitations: [
        mkvIsoTimingLimit,
        `High-rate H.264 openings require one video track, up to ${AVC_WIDE_LIMIT.toLocaleString("en-US")} input bytes and a 5 MB timing check. Ambiguous timestamps stop the copy. Long saves can exceed the tested memory budget when Chrome starts background services.`,
      ],
      maxTestedBytes: AVC_MP4_LIMIT,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "mkv-to-mp4",
      input: "mkv",
      output: "mp4",
      engine: "ffmpeg-remux",
      route: "stream-copy",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Lossless stream copy accepts H.264 or HEVC video with AAC audio; other source codecs are rejected unless a separately verified re-encoding route is selected.",
        "SRT subtitles and container-incompatible attachments are explicitly excluded.",
        "Source chapters are not copied by this initial fragmented-MP4 profile.",
        "For current Chrome direct saves, the mux is written to quota-preflighted browser-private storage, copied to the selected destination through one reusable 512 KiB buffer, and deleted on every terminal path.",
      ],
      fidelityLimitations: [
        "The released muxer shifted source presentation timestamps in a verified HEVC/AAC fixture: video by 83 ms and audio packets by 21–83 ms. Exact source timing is not certified.",
        "The single-worker pipeline failed the second 9.51 GB save. The separate file worker passed four original saves but failed the second 5.35 GB save.",
      ],
      maxTestedBytes: 10_737_988_703,
      automatedTestStatus: "failed",
      public: false,
      publicationHold: {
        title: "HEVC MKV to MP4 stream copy is temporarily unavailable.",
        reason: "Copying HEVC video and AAC audio worked on a 2.96 GB file, but a 5.35 GB recovery save reached 304.8 MiB in Chrome, above the 250 MiB limit. The MPEG-4 Part 2 option re-encodes video without audio.",
        evidenceFiles: [
          "evidence/2026-11-08-mkv-staged-timeline-cause.json",
          "evidence/2026-11-16T13-03-58-368Z-mkv-hevc-header-core-production-staged-original-repeats.json",
          "evidence/2026-12-11-mkv-repeat-change-headroom.json",
          "evidence/2026-12-20T14-09-16-945Z-mkv-pipeline-scale-near10gb-repeats-sessions.json",
          "evidence/2026-12-21T02-05-59-521Z-mkv-hevc-header-core-production-static-scale-5gb-repeats-sessions.json",
          "evidence/2026-12-21T04-23-59-721Z-mkv-transfer-original-repeats-sessions.json",
          "evidence/2026-12-21T07-03-55-762Z-mkv-transfer-original-repeats.json",
          "evidence/2026-12-21T07-09-48-251Z-mkv-hevc-header-core-production-static-scale-5gb-repeats-sessions.json",
          "evidence/2026-12-21T18-10-44-356Z-mp4-hevc-picked-original.json",
          "evidence/2026-12-21T18-13-21-519Z-mp4-hevc-picked-5gb.json",
        ],
      },
    },
    {
      id: "mkv-to-m4a",
      input: "mkv",
      output: "m4a",
      engine: "ffmpeg-remux",
      route: "stream-copy",
      browserRequirements: [
        "WebAssembly",
        "WebAssembly JSPI",
        "Web Workers",
        "BYOB byte streams",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "M4A copies all AAC audio tracks without re-encoding. An incompatible audio track blocks the whole file.",
        "Video, subtitle, and attachment streams are explicitly excluded from the audio-only destination.",
        "Source chapters are not copied into this initial M4A profile.",
      ],
      fidelityLimitations: [
        "Startup trim is preserved when declared in the inspected MKV header. Players must honor track edit lists. Undetected delay and trailing padding may change playback.",
      ],
      maxTestedBytes: 2_958_573_265,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "mov-to-mp4",
      input: "mov",
      output: "mp4",
      engine: "ffmpeg-remux",
      route: "stream-copy",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Lossless stream copy accepts H.264 or HEVC video with AAC audio; other source codecs are rejected unless a separately verified re-encoding route is selected.",
        "QuickTime subtitle, timecode, data, and attached-picture streams are explicitly excluded.",
        "Source chapters are not copied by this fragmented-MP4 profile.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 149_251_969,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "mov-to-m4a",
      input: "mov",
      output: "m4a",
      engine: "ffmpeg-remux",
      route: "stream-copy",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Lossless M4A extraction accepts AAC audio; other source audio codecs require a separately verified re-encoding route.",
        "Video, subtitle, timecode, data, and cover-art streams are explicitly excluded from the audio-only destination.",
        "Source chapters are not copied into this M4A profile.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 149_251_969,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "mov-to-wav",
      input: "mov",
      output: "wav",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Only the first audio stream is converted.",
        "Video, subtitle, timecode, data, and cover-art streams are explicitly excluded.",
        "WAV cannot preserve every QuickTime language, artwork, or container tag.",
        "Source chapters are not copied into WAV.",
      ],
      fidelityLimitations: [
        "AAC is decoded to uncompressed 16-bit little-endian PCM; 16-bit ALAC is decoded losslessly to the same PCM representation.",
      ],
      maxTestedBytes: 149_251_969,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "3gp-to-mp4",
      input: "3gp",
      output: "mp4",
      engine: "ffmpeg-remux",
      route: "stream-copy",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Lossless stream copy accepts H.264 video with AAC audio; other 3GP codec combinations require a separately verified route.",
        "3GP subtitle, timed-metadata, data, and attached-picture streams are explicitly excluded.",
        "Source chapters are not copied by this fragmented-MP4 profile.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 167_130_850,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "3gp-to-m4a",
      input: "3gp",
      output: "m4a",
      engine: "ffmpeg-remux",
      route: "stream-copy",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Lossless M4A extraction accepts AAC audio; other 3GP audio codecs require a separately verified route.",
        "Video, subtitle, timed-metadata, data, and cover-art streams are explicitly excluded from the audio-only destination.",
        "3GP-specific metadata and chapters are not copied into M4A.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 167_130_850,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "3gp-to-wav",
      input: "3gp",
      output: "wav",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Only the first AAC or 8 kHz mono AMR-NB audio stream is converted; AMR-NB is certified through 156,907,373 bytes.",
        "Video, subtitle, timed-metadata, data, cover-art, and additional audio streams are explicitly excluded.",
        "WAV cannot preserve 3GP metadata, language descriptors, artwork, or chapters.",
      ],
      fidelityLimitations: [
        "AAC or AMR-NB is decoded and encoded as uncompressed 16-bit little-endian PCM; this cannot restore information already discarded by either source codec.",
      ],
      maxTestedBytes: 167_130_850,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "mpeg-ts-to-mp4",
      input: "mpeg-ts",
      output: "mp4",
      engine: "ffmpeg-remux",
      route: "stream-copy",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Lossless stream copy accepts H.264 or HEVC video with AAC audio; other source codecs are rejected unless a separately verified re-encoding route is selected.",
        "Transport-stream programs, service data, teletext, subtitles, and unsupported data streams are explicitly excluded.",
        "Source chapters are not copied by this fragmented-MP4 profile.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 175_444_796,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "mpeg-ts-to-m4a",
      input: "mpeg-ts",
      output: "m4a",
      engine: "ffmpeg-remux",
      route: "stream-copy",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Lossless M4A extraction accepts AAC audio; other source audio codecs require a separately verified re-encoding route.",
        "Video, additional programs, subtitles, teletext, and data streams are explicitly excluded from the audio-only destination.",
        "Transport-specific service metadata and chapters are not copied into M4A.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 175_444_796,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "mpeg-ts-to-wav",
      input: "mpeg-ts",
      output: "wav",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Only the first audio stream is converted.",
        "Video, additional programs, subtitles, teletext, and data streams are explicitly excluded.",
        "WAV cannot preserve transport-service metadata, language descriptors, artwork, or chapters.",
      ],
      fidelityLimitations: [
        "AAC is decoded and encoded as uncompressed 16-bit little-endian PCM.",
      ],
      maxTestedBytes: 175_444_796,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "flv-to-mp4",
      input: "flv",
      output: "mp4",
      engine: "ffmpeg-remux",
      route: "stream-copy",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Lossless stream copy accepts H.264 video with AAC audio; other FLV codecs are rejected unless a separately verified re-encoding route is selected.",
        "FLV script-data, cue points, unsupported data streams, and unsupported metadata are explicitly excluded.",
        "Source chapters are not copied by this fragmented-MP4 profile.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 167_517_193,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "flv-to-m4a",
      input: "flv",
      output: "m4a",
      engine: "ffmpeg-remux",
      route: "stream-copy",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Lossless M4A extraction accepts AAC audio; other FLV audio codecs require a separately verified re-encoding route.",
        "Video, script-data, cue points, and unsupported data streams are explicitly excluded from the audio-only destination.",
        "FLV-specific metadata and chapters are not copied into M4A.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 167_517_193,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "flv-to-wav",
      input: "flv",
      output: "wav",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Only the first audio stream is converted.",
        "Video, script-data, cue points, and unsupported data streams are explicitly excluded.",
        "WAV cannot preserve FLV metadata, language descriptors, artwork, or chapters.",
      ],
      fidelityLimitations: [
        "AAC is decoded and encoded as uncompressed 16-bit little-endian PCM.",
      ],
      maxTestedBytes: 167_517_193,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "avi-to-mp4",
      input: "avi",
      output: "mp4",
      engine: "ffmpeg-remux",
      route: "stream-copy",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Lossless stream copy accepts MPEG-4 Part 2 video with MP3 audio; other AVI codec combinations require a separately verified route.",
        "AVI subtitle, data, attached-picture, and unsupported auxiliary streams are explicitly excluded.",
        "AVI metadata and chapters are not copied by this fragmented-MP4 profile.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 230_929_466,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "avi-to-wav",
      input: "avi",
      output: "wav",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Only the first MP3 audio stream is converted.",
        "Video, subtitle, data, attached-picture, and additional audio streams are explicitly excluded.",
        "WAV cannot preserve AVI metadata or chapters.",
      ],
      fidelityLimitations: [
        "MP3 is decoded and encoded as uncompressed 16-bit little-endian PCM.",
      ],
      maxTestedBytes: 230_929_466,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "mp4-to-m4a",
      input: "mp4",
      output: "m4a",
      engine: "ffmpeg-remux",
      route: "stream-copy",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Lossless M4A extraction accepts AAC audio; other source audio codecs require a separately verified re-encoding route.",
        "Video, subtitle, and cover-art streams are explicitly excluded from the audio-only destination.",
        "Source chapters are not copied into this initial M4A profile.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 2_964_855_971,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "aac-to-m4a",
      input: "aac",
      output: "m4a",
      engine: "ffmpeg-remux",
      route: "stream-copy",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Raw ADTS carries no chapters, artwork, language tag, or general container metadata to preserve.",
        "AAC frame timing is synthesized by the ADTS demuxer and written into fragmented M4A.",
      ],
      fidelityLimitations: [
        "AAC frames are copied losslessly; ADTS transport headers are replaced with MPEG-4 AudioSpecificConfig metadata.",
      ],
      maxTestedBytes: 134_367_785,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "aac-to-wav",
      input: "aac",
      output: "wav",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Only the raw AAC audio stream is converted.",
        "WAV cannot preserve ADTS transport fields and raw ADTS has no container artwork, chapters, or general tags.",
      ],
      fidelityLimitations: [
        "Lossy AAC is decoded and encoded as uncompressed 16-bit little-endian PCM.",
      ],
      maxTestedBytes: 134_367_785,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "aac-to-flac",
      input: "aac",
      output: "flac",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Only the raw AAC audio stream is converted and raw ADTS supplies no artwork, chapters, language tag, or general container metadata.",
      ],
      fidelityLimitations: [
        "FLAC preserves the decoded 16-bit PCM but cannot restore information already discarded by AAC encoding.",
      ],
      maxTestedBytes: 134_367_785,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "mkv-to-wav",
      input: "mkv",
      output: "wav",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Only the first audio stream is converted.",
        "Video, subtitle, and attachment streams are explicitly excluded.",
        "WAV cannot preserve every Matroska language or container tag.",
        "Source chapters are not copied into WAV.",
      ],
      fidelityLimitations: [
        "AAC is decoded and encoded as uncompressed 16-bit little-endian PCM.",
      ],
      maxTestedBytes: 2_958_573_265,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "mp4-to-wav",
      input: "mp4",
      output: "wav",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Only the first audio stream is converted.",
        "Video, subtitle, and cover-art streams are explicitly excluded.",
        "WAV cannot preserve every MPEG-4 language, artwork, or container tag.",
        "Source chapters are not copied into WAV.",
      ],
      fidelityLimitations: [
        "AAC is decoded and encoded as uncompressed 16-bit little-endian PCM.",
      ],
      maxTestedBytes: 2_964_855_971,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "m4a-to-wav",
      input: "m4a",
      output: "wav",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Only the first audio stream is converted.",
        "WAV cannot preserve every MPEG-4 language, artwork, or container tag.",
        "Source chapters are not copied into WAV.",
      ],
      fidelityLimitations: [
        "AAC is decoded and encoded as uncompressed 16-bit little-endian PCM.",
      ],
      maxTestedBytes: 140_941_469,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "mp3-to-wav",
      input: "mp3",
      output: "wav",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "This bounded PCM profile does not carry MP3 ID3 tags or embedded artwork into WAV.",
      ],
      fidelityLimitations: [
        "MP3 is decoded and encoded as uncompressed 16-bit little-endian PCM.",
      ],
      maxTestedBytes: 50_401_224,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "flac-to-wav",
      input: "flac",
      output: "wav",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "This bounded PCM profile does not carry FLAC tags or embedded artwork into WAV.",
      ],
      fidelityLimitations: [
        "Samples are represented as signed 16-bit little-endian PCM; higher FLAC bit depths are reduced.",
      ],
      maxTestedBytes: 52_298_514,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "aiff-to-wav",
      input: "aiff",
      output: "wav",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "This initial route accepts signed 16-bit big-endian PCM AIFF input.",
        "Only AIFF text tags recognized by the demuxer and representable by WAV are offered to the destination; markers, instrument/application chunks, embedded artwork, and other AIFF-specific metadata are not preserved.",
      ],
      fidelityLimitations: [
        "Signed 16-bit PCM samples are converted from big-endian AIFF to little-endian WAV without lossy encoding or bit-depth reduction.",
      ],
      maxTestedBytes: 201_600_102,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "ogg-to-wav",
      input: "ogg",
      output: "wav",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Vorbis comments and artwork are not carried into this PCM WAV profile.",
      ],
      fidelityLimitations: [
        "Vorbis is decoded and represented as signed 16-bit little-endian PCM.",
      ],
      maxTestedBytes: 4_580_949,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "opus-to-wav",
      input: "opus",
      output: "wav",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Opus tags and artwork are not carried into this PCM WAV profile.",
      ],
      fidelityLimitations: [
        "Opus is decoded and represented as signed 16-bit little-endian PCM.",
      ],
      maxTestedBytes: 40_289_464,
      automatedTestStatus: "passed",
      public: true,
    },
    standaloneAiffProfile("m4a"),
    standaloneAiffProfile("aac"),
    standaloneAiffProfile("amr"),
    standaloneAiffProfile("mp3"),
    standaloneAiffProfile("flac"),
    standaloneAiffProfile("wav"),
    standaloneAiffProfile("wma"),
    standaloneAiffProfile("ogg"),
    standaloneAiffProfile("opus"),
    containerAiffProfile("mkv"),
    containerAiffProfile("mp4"),
    containerAiffProfile("mov"),
    containerAiffProfile("mpeg-ts"),
    containerAiffProfile("flv"),
    containerAiffProfile("avi"),
    containerAiffProfile("ogv"),
    containerAiffProfile("webm"),
    webmAudioOutputProfile("wav"),
    webmAudioOutputProfile("flac"),
    webmAudioOutputProfile("amr"),
    webmAudioOutputProfile("mp3"),
    webmAudioOutputProfile("aac"),
    containerAmrOutputProfile("mkv"),
    containerAmrOutputProfile("mp4"),
    containerAmrOutputProfile("mov"),
    containerAmrOutputProfile("mpeg-ts"),
    containerAmrOutputProfile("flv"),
    containerAmrOutputProfile("avi"),
    containerAmrOutputProfile("ogv"),
    legacyContainerAacOutputProfile("avi"),
    legacyContainerAacOutputProfile("ogv"),
    containerLossyAudioProfile("mp4", "opus"),
    containerLossyAudioProfile("mov", "opus"),
    containerLossyAudioProfile("mpeg-ts", "opus"),
    containerLossyAudioProfile("flv", "opus"),
    containerLossyAudioProfile("avi", "opus"),
    containerLossyAudioProfile("ogv", "opus"),
    containerLossyAudioProfile("mp4", "ogg"),
    containerLossyAudioProfile("mov", "ogg"),
    containerLossyAudioProfile("mpeg-ts", "ogg"),
    containerLossyAudioProfile("flv", "ogg"),
    containerLossyAudioProfile("avi", "ogg"),
    containerLossyAudioProfile("ogv", "mp3"),
    containerM4aProfile("avi"),
    containerM4aProfile("ogv"),
    containerM4aProfile("webm"),
    threeGpAmrExtractionProfile,
    standaloneAmrOutputProfile("m4a"),
    standaloneAmrOutputProfile("aac"),
    standaloneAmrOutputProfile("mp3"),
    standaloneAmrOutputProfile("flac"),
    standaloneAmrOutputProfile("wav"),
    standaloneAmrOutputProfile("wma"),
    standaloneAmrOutputProfile("aiff"),
    standaloneAmrOutputProfile("ogg"),
    standaloneAmrOutputProfile("opus"),
    standaloneMp3OutputProfile("m4a"),
    standaloneMp3OutputProfile("aac"),
    standaloneMp3OutputProfile("amr"),
    standaloneMp3OutputProfile("flac"),
    standaloneMp3OutputProfile("wav"),
    standaloneMp3OutputProfile("wma"),
    standaloneMp3OutputProfile("aiff"),
    standaloneMp3OutputProfile("ogg"),
    standaloneMp3OutputProfile("opus"),
    standaloneAacOutputProfile("m4a"),
    standaloneAacOutputProfile("amr"),
    standaloneAacOutputProfile("mp3"),
    standaloneAacOutputProfile("flac"),
    standaloneAacOutputProfile("wav"),
    standaloneAacOutputProfile("wma"),
    standaloneAacOutputProfile("aiff"),
    standaloneAacOutputProfile("ogg"),
    standaloneAacOutputProfile("opus"),
    standaloneOpusOutputProfile("m4a"),
    standaloneOpusOutputProfile("aac"),
    standaloneOpusOutputProfile("amr"),
    standaloneOpusOutputProfile("mp3"),
    standaloneOpusOutputProfile("flac"),
    standaloneOpusOutputProfile("wav"),
    standaloneOpusOutputProfile("wma"),
    standaloneOpusOutputProfile("aiff"),
    standaloneOpusOutputProfile("ogg"),
    standaloneVorbisOutputProfile("m4a"),
    standaloneVorbisOutputProfile("aac"),
    standaloneVorbisOutputProfile("amr"),
    standaloneVorbisOutputProfile("amr-wb"),
    standaloneVorbisOutputProfile("mp3"),
    standaloneVorbisOutputProfile("flac"),
    standaloneVorbisOutputProfile("wav"),
    standaloneVorbisOutputProfile("wma"),
    standaloneVorbisOutputProfile("aiff"),
    standaloneVorbisOutputProfile("opus"),
    threeGpAmrOutputProfile("aiff"),
    threeGpAmrOutputProfile("mp3"),
    threeGpAmrOutputProfile("opus"),
    threeGpAmrOutputProfile("ogg"),
    containerFlacProfile("mkv"),
    containerFlacProfile("mp4"),
    containerFlacProfile("mov"),
    containerFlacProfile("3gp"),
    containerFlacProfile("mpeg-ts"),
    containerFlacProfile("flv"),
    containerFlacProfile("avi"),
    containerFlacProfile("ogv"),
    {
      id: "m4a-to-flac",
      input: "m4a",
      output: "flac",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Compatible text metadata is copied where FLAC can represent it; MPEG-4-only fields are not carried into this FLAC profile.",
      ],
      fidelityLimitations: [
        "For AAC input, FLAC preserves decoded 16-bit PCM but cannot restore discarded source information; 16-bit ALAC input remains sample-exact.",
      ],
      maxTestedBytes: 140_941_469,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "mp3-to-flac",
      input: "mp3",
      output: "flac",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Compatible ID3 text metadata is copied where FLAC can represent it; ID3-only fields are not carried into this FLAC profile.",
      ],
      fidelityLimitations: [
        "MP3 is lossy; FLAC preserves the decoded 16-bit PCM but cannot restore discarded source information.",
      ],
      maxTestedBytes: 50_401_224,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "wav-to-flac",
      input: "wav",
      output: "flac",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "This initial route accepts signed 16-bit little-endian PCM WAV input.",
        "Only RIFF text tags recognized by the demuxer and representable as FLAC comments are offered to the destination; cue points, broadcast/iXML/application chunks, and other WAV-specific metadata are not preserved.",
      ],
      fidelityLimitations: [
        "FLAC losslessly preserves the decoded signed 16-bit PCM samples.",
      ],
      maxTestedBytes: 201_600_106,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "aiff-to-flac",
      input: "aiff",
      output: "flac",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "The certified input is signed 16-bit big-endian PCM AIFF; AIFF-only chunks are excluded.",
        "Compatible text metadata is copied when FLAC can represent it.",
      ],
      fidelityLimitations: [],
      maxTestedBytes: 220_800_108,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "ogg-to-flac",
      input: "ogg",
      output: "flac",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "The certified input codec is Vorbis in Ogg; other Ogg audio codecs use separately tested profiles.",
        "Compatible Vorbis comments are copied into FLAC.",
      ],
      fidelityLimitations: [
        "Vorbis is lossy; FLAC preserves the decoded 16-bit representation but cannot restore discarded source information.",
      ],
      maxTestedBytes: 144_431_506,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "opus-to-flac",
      input: "opus",
      output: "flac",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "The certified input codec is Opus in Ogg; compatible comments are copied into FLAC.",
      ],
      fidelityLimitations: [
        "Opus is lossy; FLAC preserves the decoded 16-bit representation but cannot restore discarded source information.",
      ],
      maxTestedBytes: 147_964_541,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "wav-to-alac",
      input: "wav",
      output: "alac",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "This initial route accepts signed 16-bit little-endian PCM WAV input.",
        "RIFF-only metadata and embedded artwork cannot be represented by this bounded audio profile.",
      ],
      fidelityLimitations: [
        "The PCM samples are encoded losslessly as 16-bit Apple Lossless audio in fragmented M4A.",
      ],
      maxTestedBytes: 153_600_106,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "flac-to-alac",
      input: "flac",
      output: "alac",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "FLAC comments are copied only when the M4A container can represent them; embedded artwork is excluded.",
      ],
      fidelityLimitations: [
        "16-bit FLAC samples remain lossless; higher source bit depths are reduced to signed 16-bit before ALAC encoding.",
      ],
      maxTestedBytes: 138_185_686,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "wma-to-wav",
      input: "wma",
      output: "wav",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "The certified input codec is WMA2; broader WMA-family variants remain outside the tested public matrix.",
        "ASF artwork and container-only tags are excluded.",
      ],
      fidelityLimitations: [
        "Lossy WMA audio is decoded and represented as signed 16-bit little-endian PCM.",
      ],
      maxTestedBytes: 142_503_082,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "wma-to-flac",
      input: "wma",
      output: "flac",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "The certified input codec is WMA2; broader WMA-family variants remain outside the tested public matrix.",
        "Compatible ASF text tags are copied where FLAC can represent them; ASF-only fields are excluded.",
      ],
      fidelityLimitations: [
        "FLAC preserves the decoded 16-bit representation but cannot restore information already lost by WMA compression.",
      ],
      maxTestedBytes: 142_503_082,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "wav-to-wma",
      input: "wav",
      output: "wma",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "This initial route accepts signed 16-bit little-endian PCM WAV input.",
        "Compatible text tags are copied into ASF; RIFF-only metadata and artwork are excluded.",
      ],
      fidelityLimitations: [
        "Audio is resampled to 48 kHz when needed and encoded as lossy WMA2 at 320 kbit/s; layouts above stereo are downmixed to stereo.",
      ],
      maxTestedBytes: 153_600_104,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "flac-to-wma",
      input: "flac",
      output: "wma",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Compatible FLAC comments are copied into ASF; embedded artwork is excluded.",
      ],
      fidelityLimitations: [
        "Audio is resampled to 48 kHz when needed and encoded as lossy WMA2 at 320 kbit/s; layouts above stereo are downmixed to stereo.",
      ],
      maxTestedBytes: 138_186_536,
      automatedTestStatus: "passed",
      public: true,
    },
    standaloneWmaOutputProfile("m4a"),
    standaloneWmaOutputProfile("aac"),
    standaloneWmaOutputProfile("amr-wb"),
    standaloneWmaOutputProfile("mp3"),
    standaloneWmaOutputProfile("aiff"),
    standaloneWmaOutputProfile("ogg"),
    standaloneWmaOutputProfile("opus"),
    containerWmaOutputProfile("mkv"),
    containerWmaOutputProfile("mp4"),
    containerWmaOutputProfile("mov"),
    containerWmaOutputProfile("3gp"),
    containerWmaOutputProfile("mpeg-ts"),
    containerWmaOutputProfile("flv"),
    containerWmaOutputProfile("avi"),
    containerWmaOutputProfile("ogv"),
    containerWmaOutputProfile("webm"),
    {
      id: "amr-to-wav",
      input: "amr",
      output: "wav",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "The certified input is a raw 8 kHz mono AMR-NB stream; AMR-WB and 3GP-contained variants remain outside this profile.",
        "Raw AMR has no general tag or artwork representation to preserve in WAV.",
      ],
      fidelityLimitations: [
        "Lossy AMR-NB audio is decoded and represented as signed 16-bit little-endian PCM.",
      ],
      maxTestedBytes: 134_229_414,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "amr-to-flac",
      input: "amr",
      output: "flac",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "The certified input is a raw 8 kHz mono AMR-NB stream; AMR-WB and 3GP-contained variants remain outside this profile.",
        "Raw AMR has no general tag or artwork representation to preserve in FLAC.",
      ],
      fidelityLimitations: [
        "FLAC preserves the decoded 16-bit representation but cannot restore information already lost by AMR-NB compression.",
      ],
      maxTestedBytes: 134_229_414,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "amr-wb-to-wav",
      input: "amr-wb",
      output: "wav",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "The certified input is mono 16 kHz AMR-WB in a 3GP/ISOBMFF .awb file.",
        "Only the first audio stream is converted; container metadata, artwork, chapters, and additional streams are excluded.",
      ],
      fidelityLimitations: [
        "Lossy AMR-WB audio is decoded and represented as signed 16-bit little-endian PCM.",
      ],
      maxTestedBytes: 137_420_809,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "amr-wb-to-flac",
      input: "amr-wb",
      output: "flac",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "The certified input is mono 16 kHz AMR-WB in a 3GP/ISOBMFF .awb file.",
        "Only the first audio stream is converted; container-only metadata, chapters, and additional streams are excluded.",
      ],
      fidelityLimitations: [
        "FLAC losslessly preserves the decoded signed 16-bit representation but cannot restore information discarded by AMR-WB compression.",
      ],
      maxTestedBytes: 137_420_809,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "amr-wb-to-mp3",
      input: "amr-wb",
      output: "mp3",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "The certified input is mono 16 kHz AMR-WB in a 3GP/ISOBMFF .awb file.",
        "Only the first audio stream is converted; container-only metadata, chapters, and additional streams are excluded.",
      ],
      fidelityLimitations: [
        "Lossy AMR-WB audio is re-encoded as mono 16 kHz, 64 kbit/s MP3; discarded source information cannot be restored.",
      ],
      maxTestedBytes: 137_420_809,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "amr-wb-to-aiff",
      input: "amr-wb",
      output: "aiff",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "The certified input is mono 16 kHz AMR-WB in a 3GP/ISOBMFF .awb file.",
        "Only the first audio stream is converted; container metadata, artwork, chapters, and additional streams are excluded.",
      ],
      fidelityLimitations: [
        "Lossy AMR-WB audio is decoded and represented as signed 16-bit big-endian PCM.",
      ],
      maxTestedBytes: 137_420_809,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "amr-wb-to-opus",
      input: "amr-wb",
      output: "opus",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "The certified input is mono 16 kHz AMR-WB in a 3GP/ISOBMFF .awb file.",
        "Only the first audio stream is converted; container metadata, artwork, chapters, and additional streams are excluded.",
      ],
      fidelityLimitations: [
        "Lossy AMR-WB audio is re-encoded as 64 kbit/s VBR Opus at its preserved 16 kHz processing rate; discarded source information cannot be restored.",
      ],
      maxTestedBytes: 137_420_809,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "amr-wb-to-aac",
      input: "amr-wb",
      output: "aac",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "The certified input is mono 16 kHz AMR-WB in a 3GP/ISOBMFF .awb file.",
        "Only the first audio stream is converted; container metadata, artwork, chapters, and additional streams are excluded.",
      ],
      fidelityLimitations: [
        "Lossy AMR-WB audio is re-encoded as mono 16 kHz, 128 kbit/s AAC-LC; discarded source information cannot be restored.",
      ],
      maxTestedBytes: 137_420_809,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "mkv-to-ogv",
      input: "mkv",
      output: "ogv",
      engine: "ffmpeg-remux",
      route: "stream-copy",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "The certified input contains Theora video with optional Vorbis audio in Matroska; incompatible codecs are rejected before conversion.",
        "Compatible Theora and Vorbis streams are copied; subtitles, attachments, attached pictures, data streams, chapters, and incompatible streams are explicitly excluded.",
        "The OGV copy route drops source display-rotation metadata with a warning. It does not rotate the copied video pixels.",
        "The streaming Ogg output has no seek index; compatible text metadata is copied only where Ogg can represent it.",
      ],
      fidelityLimitations: [
        "Theora and Vorbis compressed packets are copied without decoding or re-encoding.",
      ],
      maxTestedBytes: 136_906_650,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "avi-to-ogv",
      input: "avi",
      output: "ogv",
      engine: "ffmpeg-video",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "high",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Only the first MPEG-4 Part 2 video stream is converted; AVI audio, additional video streams, subtitles, attached pictures, data, and chapters are explicitly excluded.",
        "Variable frame timing is normalized to the source average frame rate, or to the selected lower frame-rate cap without frame duplication or upconversion.",
        "AVI general, stream, language, disposition, and display-rotation metadata cannot be represented reliably by this bounded OGV profile and is explicitly excluded.",
      ],
      fidelityLimitations: [
        "Video is decoded, downscaled without upscaling to at most 640 pixels wide, and encoded as lossy Theora using quality-based VBR and the fastest certified speed level 2.",
        "Automatic quality uses Theora quality 7; the bounded controls can select smaller-file quality 4, balanced quality 7, or higher quality 9, plus a lower width or frame-rate cap.",
      ],
      maxTestedBytes: 143_180_538,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "mp4-to-ogv",
      input: "mp4",
      output: "ogv",
      engine: "ffmpeg-video",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "high",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Only the first H.264 or MPEG-4 Part 2 video stream is converted; MP4 audio, additional video streams, subtitles, attached pictures, data, and chapters are explicitly excluded.",
        "Variable frame timing is normalized to the source average frame rate, or to the selected lower frame-rate cap without frame duplication or upconversion.",
        "MP4 general, stream, language, disposition, display-rotation, and container metadata that OGV cannot represent reliably are explicitly excluded.",
      ],
      fidelityLimitations: [
        "Video is decoded, downscaled without upscaling to at most 640 pixels wide, and encoded as lossy Theora using quality-based VBR and the fastest certified speed level 2.",
        "Automatic quality uses Theora quality 7; the bounded controls can select smaller-file quality 4, balanced quality 7, or higher quality 9, plus a lower width or frame-rate cap.",
      ],
      maxTestedBytes: null,
      automatedTestStatus: "failed",
      public: false,
    },
    {
      id: "m2v-to-ogv",
      input: "m2v",
      output: "ogv",
      engine: "ffmpeg-video",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "high",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Only the MPEG-2 elementary video stream is converted; elementary streams contain no audio, chapters, attachments, or general container metadata.",
        "Raw MPEG-2 has no container timestamps; OGV timing is synthesized from the encoded sequence-header frame rate. Color descriptors cannot all be represented in OGV.",
        "Direct selected-destination saves use quota-preflighted browser-private staging, then copy through one 256 KiB buffer and delete the temporary file on every terminal path.",
      ],
      fidelityLimitations: [
        "Video is decoded, downscaled without upscaling to at most 640 pixels wide, and encoded as lossy Theora using quality-based VBR at speed level 2.",
        "Automatic quality uses Theora quality 7; the bounded controls can select smaller-file quality 4, balanced quality 7, or higher quality 9, plus a lower width or frame-rate cap. The maximum-quality setting was separately tested on the maximum-size source.",
      ],
      maxTestedBytes: 136_166_136,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "mkv-to-avi",
      input: "mkv",
      output: "avi",
      engine: "ffmpeg-remux",
      route: "stream-copy",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "low",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "The certified input contains MPEG-4 Part 2 or MPEG-2 video with optional MP3 audio in Matroska; incompatible codecs are rejected before conversion.",
        "Compatible MPEG-4 Part 2 or MPEG-2 video and MP3 streams are copied; subtitles, attachments, attached pictures, data streams, chapters, and incompatible streams are explicitly excluded.",
        "The AVI copy route drops source display-rotation metadata with a warning. It does not rotate the copied video pixels.",
        "AVI cannot retain all Matroska metadata, language, disposition, or timestamp fields; the conversion reports each excluded field class.",
        "The seekable OpenDML output uses 8 MiB RIFF segments and a pre-reserved master index sized for 128 GiB of output.",
        "The unpublished MKV-to-AVI candidate writes the random-access OpenDML mux into quota-preflighted browser-private storage, then copies it through one backpressured 64 KiB buffer and deletes the stage. Current Chrome cold-session memory peaks still exceed 250 MiB, so this route is withheld.",
      ],
      fidelityLimitations: [
        "MPEG-4 Part 2 or MPEG-2 video and MP3 compressed packets are copied without decoding or re-encoding.",
      ],
      maxTestedBytes: 215_339_432,
      automatedTestStatus: "failed",
      public: false,
    },
    ...(["mp4", "mov", "3gp", "mpeg-ts"] as const).map(
      (input): ConversionProfile => ({
        id: `${input}-to-avi`,
        input,
        output: "avi",
        engine: "ffmpeg-remux",
        route: "stream-copy" as const,
        browserRequirements: [
          "WebAssembly",
          "SharedArrayBuffer",
          "cross-origin isolation",
          "File System Access",
        ],
        cpuClass: "low" as const,
        memoryClass: "bounded-medium" as const,
        metadataLimitations: [
          input === "3gp"
            ? "The certified 3GP input contains MPEG-4 Part 2 video only; 3GP AAC or AMR audio cannot be represented by this AVI profile and is explicitly excluded."
            : `The certified ${input.toUpperCase()} input contains MPEG-4 Part 2 or MPEG-2 video with optional MP3 audio; other codec combinations require separate evidence.`,
          input === "3gp"
            ? "Compatible MPEG-4 Part 2 video is copied; audio, subtitles, attachments, attached pictures, data streams, chapters, and incompatible streams are explicitly excluded."
            : "Compatible MPEG-4 Part 2 or MPEG-2 video and MP3 streams are copied; subtitles, attachments, attached pictures, data streams, chapters, and incompatible streams are explicitly excluded.",
          "The AVI copy route drops source display-rotation metadata with a warning. It does not rotate the copied video pixels.",
          "AVI cannot retain every source-container metadata, language, disposition, or timestamp field; the conversion reports each excluded field class.",
          "The seekable OpenDML output uses 8 MiB RIFF segments and a pre-reserved master index sized for 128 GiB of output.",
          ...(input === "mp4" || input === "mov" || input === "3gp" || input === "mpeg-ts"
            ? [
                `For a selected destination, ${input.toUpperCase()}-to-AVI first writes the random-access OpenDML mux into browser-private storage, checks estimated quota, then copies it through one backpressured 256 KiB buffer and deletes the temporary file on success, cancellation, or failure. This is faster and uses less complete-browser memory than direct random-access writes.`,
              ]
            : []),
        ],
        fidelityLimitations: [
          input === "3gp"
            ? "MPEG-4 Part 2 compressed video packets are copied without decoding or re-encoding."
            : "MPEG-4 Part 2 or MPEG-2 video and any compatible MP3 compressed packets are copied without decoding or re-encoding.",
        ],
        maxTestedBytes: {
          mp4: 191_718_445,
          mov: 191_718_419,
          "3gp": 177_146_977,
          "mpeg-ts": 199_649_420,
        }[input],
        automatedTestStatus: "passed" as const,
        public: true,
      }),
    ),
    {
      id: "mkv-to-webm",
      input: "mkv",
      output: "webm",
      engine: "ffmpeg-video",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "high",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "This initial profile converts only the first non-attached video stream.",
        "AAC audio, subtitles, attachments, and additional video streams are explicitly excluded.",
        "Source chapters are explicitly excluded.",
        "Variable frame timing and rotation side data are not preserved; output uses the average source frame rate.",
      ],
      fidelityLimitations: [
        "Video is decoded, downscaled to at most 640 pixels wide, and encoded as lossy VP8 at 600 kbit/s.",
      ],
      maxTestedBytes: 2_958_573_265,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "mp4-to-webm",
      input: "mp4",
      output: "webm",
      engine: "ffmpeg-video",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "high",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Only the first non-attached video stream is converted.",
        "Audio, subtitles, attachments, additional video streams, and chapters are explicitly excluded.",
        "Variable frame timing and rotation side data are not preserved; output uses the average source frame rate.",
        "Compatible aspect-ratio, color, stream, and general metadata are copied where WebM can represent them.",
      ],
      fidelityLimitations: [
        "Video is decoded, downscaled to at most 640 pixels wide, and encoded as lossy VP8 at 600 kbit/s with no lookahead.",
      ],
      maxTestedBytes: 161_758_724,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "mov-to-webm",
      input: "mov",
      output: "webm",
      engine: "ffmpeg-video",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "high",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Only the first non-attached video stream is converted.",
        "Audio, subtitles, attachments, additional video streams, and chapters are explicitly excluded.",
        "Variable frame timing and rotation side data are not preserved; output uses the average source frame rate.",
        "Compatible aspect-ratio, color, stream, and general metadata are copied where WebM can represent them.",
      ],
      fidelityLimitations: [
        "Video is decoded, downscaled to at most 640 pixels wide, and encoded as lossy VP8 at 600 kbit/s with no lookahead.",
      ],
      maxTestedBytes: 147_136_647,
      automatedTestStatus: "passed",
      public: true,
    },
    legacyContainerWebmProfile("3gp", false),
    legacyContainerWebmProfile("mpeg-ts", false),
    legacyContainerWebmProfile("flv", false),
    aviWebmProfile(false),
    {
      id: "ogv-to-webm",
      input: "ogv",
      output: "webm",
      engine: "ffmpeg-video",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "high",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Only the first Theora video stream is converted and the first Vorbis audio stream is preserved.",
        "Additional video/audio streams, subtitles, attachments, and chapters are explicitly excluded.",
        "Compatible language, aspect-ratio, color, and general metadata are copied where WebM can represent them.",
        "Variable frame timing is normalized to the average source frame rate.",
      ],
      fidelityLimitations: [
        "Theora video is decoded and encoded as lossy VP8 at 600 kbit/s with no lookahead; Vorbis audio is copied losslessly.",
        "Video wider than 640 pixels is proportionally downscaled to enforce the measured CPU and memory budget.",
      ],
      maxTestedBytes: 137_778_644,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "mkv-to-webm-vp9",
      input: "mkv",
      output: "webm-vp9",
      engine: "ffmpeg-video",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "high",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "This specialist profile converts only the first non-attached video stream.",
        "Audio, subtitles, attachments, additional video streams, and chapters are explicitly excluded.",
        "Variable frame timing and rotation side data are not preserved; output uses the average source frame rate.",
        "Compatible aspect-ratio, color, stream, and general metadata are copied where WebM can represent them.",
      ],
      fidelityLimitations: [
        "Video is decoded, downscaled to at most 640 pixels wide, and encoded as lossy VP9 at 600 kbit/s in realtime mode with no lookahead.",
      ],
      maxTestedBytes: 181_825_549,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "mp4-to-webm-vp9",
      input: "mp4",
      output: "webm-vp9",
      engine: "ffmpeg-video",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "high",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Only the first non-attached video stream is converted.",
        "Audio, subtitles, attachments, additional video streams, and chapters are explicitly excluded.",
        "Variable frame timing and rotation side data are not preserved; output uses the average source frame rate.",
        "Compatible aspect-ratio, color, stream, and general metadata are copied where WebM can represent them.",
      ],
      fidelityLimitations: [
        "Video is decoded, downscaled to at most 640 pixels wide, and encoded as lossy VP9 at 600 kbit/s in realtime mode with no lookahead.",
      ],
      maxTestedBytes: 147_136_625,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "mov-to-webm-vp9",
      input: "mov",
      output: "webm-vp9",
      engine: "ffmpeg-video",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "high",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Only the first non-attached video stream is converted.",
        "Audio, subtitles, attachments, additional video streams, and chapters are explicitly excluded.",
        "Variable frame timing and rotation side data are not preserved; output uses the average source frame rate.",
        "Compatible aspect-ratio, color, stream, and general metadata are copied where WebM can represent them.",
      ],
      fidelityLimitations: [
        "Video is decoded, downscaled to at most 640 pixels wide, and encoded as lossy VP9 at 600 kbit/s in realtime mode with no lookahead.",
      ],
      maxTestedBytes: 147_136_647,
      automatedTestStatus: "passed",
      public: true,
    },
    legacyContainerWebmProfile("3gp", true),
    legacyContainerWebmProfile("mpeg-ts", true),
    legacyContainerWebmProfile("flv", true),
    aviWebmProfile(true),
    {
      id: "ogv-to-webm-vp9",
      input: "ogv",
      output: "webm-vp9",
      engine: "ffmpeg-video",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "high",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Only the first Theora video stream is converted and the first Vorbis audio stream is preserved.",
        "Additional video/audio streams, subtitles, attachments, and chapters are explicitly excluded.",
        "Compatible language, aspect-ratio, color, stream, and general metadata are copied where WebM can represent them.",
        "Variable frame timing is normalized to the average source frame rate.",
      ],
      fidelityLimitations: [
        "Theora video is decoded and encoded as lossy VP9 at 600 kbit/s in realtime mode with no lookahead; Vorbis audio is copied losslessly.",
        "Video wider than 640 pixels is proportionally downscaled to enforce the measured CPU and memory budget.",
      ],
      maxTestedBytes: 137_635_308,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "m2v-to-webm-vp9",
      input: "m2v",
      output: "webm-vp9",
      engine: "ffmpeg-video",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "high",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Only the MPEG-2 elementary video stream is converted; elementary streams contain no audio, chapters, attachments, or general container metadata.",
        "Frame timestamps are synthesized from the detected source frame rate.",
        "Compatible aspect-ratio and color descriptors are copied where WebM can represent them.",
      ],
      fidelityLimitations: [
        "MPEG-2 video is decoded and encoded as lossy VP9 at 600 kbit/s in realtime mode with no lookahead.",
        "Video wider than 640 pixels is proportionally downscaled; timing is normalized to the detected average frame rate.",
      ],
      maxTestedBytes: 136_166_136,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "ogv-to-wav",
      input: "ogv",
      output: "wav",
      engine: "ffmpeg-audio",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "medium",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Only the first Vorbis audio stream is converted.",
        "Video, subtitle, attachment, and additional audio streams are explicitly excluded.",
        "WAV cannot preserve Ogg metadata, language descriptors, artwork, or chapters.",
      ],
      fidelityLimitations: [
        "Vorbis is decoded and encoded as uncompressed 16-bit little-endian PCM.",
      ],
      maxTestedBytes: 137_635_308,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "mkv-to-mp4-mpeg4",
      input: "mkv",
      output: "mp4-mpeg4",
      engine: "ffmpeg-video",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "high",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "This initial specialist profile converts only the first video stream.",
        "Audio, subtitles, and attachments are explicitly excluded.",
        "Source chapters are explicitly excluded.",
        "Variable frame timing and rotation side data are not preserved; output uses the average source frame rate.",
      ],
      fidelityLimitations: [
        "Video is decoded and encoded as lossy MPEG-4 Part 2 at 2 Mbit/s.",
        "Only YUV 4:2:0 source frames are currently accepted.",
      ],
      maxTestedBytes: 2_958_573_265,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "m2v-to-mp4-mpeg4",
      input: "m2v",
      output: "mp4-mpeg4",
      engine: "ffmpeg-video",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "high",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Only the MPEG-2 elementary video stream is converted; elementary streams contain no audio, chapters, attachments, or general container metadata.",
        "Frame timestamps are synthesized from the detected source frame rate.",
        "Compatible aspect-ratio and color descriptors are copied where MP4 can represent them.",
      ],
      fidelityLimitations: [
        "MPEG-2 video is decoded and encoded as lossy MPEG-4 Part 2 at 2 Mbit/s with no B-frames.",
        "This bounded profile accepts YUV 4:2:0 decoded frames and normalizes timing to the detected average frame rate.",
      ],
      maxTestedBytes: 136_166_136,
      automatedTestStatus: "passed",
      public: true,
    },
    {
      id: "m2v-to-webm",
      input: "m2v",
      output: "webm",
      engine: "ffmpeg-video",
      route: "re-encode",
      browserRequirements: [
        "WebAssembly",
        "SharedArrayBuffer",
        "cross-origin isolation",
        "File System Access",
      ],
      cpuClass: "high",
      memoryClass: "bounded-medium",
      metadataLimitations: [
        "Only the MPEG-2 elementary video stream is converted; elementary streams contain no audio, chapters, attachments, or general container metadata.",
        "Frame timestamps are synthesized from the detected source frame rate.",
        "Compatible aspect-ratio and color descriptors are copied where WebM can represent them.",
      ],
      fidelityLimitations: [
        "MPEG-2 video is decoded and encoded as lossy VP8 at 600 kbit/s with no lookahead.",
        "Video wider than 640 pixels is proportionally downscaled; timing is normalized to the detected average frame rate.",
      ],
      maxTestedBytes: 136_166_136,
      automatedTestStatus: "passed",
      public: true,
    },
    h264InputProfile("mp4"),
    h264InputProfile("webm"),
    h264InputProfile("webm-vp9"),
    hevcInputProfile("webm"),
    hevcInputProfile("webm-vp9"),
    containerH264Profile("mkv"),
    containerH264Profile("mp4"),
    containerH264Profile("mov"),
    containerH264Profile("3gp"),
    containerH264Profile("mpeg-ts"),
    containerH264Profile("flv"),
    containerHevcProfile("mkv"),
    containerHevcProfile("mp4"),
    containerHevcProfile("mov"),
    containerHevcProfile("mpeg-ts"),
    containerMatroskaProfile("mp4"),
    containerMatroskaProfile("mov"),
    containerMatroskaProfile("3gp"),
    containerMatroskaProfile("mpeg-ts"),
    containerMatroskaProfile("flv"),
    containerMatroskaProfile("avi"),
    containerMatroskaProfile("webm"),
    containerMatroskaProfile("ogv"),
    containerMpegTsProfile("mkv"),
    containerMpegTsProfile("mp4"),
    containerMpegTsProfile("mov"),
    containerMpegTsProfile("3gp"),
    containerMpegTsProfile("flv"),
    containerMpegTsProfile("avi"),
    containerThreeGpProfile("mkv"),
    containerThreeGpProfile("mp4"),
    containerThreeGpProfile("mov"),
    containerThreeGpProfile("mpeg-ts"),
    containerThreeGpProfile("flv"),
    containerThreeGpProfile("avi"),
    containerMovProfile("mkv"),
    containerMovProfile("mp4"),
    containerMovProfile("3gp"),
    containerMovProfile("mpeg-ts"),
    containerMovProfile("flv"),
    containerMovProfile("avi"),
    containerFlvProfile("mkv"),
    containerFlvProfile("mp4"),
    containerFlvProfile("mov"),
    containerFlvProfile("3gp"),
    containerFlvProfile("mpeg-ts"),
    containerFlvProfile("avi"),
    mpeg2TransportProfile(),
    containerMpeg2Profile("mkv"),
    containerMpeg2Profile("mp4"),
    containerMpeg2Profile("mov"),
    containerMpeg2Profile("avi"),
    containerMpeg2Profile("mpeg-ts"),
    m4vMp4Profile(),
    containerM4vProfile("mkv"),
    containerM4vProfile("mp4"),
    containerM4vProfile("mov"),
    containerM4vProfile("avi"),
    containerM4vProfile("3gp"),
    av1WebmProfile("mkv"),
    av1WebmProfile("mp4"),
    ivfExtractionProfile("mkv"),
    ivfExtractionProfile("webm"),
    ivfExtractionProfile("mp4"),
    ivfInputProfile("webm-av1"),
    ivfInputProfile("mkv"),
    containerMp3Profile("mkv"),
    containerMp3Profile("mp4"),
    containerMp3Profile("mov"),
    containerMp3Profile("avi"),
    containerMp3Profile("mpeg-ts"),
    containerMp3Profile("flv"),
    containerAacProfile("mkv"),
    containerAacProfile("mp4"),
    containerAacProfile("mov"),
    containerAacProfile("3gp"),
    containerAacProfile("mpeg-ts"),
    containerAacProfile("flv"),
    containerOggAudioProfile("mkv", "ogg"),
    containerOggAudioProfile("webm", "ogg"),
    containerOggAudioProfile("ogv", "ogg"),
    containerOggAudioProfile("mkv", "opus"),
    containerOggAudioProfile("webm", "opus"),
    {
      id: MKV_SUBRIP_ID, input: "mkv", output: "srt", route: "stream", engine: "subtitle-stream",
      browserRequirements: ["Web Workers", "File System Access", "BYOB byte streams"],
      cpuClass: "low", memoryClass: "bounded-low",
      metadataLimitations: [
        "Select a UTF-8 SubRip track from one MKV (up to 2,958,573,265 bytes). Video, audio, other tracks, fonts, attachments, chapters, language and disposition flags are not included in the SRT file.",
      ],
      fidelityLimitations: [
        "Cue text, line breaks and inline markup are copied. Cue numbers are regenerated and times rounded to milliseconds. Requires explicit durations or a track default, one segment, finite clusters, cues up to 16 KiB and times below 100 hours. Encrypted, compressed, laced or transformed subtitles are rejected.",
      ],
      public: true, automatedTestStatus: "passed", maxTestedBytes: MKV_SUBRIP_LIMIT,
    },
  ] satisfies readonly ConversionProfile[]
).map(withBoundedAudioArtworkDisclosure);

export function formatById(id: string): FormatDefinition | undefined {
  return formats.find((format) => format.id === id);
}

export function detectFormat(file: Pick<File, "name" | "type">): string {
  const lowerName = file.name.toLowerCase();
  const compoundFormat = formats.find((format) =>
    format.extensions.some(
      (extension) =>
        extension.includes(".") && lowerName.endsWith(`.${extension}`),
    ),
  );
  if (compoundFormat) return compoundFormat.id;
  const extension = lowerName.split(".").pop() ?? "";
  return (
    formats.find((format) => format.extensions.includes(extension as never))
      ?.id ??
    formats.find((format) => format.mimeTypes.includes(file.type as never))
      ?.id ??
    "binary"
  );
}

// Same registry authority, separate unpublished asset/qualification lifecycle.
// Never add these profiles to published-engine manifests or automatic fallback
// selection until their full promotion gates have actually passed.
export const privateQualificationProfiles: readonly ConversionProfile[] = [{
  id: "mkv-to-mp4-mpeg2",
  input: "mkv",
  output: "mp4-mpeg2",
  engine: "ffmpeg-video",
  route: "re-encode",
  browserRequirements: ["WebAssembly", "WebAssembly JSPI", "Web Workers", "SharedArrayBuffer", "cross-origin isolation", "Origin Private File System", "File System Access"],
  cpuClass: "high",
  memoryClass: "bounded-medium",
  metadataLimitations: [
    "Private qualification only: original-source, large-file, broader preservation and browser gates remain open; this is not public support.",
    "The first video stream is re-encoded. Compatible companion streams may be copied; native MP4 checks explicitly warn about nonrepresentable streams. Bounded inspection is not a complete metadata inventory.",
    "Source-compatible tags, language, chapters and side data are handled by the native muxer, but destination-specific preservation still requires independent qualification.",
    "Conversion uses quota-preflighted browser-private staging. The codec worker retires before one backpressured 512 KiB buffer copies the stage to the selected destination; temporary data is deleted on terminal paths.",
  ],
  fidelityLimitations: [
    "Private qualification controls expose bounded width, bitrate, frame-rate caps and quantizer policies. Automatic retains MPEG-2 at 4 Mbps, source dimensions and constant source timing. Broader memory, fidelity and browser qualification remains open; compatible audio is copied, not re-encoded.",
    "Full-range input, changing dimensions and variable frame timing are refused; conversion to the encoder's 8-bit pixel format can be lossy.",
  ],
  maxTestedBytes: null,
  automatedTestStatus: "pending",
  public: false,
}, {
  id: "docx-to-html", input: "docx", output: "html", engine: "document-stream", route: "stream",
  browserRequirements: ["Web Workers", "DecompressionStream with raw DEFLATE", "File System Access"],
  cpuClass: "low", memoryClass: "bounded-low",
  metadataLimitations: [
    "Private qualification only: not publicly supported until correctness, full-process memory, repeats, adverse-path recovery and browser qualification pass.",
    "Main Word document only. Package properties, headers, footers, notes, comments, images and drawings are not exported. Unsafe or macro-enabled ZIP packages, DTDs and external entities are rejected.",
  ],
  fidelityLimitations: [
    "Preserves main-document paragraphs, direct/inherited paragraph outline hierarchy as semantic headings, table rows/cells with horizontal grid spans and standard vertical merges, direct and referenced paragraph/character style bold/italic/underline/strike emphasis, Unicode, tabs and line breaks. Supported style toggles and direct overrides are resolved. Accepted insertions are included; tracked deletions and moved-from text are excluded.",
    "Omitted edge grid positions use empty cells; vertical continuations must have matching columns and no visible content. Legacy horizontal merges, cell sizing and exact Word table layout are not reproduced.",
    "Supported outline/emphasis and paragraph list references inherit from document defaults and paragraph/character styles as applicable. Decimal, repeated-letter, Roman and Unicode-bullet list labels preserve instance continuation, level restarts and start overrides. Marker fonts, tab stops and indent geometry normalize; picture/legacy markers, linked numbering styles and other numbering systems are rejected when referenced. Optional numbering has a1MiB part limit,1024definitions/instances and9levels, independent of document size.",
    "Preserves direct and inherited run text colors, including RGB, package theme palette/mapping and supported Word tint/shade. Unresolved theme colors use saved RGB when available; automatic color uses the browser text color. Optional theme/settings parts each cap at 1 MiB. No external theme resources are loaded.",
    "Preserves direct and inherited superscript and subscript as semantic HTML, including explicit baseline resets. Exact Word sizing and custom raised/lowered text positions are not reproduced.",
    "Preserves direct and inherited run highlighting and solid run and paragraph shading with explicit clears. Highlighting overrides run shading. Solid table-style and direct table, row-exception and cell shading apply to HTML cells; vertical merges keep the first cell's fill. Supported row/cell masks apply to solid fills, and inferred last-column effects require a declared grid. Exact Word extents, patterned/automatic shading, and list-marker backgrounds are not reproduced.",
    "Table-style effects other than supported solid shading, complex-script properties, underline patterns/colors, fonts, borders, page layout and field instructions are not reproduced. Underlines normalize to single; headings reflow in HTML rather than preserving exact Word appearance; field display text remains. Optional styles/relationships are bounded to1MiB each,1024definitions and64inheritance levels. Foreign-namespace content is omitted with a warning.",
    "Explicit HTTP/HTTPS/mailto hyperlinks, tooltips and bookmark positions are preserved without fetching targets; relationship targets supersede local anchors. Unsafe, relative and package links retain inactive display text. Nested links are rejected; frame/history/document-location hints and field-code links are not reproduced. Missing bookmark fragments remain unresolved, not Word's fallback-to-start behavior. Relationships cap1MiB/4096entries/1024links and bookmark names/references each cap4096.",
    "Output is static HTML with escaped document text/validated link attributes and restrictive CSP; no source scripts, CSS or automatically loaded external resources are emitted. Navigation links have no-referrer/noopener protections; following an external link is a separate user action.",
  ],
  maxTestedBytes: null, automatedTestStatus: "pending", public: false,
}, ...VIDEO_FLAC_INPUTS.map((input): ConversionProfile => ({
  id: input + "-to-mkv-flac", input, output: "mkv", engine: "ffmpeg-remux", route: "re-encode",
  browserRequirements: ["WebAssembly", "WebAssembly JSPI", "Web Workers", "File System Access", "BYOB byte streams"],
  cpuClass: "medium", memoryClass: "bounded-low",
  metadataLimitations: [
    "Private qualification: streaming Matroska without a seek index or container duration. Players may limit seeking.",
    "Copies compatible tags, chapters, SubRip tracks and bounded JPEG or PNG covers where supported. Artwork names normalize. Unsupported tracks stop conversion.",
  ],
  fidelityLimitations: [
    "Keep one H.264 or HEVC video track. Convert one AAC track to 16-bit FLAC at its decoded rate and layout. This can increase size and cannot recover prior AAC losses.",
  ],
  maxTestedBytes: null, automatedTestStatus: "pending", public: false,
})), ...TIMED_TEXT_QUALIFICATION_INPUTS.map((input): ConversionProfile => ({
  id: `${input}-to-vtt`, input, output: "vtt", engine: "subtitle-stream", route: "stream",
  browserRequirements: ["Web Workers", "File System Access"],
  cpuClass: "low", memoryClass: "bounded-low",
  metadataLimitations: [
    "Local qualification only. Choose one timed-text track per file; video, audio, other subtitle tracks, language tags and default/forced dispositions are not written to the WebVTT sidecar.",
  ],
  fidelityLimitations: [
    "Preserves cue text and timestamps rounded to WebVTT milliseconds from a non-fragmented tx3g track. Styles, fonts, positioning and modifiers are omitted. Unsupported edit lists, external/encrypted references and fragmented input are rejected.",
  ],
  maxTestedBytes: null, automatedTestStatus: "pending", public: false,
}))];

export function isPublishedProfile(profile: ConversionProfile): boolean {
  return profile.public && profile.automatedTestStatus === "passed" && !profile.publicationHold;
}

export function temporarilyWithheldProfilesFor(input: string): readonly ConversionProfile[] {
  return conversionProfiles.filter(profile => profile.input === input && Boolean(profile.publicationHold));
}

export function publicProfilesFor(
  input: string,
  includePending = false,
): readonly ConversionProfile[] {
  return (includePending ? [...conversionProfiles, ...privateQualificationProfiles] : conversionProfiles).filter(
    (profile) =>
      (profile.input === input ||
        (profile.id === "gzip-compress" && input !== "gzip") ||
        (profile.id === "bzip2-compress" && input !== "bzip2") ||
        (profile.id === "xz-compress" && input !== "xz")) &&
      (includePending || isPublishedProfile(profile)),
  );
}

/** Caller must opt in on loopback. Never used by the public support catalogue. */
export function timedTextPickerProfilesFor(input: string): readonly ConversionProfile[] {
  return [
    ...publicProfilesFor(input),
    ...privateQualificationProfiles.filter(profile =>
      profile.input === input && isTimedTextQualification(profile.id)),
  ];
}

export function preferredProfileFor(
  input: string,
  candidates: readonly ConversionProfile[],
): ConversionProfile | null {
  const videoElementaryOutputs = new Set(["h264", "hevc", "m2v", "m4v"]);
  const exact = candidates.filter((profile) => profile.input === input);
  const inputCategory = formatById(input)?.category;
  const sameCategory = inputCategory
    ? exact.filter(
        (profile) => formatById(profile.output)?.category === inputCategory,
      )
    : [];
  const preferredSameCategory =
    inputCategory === "video"
      ? sameCategory.filter(
          (profile) => !videoElementaryOutputs.has(profile.output),
        )
      : sameCategory;
  const preferredMatroskaCopy =
    inputCategory === "video"
      ? preferredSameCategory.find(
          (profile) =>
            profile.output === "mkv" && profile.route === "stream-copy",
        )
      : undefined;
  return (
    preferredMatroskaCopy ??
    preferredSameCategory.find((profile) => profile.route === "stream-copy") ??
    preferredSameCategory[0] ??
    sameCategory.find((profile) => profile.route === "stream-copy") ??
    sameCategory[0] ??
    exact.find((profile) => profile.route === "stream-copy") ??
    exact[0] ??
    candidates[0] ??
    null
  );
}
