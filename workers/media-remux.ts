import { AVC_WEBM_BASE, isAvcWebm } from "../lib/avc-webm";
import type { ConversionMetrics, WorkerResponse } from "../lib/conversion-protocol";
import {
  audioCodecCode,
  audioCompressionCode,
  resolveAudioQualityArgument,
  videoCodecCode,
  videoQualityCode,
  type AudioConversionOptions,
  type VideoConversionOptions,
} from "../lib/media-conversion-options";
import type { RandomAccessDestination } from "./random-access-destination";
import type { Mpeg2SplitCore } from "./mpeg2-split-runtime";
import type { VpxDecoderCore } from "./vpx-core-loader";
import { vpxCodecForProfile } from "../lib/vpx-decoder-policy";
import { mediaNativeArguments } from "../lib/media-native-arguments";
import { observeNativeInputMemory } from "../lib/native-input-memory-observation";
import { explainAudioMetadataBudgetError } from "../lib/audio-metadata-budget-error";
import { requiresPersistentVorbisInput } from "../lib/audio-input-policy";
import { createMediaTimelineObserver } from "../lib/media-progress";
import { CORRECTED_DIRECT_MKV_CORE, CORRECTED_DIRECT_MKV_PROFILE, CORRECTED_DIRECT_MKV_WRITE_BYTES } from "../lib/mkv-corrected-direct-qualification";
import { VIDEO_FLAC_BASE, isVideoFlac } from "../lib/video-flac-qualification";
import { VP9_MP4_BASE, VP9_MP4_ID } from "../lib/webm-vp9-mp4";
import { AVC_MP4_BASE, AVC_MP4_ID, AVC_WIDE_BASE, HEVC_MP4_BASE, HEVC_MP4_ID, HEVC_MOV_BASE, ISO_CLOCK_BASE, isMkvIsoCopy, type PrivateIsoClock } from "../lib/mkv-iso-clock-qualification";
import { MKV_MPEG4_AAC_BASE, MKV_MPEG4_AAC_PROFILE } from "../lib/mkv-mpeg4-aac-qualification";
import { releaseMkvInputReader } from "./mkv-input-reader-lifecycle";
import { isMkvAacCopy, MKV_AAC_BASE, needsMkvAacSpecialist } from "../lib/mkv-aac-timing";
import { createMkvWindowedInput } from "./mkv-windowed-input";
import { readMkvMinimum } from "./mkv-minimum-read";
import { createMkvOutputPipeline } from "./mkv-output-pipeline";
import type { WebCodecsVp9Core } from "./webcodecs-vp9-core";

const REMUX_MODULE_URL = "/engines/remux/within-remux.mjs";
const REMUX_WASM_URL = "/engines/remux/within-remux.wasm";
const AIFF_MODULE_URL = "/engines/remux/within-aiff.mjs";
const AIFF_WASM_URL = "/engines/remux/within-aiff.wasm";
const MPEG4_MODULE_URL = "/engines/remux/within-mpeg4.mjs";
const MPEG4_WASM_URL = "/engines/remux/within-mpeg4.wasm";
const THREADED_VIDEO_MODULE_URL = "/engines/remux/within-webm.mjs";
const THREADED_VIDEO_WASM_URL = "/engines/remux/within-webm.wasm";
const VP9_MODULE_URL = "/engines/remux/within-vp9.mjs";
const VP9_WASM_URL = "/engines/remux/within-vp9.wasm";
const WEBM_QUALITY_MODULE_URL = "/engines/remux/within-webm-quality.mjs";
const WEBM_QUALITY_WASM_URL = "/engines/remux/within-webm-quality.wasm";
const DIRECT_REMUX_MODULE_URL = "/engines/remux/within-direct.mjs";
const DIRECT_REMUX_WASM_URL = "/engines/remux/within-direct.wasm";
const THEORA_MODULE_URL = "/engines/remux/within-theora.mjs";
const THEORA_WASM_URL = "/engines/remux/within-theora.wasm";
const MAX_AVIO_CHUNK = 256 * 1024;
const DIRECT_CANCELLATION_YIELD_BYTES = 8 * 1024 * 1024;
const MPEG4_WORKER_POOL_SIZE = 4;
const WEBM_WORKER_POOL_SIZE = 8;
const VP9_WORKER_POOL_SIZE = 8;
const WEBM_QUALITY_WORKER_POOL_SIZE = 4;
const MAX_ENGINE_ERRORS = 32;
const MAX_ENGINE_ERROR_CHARS = 512;
const ROTATE_REQUIRED = -4096;

export interface RemuxProgress {
  inputPosition: number;
  outputSize: number;
  mediaTimeUs: number;
  durationUs: number;
  wasmMemoryBytes: number;
  mpeg2EncoderSettings?: ConversionMetrics["mpeg2EncoderSettings"];
}

export interface RemuxBridge {
  inputSize: number;
  copyOutput: boolean;
  readSync?: (offset: number, destination: Uint8Array) => number;
  read: (offset: number, destination: Uint8Array) => Promise<number>;
  writeSync?: (offset: number, source: Uint8Array<ArrayBuffer>) => number;
  write: (offset: number, source: Uint8Array<ArrayBuffer>) => Promise<number>;
  rotate?: () => Promise<void>;
  truncateSync?: (size: number) => void;
  truncate: (size: number) => Promise<void>;
  flushSync?: () => void;
  flush: () => Promise<void>;
  cancelled: () => boolean;
  message: (level: number, text: string) => void;
  progress: (progress: RemuxProgress) => void;
}

export interface RemuxModule {
  ccall: (
    name: string,
    returnType: "number",
    argumentTypes: readonly "number"[],
    arguments_: readonly number[],
    options: { async: true },
  ) => Promise<number>;
  dispose?: () => void;
}

export interface RemuxFactoryOptions {
  withinBridge: RemuxBridge;
  locateFile: (path: string) => string;
  print: (text: string) => void;
  printErr: (text: string) => void;
  instantiateWasm?: (imports: WebAssembly.Imports, receive: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void) => WebAssembly.Exports;
}

type RemuxModuleFactory = (options: RemuxFactoryOptions) => Promise<RemuxModule>;

export interface MediaRemuxOptions {
  file: File;
  profileId: string;
  writable: RandomAccessDestination;
  remuxProfile: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25 | 26 | 27 | 28 | 29 | 30 | 31 | 32 | 33 | 34 | 35 | 36 | 37 | 38 | 39 | 40 | 41;
  /** Unpublished MPEG-2 integration. Never substitutes for a remux/audio core. */
  mpeg2SplitCore?: Mpeg2SplitCore;
  vpxDecoderCore?: VpxDecoderCore;
  /** Explicit unpublished encoder injection. Never selected for public jobs. */
  webCodecsVp9Core?: WebCodecsVp9Core;
  /** Private qualification checkpoint; normal jobs never wait here. No instance or file is exposed. */
  onNativeInitialized?: (observation: { engine: "webcodecs-vp9" | "wasm"; helperWorkers: number }) => Promise<void>;
  audioOptions?: AudioConversionOptions;
  videoOptions?: VideoConversionOptions;
  lowMemoryVideoCore?: boolean;
  singleThreadVideoCore?: boolean;
  forceAsynchronousInput?: boolean;
  aiffSpecialistCore?: boolean;
  correctedDirectMkv?: boolean;
  correctedDirectMkvInputWindow?: boolean;
  privateMkvMpeg4Aac?: boolean;
  privateIsoClock?: PrivateIsoClock | false;
  wideAvc?: boolean;
  jobId: string;
  metrics: ConversionMetrics;
  startedAt: number;
  isCancelled: () => boolean;
  emitProgress: (
    jobId: string,
    phase: string,
    metrics: ConversionMetrics,
    startedAt: number,
    force?: boolean,
  ) => void;
  post: (message: WorkerResponse) => void;
}

function assertBoundedChunk(
  length: number,
  operation: string,
  maximum = MAX_AVIO_CHUNK,
): void {
  if (length < 0 || length > maximum) {
    throw new Error(
      `${operation} requested ${length} bytes; the AVIO safety limit is ${maximum} bytes.`,
    );
  }
}

export async function runMediaRemux({
  file,
  profileId,
  writable,
  remuxProfile,
  mpeg2SplitCore,
  vpxDecoderCore,
  webCodecsVp9Core,
  onNativeInitialized,
  audioOptions,
  videoOptions,
  lowMemoryVideoCore = false,
  singleThreadVideoCore = false,
  forceAsynchronousInput = false,
  aiffSpecialistCore = false,
  correctedDirectMkv = false,
  correctedDirectMkvInputWindow = false,
  privateMkvMpeg4Aac = false,
  privateIsoClock = false,
  wideAvc = false,
  jobId,
  metrics,
  startedAt,
  isCancelled,
  emitProgress,
  post,
}: MediaRemuxOptions): Promise<void> {
  if (webCodecsVp9Core) {
    const { assertWebCodecsVp9Options } = await import("./webcodecs-vp9-core");
    if (webCodecsVp9Core.abi !== "general-12" || vpxDecoderCore || mpeg2SplitCore || aiffSpecialistCore || lowMemoryVideoCore || singleThreadVideoCore)
      throw new Error("Private VP9 cannot be combined with another specialist core.");
    assertWebCodecsVp9Options(remuxProfile, audioOptions, videoOptions);
  }
  if (vpxDecoderCore && (remuxProfile !== 4 || vpxDecoderCore.abi !== "general-12" ||
      vpxCodecForProfile(profileId) !== vpxDecoderCore.sourceCodec || mpeg2SplitCore || aiffSpecialistCore || lowMemoryVideoCore || singleThreadVideoCore)) {
    throw new Error("VPX requires its explicit private video profile and general12-argument core.");
  }
  const videoFlac = isVideoFlac(profileId);
  const hevcMov = privateIsoClock === "hevc-mov";
  const avcSlot = profileId === AVC_MP4_ID && privateIsoClock !== "avc-baseline";
  if (wideAvc && !avcSlot) throw new Error("Invalid H.264 probe route.");
  const packedHevc = privateIsoClock === "hevc-mp4-packed";
  const hevcMp4 = privateIsoClock === "hevc-mp4" || packedHevc;
  if ((profileId === HEVC_MP4_ID) !== hevcMp4)
    throw new Error("Private HEVC MP4 cannot substitute for any other writer.");
  const mp4Slot = avcSlot || hevcMp4;
  if (packedHevc && (!metrics.mkvOutputTransfer?.pipeline ||
      metrics.mkvOutputTransfer.localPackedSlot?.capacityBytes !== CORRECTED_DIRECT_MKV_WRITE_BYTES ||
      writable.maximumWriteBytes !== CORRECTED_DIRECT_MKV_WRITE_BYTES || !writable.mkvSlot ||
      writable.requiresOwnedWriteBuffer || writable.additionalWorkerCount))
    throw new Error("Packed HEVC MP4 requires a local 1 MiB write slot.");
  if (mp4Slot && !packedHevc && (!metrics.mkvOutputTransfer?.pipeline ||
      metrics.mkvOutputTransfer.avcSlot?.capacityBytes !== MAX_AVIO_CHUNK ||
      writable.maximumWriteBytes !== MAX_AVIO_CHUNK || writable.requiresOwnedWriteBuffer || writable.additionalWorkerCount))
    throw new Error("MP4 stream copy requires its own 256 KiB output slot.");
  const vp9Mp4 = profileId === VP9_MP4_ID;
  const isoClock = isMkvIsoCopy(profileId) || vp9Mp4;
  if (vp9Mp4 && (privateIsoClock || writable.maximumWriteBytes !== MAX_AVIO_CHUNK || writable.additionalWorkerCount))
    throw new Error("WebM MP4 requires the bounded asynchronous writer.");
  const avcWebmInput = isAvcWebm(profileId);
  if (hevcMov && (profileId !== "mkv-to-mov" || !metrics.mkvOutputTransfer?.pipeline ||
      writable.maximumWriteBytes !== CORRECTED_DIRECT_MKV_WRITE_BYTES || writable.requiresOwnedWriteBuffer))
    throw new Error("HEVC MOV requires the direct single-slot writer.");
  if (isoClock && (remuxProfile !== (profileId === AVC_MP4_ID || hevcMp4 || vp9Mp4 ? 1 : profileId === "mkv-to-mov" ? 26 : 25) ||
      writable.writeSync || correctedDirectMkv || correctedDirectMkvInputWindow || privateMkvMpeg4Aac ||
      webCodecsVp9Core || vpxDecoderCore || mpeg2SplitCore || aiffSpecialistCore || singleThreadVideoCore || lowMemoryVideoCore))
    throw new Error("The ISO timing engine requires a matching asynchronous MKV job.");
  if (videoFlac !== (remuxProfile === 41) || (videoFlac && (!forceAsynchronousInput || writable.writeSync ||
      privateMkvMpeg4Aac || vpxDecoderCore || webCodecsVp9Core || mpeg2SplitCore || aiffSpecialistCore ||
      correctedDirectMkv || correctedDirectMkvInputWindow || singleThreadVideoCore || lowMemoryVideoCore)))
    throw new Error("Video with FLAC requires its own asynchronous core and destination.");
  if ((remuxProfile === 40) !== Boolean(mpeg2SplitCore)) {
    throw new Error("The MPEG-2 split core requires its explicit native profile 40.");
  }
  const mpeg2Runtime = remuxProfile === 40
    ? await import("./mpeg2-split-runtime")
    : undefined;
  if (mpeg2Runtime) {
    if (aiffSpecialistCore || lowMemoryVideoCore || singleThreadVideoCore) {
      throw new Error("MPEG-2 cannot use another codec's specialist core.");
    }
    mpeg2Runtime.assertMpeg2SplitOptions(audioOptions, videoOptions);
  }
  if (aiffSpecialistCore && remuxProfile !== 28) {
    throw new Error("The AIFF specialist can only run native profile 28.");
  }
  if (videoOptions?.codec === "vp8") {
    if (remuxProfile === 10) remuxProfile = 5;
    if (remuxProfile === 11) remuxProfile = 7;
  } else if (videoOptions?.codec === "vp9") {
    if (remuxProfile === 5) remuxProfile = 10;
    if (remuxProfile === 7) remuxProfile = 11;
  }
  const useWebmQualityCore =
    (videoOptions?.quality === "higher" || lowMemoryVideoCore) &&
    (remuxProfile === 5 ||
      remuxProfile === 7 ||
      remuxProfile === 10 ||
      remuxProfile === 11);
  const useSingleThreadVideoCore =
    singleThreadVideoCore &&
    (remuxProfile === 5 ||
      remuxProfile === 7 ||
      remuxProfile === 10 ||
      remuxProfile === 11);
  if (avcWebmInput && ((remuxProfile !== 5 && remuxProfile !== 10) || singleThreadVideoCore || lowMemoryVideoCore ||
      webCodecsVp9Core || vpxDecoderCore || mpeg2SplitCore || aiffSpecialistCore))
    throw new Error("Incompatible AVC clock engine selection.");
  const avcWebm = avcWebmInput ? AVC_WEBM_BASE : null;
  const phase = videoFlac ? "Copying video and encoding FLAC audio" :
    webCodecsVp9Core
      ? "Encoding VP9 WebM (private WebCodecs encoder)"
    : vpxDecoderCore
      ? `Decoding ${vpxDecoderCore.sourceCodec} (CPU) / encoding MPEG-4 MP4`
    : remuxProfile === 40
      ? "Encoding MPEG-2 MP4"
    : remuxProfile === 1
      ? "Lossless remux"
      : remuxProfile === 12
        ? "Extracting H.264 video"
      : remuxProfile === 13
        ? "Extracting MPEG-2 video"
      : remuxProfile === 14
        ? "Wrapping MPEG-2 video"
      : remuxProfile === 15
        ? "Extracting MPEG-4 video"
      : remuxProfile === 16
        ? "Wrapping MPEG-4 video"
      : remuxProfile === 17
        ? "Copying AV1 WebM"
      : remuxProfile === 18
        ? "Extracting MP3 audio"
      : remuxProfile === 19
        ? "Extracting AAC audio"
      : remuxProfile === 20
        ? "Extracting Ogg Vorbis audio"
      : remuxProfile === 21
        ? "Extracting Ogg Opus audio"
      : remuxProfile === 22
        ? "Extracting HEVC video"
      : remuxProfile === 23
        ? "Remuxing to Matroska"
      : remuxProfile === 24
        ? "Remuxing to MPEG-TS"
      : remuxProfile === 25
        ? "Remuxing to 3GP"
      : remuxProfile === 26
        ? "Remuxing to MOV"
      : remuxProfile === 27
        ? "Remuxing to FLV"
      : remuxProfile === 28
        ? "Writing AIFF PCM audio"
      : remuxProfile === 29
        ? "Encoding AMR-NB voice audio"
      : remuxProfile === 30
        ? "Encoding MP3 audio"
      : remuxProfile === 31
        ? "Encoding AAC audio"
      : remuxProfile === 32
        ? "Encoding Opus audio"
      : remuxProfile === 33
        ? "Encoding Ogg Vorbis audio"
      : remuxProfile === 36
        ? "Remuxing to OGV"
      : remuxProfile === 37
        ? "Remuxing to AVI"
      : remuxProfile === 38
        ? "Extracting AV1/VP8/VP9 video to IVF"
      : remuxProfile === 39
        ? "Encoding Theora OGV"
      : remuxProfile === 2
        ? "Extracting audio"
        : remuxProfile === 3
          ? "Converting audio"
          : remuxProfile === 6
            ? "Encoding FLAC audio"
          : remuxProfile === 8
            ? "Encoding Apple Lossless audio"
          : remuxProfile === 9
            ? "Encoding Windows Media Audio"
          : remuxProfile === 10 || remuxProfile === 11
            ? "Encoding VP9 WebM"
          : remuxProfile === 5 || remuxProfile === 7
            ? "Encoding VP8 WebM"
            : "Encoding MPEG-4 video";
  const engineErrors: string[] = [];
  const recordEngineError = (text: string): void => {
    const bounded = text.trim().slice(0, MAX_ENGINE_ERROR_CHARS);
    if (!bounded) return;
    if (engineErrors.length === MAX_ENGINE_ERRORS) engineErrors.shift();
    engineErrors.push(bounded);
  };
  let totalReadBytes = 0;
  let nativeInputBackingIsShared: boolean | undefined;
  metrics.mediaReadBytes = 0;
  const observeTimeline = createMediaTimelineObserver(metrics);
  let lastDirectCancellationYieldBytes = 0;
  let inputReader: ReadableStreamBYOBReader | null = null;
  const closeMpeg2InputReader = async (): Promise<void> => {
    try { await inputReader?.cancel("Media conversion finished"); }
    finally { inputReader = null; }
  };
  let inputReaderPosition = -1;
  // MKV extraction reads the whole source even though it only writes audio.
  // Retire each seekable BYOB reader explicitly, including on failed saves.
  const m4aExtraction = profileId === "mkv-to-m4a" && remuxProfile === 2;
  const mkvAac = isMkvAacCopy(profileId);
  const smallCore = needsMkvAacSpecialist(profileId, file.size);
  if (mkvAac && !m4aExtraction && !(profileId === "mkv-to-aac" && remuxProfile === 19))
    throw new Error("MKV audio copy needs raw AAC or M4A packet copy.");
  const mkvTransport = profileId === "mkv-to-mpeg-ts" && remuxProfile === 24;
  // With an unshared JSPI heap, the synchronous adapter still allocates a
  // FileReaderSync ArrayBuffer for every AVIO slice. Reuse a single BYOB
  // allocation and explicitly release each reader at seek or terminal exit.
  const avcByob = avcWebmInput && remuxProfile === 5;
  const isoM4v = remuxProfile === 15 && (profileId === "3gp-to-m4v" ||
    profileId === "mp4-to-m4v" || profileId === "mov-to-m4v");
  const isoIvf = remuxProfile === 38 && profileId === "mp4-to-ivf";
  if (privateMkvMpeg4Aac && (profileId !== MKV_MPEG4_AAC_PROFILE || remuxProfile !== 4 || correctedDirectMkv ||
      vpxDecoderCore || webCodecsVp9Core || aiffSpecialistCore || mpeg2SplitCore || singleThreadVideoCore || lowMemoryVideoCore))
    throw new Error("The private MKV MPEG-4 + AAC core cannot substitute for another profile.");
  const mkvInputLifecycle: ConversionMetrics["mkvInputLifecycle"] = isoM4v || avcByob || isoIvf || isoClock || videoFlac || privateMkvMpeg4Aac || correctedDirectMkv || mkvAac || mkvTransport ? {
    opened: 0, released: 0, releaseFailures: 0, nativeReadyAt: null, nativeSettledAt: null, inputFinalizedAt: null,
  } : undefined;
  if (mkvInputLifecycle) metrics.mkvInputLifecycle = mkvInputLifecycle;
  if (correctedDirectMkvInputWindow && !mkvInputLifecycle)
    throw new Error("Windowed MKV source requires corrected direct qualification.");
  const windowedInput = correctedDirectMkvInputWindow && mkvInputLifecycle
    ? createMkvWindowedInput(file, () => assertActive(), mkvInputLifecycle) : undefined;
  if (windowedInput) metrics.mkvInputWindow = windowedInput.stats;
  const finishMkvInputReader = async (reason: string | null): Promise<void> => {
    const reader = inputReader;
    inputReader = null;
    inputReaderPosition = -1;
    if (!reader || !mkvInputLifecycle) return;
    try { await releaseMkvInputReader(reader, reason); mkvInputLifecycle.released++; }
    catch (error) { mkvInputLifecycle.releaseFailures++; throw error; }
  };
  const persistentAudioInput = isoM4v || avcByob || mkvAac || mkvTransport || requiresPersistentVorbisInput(profileId, remuxProfile, file.size) || privateMkvMpeg4Aac || videoFlac || isoClock || isoIvf;
  const audioInputTransport = persistentAudioInput ? {
    strategy: "persistent-byob" as const, maximumBufferBytes: MAX_AVIO_CHUNK, readCalls: 0, streamOpens: 0, seekReopens: 0,
    explicitBufferAllocations: 0, explicitAllocatedBufferBytes: 0, maximumReadBytes: 0, inFlight: 0, peakInFlight: 0,
  } : undefined;
  if (audioInputTransport) metrics.audioInputTransport = audioInputTransport;
  const minimumReads = metrics.mkvOutputTransfer && (hevcMp4 || (correctedDirectMkv && writable.mkvSlot && metrics.mkvOutputTransfer.slotWorker))
    ? metrics.mkvOutputTransfer.minimumReads = { calls: 0, bytes: 0, maxBytes: 0, short: 0, allocations: 0, waitMs: 0 }
    : undefined;
  const allocateInputBuffer = (): Uint8Array<ArrayBuffer> => {
    if (minimumReads) minimumReads.allocations++;
    if (audioInputTransport) { audioInputTransport.explicitBufferAllocations++; audioInputTransport.explicitAllocatedBufferBytes += MAX_AVIO_CHUNK; }
    return new Uint8Array(MAX_AVIO_CHUNK);
  };
  let inputBuffer = windowedInput ? undefined : allocateInputBuffer();
  const synchronousFileReader =
    typeof FileReaderSync === "function" ? new FileReaderSync() : null;
  // Large MKV remuxes use one persistent BYOB stream. Repeated synchronous
  // Blob slices make Chromium retain transient renderer buffers at scale.
  const synchronousInputReader =
    webCodecsVp9Core || forceAsynchronousInput || persistentAudioInput ||
    remuxProfile === 1 ||
    (remuxProfile >= 19 && remuxProfile <= 21) ||
    remuxProfile === 23 ||
    remuxProfile === 24 ||
    remuxProfile === 25 ||
    remuxProfile === 26 ||
    remuxProfile === 27 ||
    remuxProfile === 36 ||
    remuxProfile === 37 ||
    remuxProfile === 38 ||
    remuxProfile === 39 ||
    remuxProfile === 40
      ? null
      : synchronousFileReader;
  const threadedWorkerPoolSize =
    avcWebmInput || isoClock || videoFlac || privateMkvMpeg4Aac || webCodecsVp9Core || vpxDecoderCore || useSingleThreadVideoCore
      ? 0
      : useWebmQualityCore
      ? WEBM_QUALITY_WORKER_POOL_SIZE
      : remuxProfile === 4
      ? MPEG4_WORKER_POOL_SIZE
      : remuxProfile === 5 || remuxProfile === 7
        ? WEBM_WORKER_POOL_SIZE
      : remuxProfile === 10 || remuxProfile === 11
        ? VP9_WORKER_POOL_SIZE
        : 0;
  metrics.activeWorkerCount =
    1 +
    threadedWorkerPoolSize +
    (writable.additionalWorkerCount ?? 0);
  const writerSharedBytes = writable.sharedBufferBytes ?? 0;
  const cancellationSharedBytes = metrics.sharedArrayBufferBytes ?? 0;
  const maximumOutputWriteBytes = writable.maximumWriteBytes ?? MAX_AVIO_CHUNK;
  const useDirectRemuxCore =
    remuxProfile === 1 && !hevcMp4 && maximumOutputWriteBytes > MAX_AVIO_CHUNK;
  if (correctedDirectMkv && (profileId !== CORRECTED_DIRECT_MKV_PROFILE || !useDirectRemuxCore ||
      maximumOutputWriteBytes !== CORRECTED_DIRECT_MKV_WRITE_BYTES || writable.requiresOwnedWriteBuffer || writable.writeSync ||
      mpeg2SplitCore || webCodecsVp9Core || vpxDecoderCore || aiffSpecialistCore || (windowedInput && synchronousInputReader))) {
    throw new Error("Corrected direct MKV cannot fall back to the published muxer or use another destination or codec core.");
  }
  // TS, M4V and raw ADTS muxers emit many short contiguous writes. Keep one direct
  // destination buffer and wait for every flush before accepting more.
  const coalescedOutput =
    (isoM4v || isoIvf || mkvTransport || (mkvAac && remuxProfile === 19) ||
      remuxProfile === 2 ||
      remuxProfile === 3 ||
      remuxProfile === 6 ||
      remuxProfile === 8 ||
      remuxProfile === 9 ||
      remuxProfile === 28 ||
      remuxProfile === 29 ||
      remuxProfile === 30 ||
      remuxProfile === 31 ||
      remuxProfile === 32 ||
      remuxProfile === 33 ||
      remuxProfile === 17 ||
      remuxProfile === 23) &&
    writable.writeSync &&
    writable.additionalWorkerCount === 1
      ? new Uint8Array(maximumOutputWriteBytes)
      : null;
  let coalescedOutputOffset = 0;
  let coalescedOutputLength = 0;
  const transportWrites = (mkvTransport || (mkvAac && remuxProfile === 19)) && coalescedOutput
    ? { capacityBytes: coalescedOutput.byteLength, nativeWrites: 0, destinationWrites: 0, acknowledgedBytes: 0 }
    : undefined;
  if (transportWrites) metrics.transportWrites = transportWrites;
  metrics.sharedArrayBufferBytes = cancellationSharedBytes + writerSharedBytes;

  const assertActive = (): void => {
    if (isCancelled()) {
      throw new DOMException("Conversion cancelled", "AbortError");
    }
  };

  const recordRead = (bytes: number): void => {
    totalReadBytes += bytes;
    metrics.mediaReadBytes = totalReadBytes;
    metrics.inputBytes = Math.min(file.size, totalReadBytes);
    metrics.maxReadChunkBytes = Math.max(metrics.maxReadChunkBytes, bytes);
    emitProgress(jobId, phase, metrics, startedAt);
  };

  const recordWrite = (offset: number, bytes: number): void => {
    metrics.maxWriteChunkBytes = Math.max(metrics.maxWriteChunkBytes, bytes);
    metrics.outputBytes = Math.max(metrics.outputBytes, offset + bytes);
    metrics.queuedBytes = 0;
    metrics.pendingOperations = 0;
    emitProgress(jobId, phase, metrics, startedAt);
  };

  const writeDestinationSync = (
    offset: number,
    source: Uint8Array<ArrayBuffer>,
  ): number => {
    metrics.queuedBytes = source.byteLength;
    metrics.peakQueuedBytes = Math.max(
      metrics.peakQueuedBytes,
      metrics.queuedBytes,
    );
    metrics.pendingOperations = 1;
    metrics.peakPendingOperations = Math.max(
      metrics.peakPendingOperations,
      metrics.pendingOperations,
    );
    // The buffer exists even when the destination rejects this operation.
    // Match the asynchronous adapter's attempt-time maximum, not a false zero.
    metrics.maxWriteChunkBytes = Math.max(metrics.maxWriteChunkBytes, source.byteLength);
    let completed: boolean;
    try {
      completed = writable.writeSync!({
        type: "write",
        position: offset,
        data: source,
      });
    } catch (error) {
      metrics.queuedBytes = 0;
      metrics.pendingOperations = 0;
      throw error;
    }
    if (!completed) {
      metrics.queuedBytes = 0;
      metrics.pendingOperations = 0;
      return ROTATE_REQUIRED;
    }
    if (transportWrites) {
      transportWrites.destinationWrites++;
      transportWrites.acknowledgedBytes += source.byteLength;
    }
    recordWrite(offset, source.byteLength);
    return source.byteLength;
  };

  const flushCoalescedOutputSync = (): void => {
    if (!coalescedOutput || coalescedOutputLength === 0) return;
    const result = writeDestinationSync(
      coalescedOutputOffset,
      coalescedOutput.subarray(0, coalescedOutputLength),
    );
    if (result === ROTATE_REQUIRED) {
      throw new Error(
        "The direct destination unexpectedly requested output rotation.",
      );
    }
    coalescedOutputLength = 0;
  };

  const pipeline = (correctedDirectMkv || hevcMov || mp4Slot) && metrics.mkvOutputTransfer?.pipeline
    ? createMkvOutputPipeline(writable, metrics, assertActive) : undefined;
  const bridge: RemuxBridge = {
    inputSize: file.size,
    copyOutput: writable.requiresOwnedWriteBuffer,
    readSync: synchronousInputReader
      ? (offset, destination) => {
          assertActive();
          nativeInputBackingIsShared = observeNativeInputMemory(metrics, destination, writerSharedBytes + cancellationSharedBytes);
          assertBoundedChunk(destination.byteLength, "Input read");
          if (!Number.isSafeInteger(offset) || offset < 0) {
            throw new Error(`FFmpeg requested an invalid input offset: ${offset}.`);
          }
          const end = Math.min(file.size, offset + destination.byteLength);
          if (end <= offset) return 0;
          const bytes = new Uint8Array(
            synchronousInputReader.readAsArrayBuffer(file.slice(offset, end)),
          );
          destination.set(bytes);
          recordRead(bytes.byteLength);
          return bytes.byteLength;
        }
      : undefined,
    async read(offset, destination) {
      assertActive();
      pipeline?.beforeRead();
      nativeInputBackingIsShared = observeNativeInputMemory(metrics, destination, writerSharedBytes + cancellationSharedBytes);
      assertBoundedChunk(destination.byteLength, "Input read");
      if (!Number.isSafeInteger(offset) || offset < 0) {
        throw new Error(`FFmpeg requested an invalid input offset: ${offset}.`);
      }
      const end = Math.min(file.size, offset + destination.byteLength);
      if (end <= offset) return 0;
      if (windowedInput) {
        const bytes = await windowedInput.read(offset, destination);
        recordRead(bytes);
        return bytes;
      }
      if (audioInputTransport) {
        if (audioInputTransport.inFlight !== 0) throw new Error("Bounded audio input cannot have overlapping reads.");
        audioInputTransport.inFlight = 1; audioInputTransport.peakInFlight = 1; audioInputTransport.readCalls++;
      }
      try {
      if (!inputReader || inputReaderPosition !== offset) {
        if (audioInputTransport) { audioInputTransport.streamOpens++; if (inputReader) audioInputTransport.seekReopens++; }
        if (mkvInputLifecycle && inputReader) await finishMkvInputReader("FFmpeg input seek");
        else await inputReader?.cancel("FFmpeg input seek");
        inputReader = file
          .slice(offset)
          .stream()
          .getReader({ mode: "byob" });
        if (mkvInputLifecycle) mkvInputLifecycle.opened++;
        inputReaderPosition = offset;
      }
      if (!inputBuffer || inputBuffer.byteLength < destination.byteLength) {
        inputBuffer = allocateInputBuffer();
      }
      const request = end - offset;
      const view = inputBuffer.subarray(0, request);
      const start = minimumReads ? performance.now() : 0;
      const { done, value } = await (minimumReads ? readMkvMinimum(inputReader, view) : inputReader.read(view));
      assertActive();
      if (minimumReads) {
        minimumReads.waitMs += performance.now() - start;
        minimumReads.calls++;
        if (!value?.byteLength || value.byteLength > request || (done && value.byteLength < request) ||
            value.buffer.byteLength !== MAX_AVIO_CHUNK)
          throw new Error("MKV source ended before its declared extent or returned an invalid read.");
        if (value.byteLength < request) minimumReads.short++;
        minimumReads.bytes += value.byteLength;
        minimumReads.maxBytes = Math.max(minimumReads.maxBytes, value.byteLength);
      }
      if ((done && !minimumReads) || !value) {
        if (mkvInputLifecycle) await finishMkvInputReader(null);
        else inputReader = null;
        inputReaderPosition = file.size;
        return 0;
      }
      destination.set(value);
      inputReaderPosition += value.byteLength;
      inputBuffer =
        value.buffer.byteLength >= MAX_AVIO_CHUNK
          ? new Uint8Array(value.buffer)
          : allocateInputBuffer();
      if (audioInputTransport) audioInputTransport.maximumReadBytes = Math.max(audioInputTransport.maximumReadBytes, value.byteLength);
      recordRead(value.byteLength);
      if (
        writable.writeSync &&
        totalReadBytes - lastDirectCancellationYieldBytes >=
          DIRECT_CANCELLATION_YIELD_BYTES
      ) {
        lastDirectCancellationYieldBytes = totalReadBytes;
        await new Promise<void>((resolve) => globalThis.setTimeout(resolve, 0));
        assertActive();
      }
      return value.byteLength;
      } finally { if (audioInputTransport) audioInputTransport.inFlight = 0; }
    },
    writeSync: writable.writeSync
      ? (offset, source) => {
          assertActive();
          assertBoundedChunk(
            source.byteLength,
            "Output write",
            maximumOutputWriteBytes,
          );
          if (!Number.isSafeInteger(offset) || offset < 0) {
            throw new Error(
              `FFmpeg requested an invalid output offset: ${offset}.`,
            );
          }

          if (!coalescedOutput) {
            return writeDestinationSync(offset, source);
          }
          if (transportWrites) transportWrites.nativeWrites++;
          const expectedOffset =
            coalescedOutputOffset + coalescedOutputLength;
          if (
            coalescedOutputLength > 0 &&
            (offset !== expectedOffset ||
              source.byteLength >
                coalescedOutput.byteLength - coalescedOutputLength)
          ) {
            flushCoalescedOutputSync();
          }
          if (source.byteLength > coalescedOutput.byteLength) {
            return writeDestinationSync(offset, source);
          }
          if (coalescedOutputLength === 0) {
            coalescedOutputOffset = offset;
          }
          coalescedOutput.set(source, coalescedOutputLength);
          coalescedOutputLength += source.byteLength;
          metrics.outputBytes = Math.max(
            metrics.outputBytes,
            offset + source.byteLength,
          );
          metrics.queuedBytes = coalescedOutputLength;
          metrics.peakQueuedBytes = Math.max(
            metrics.peakQueuedBytes,
            metrics.queuedBytes,
          );
          emitProgress(jobId, phase, metrics, startedAt);
          if (coalescedOutputLength === coalescedOutput.byteLength) {
            flushCoalescedOutputSync();
          }
          return source.byteLength;
        }
      : undefined,
    async write(offset, source) {
      assertActive();
      assertBoundedChunk(
        source.byteLength,
        "Output write",
        packedHevc ? MAX_AVIO_CHUNK : maximumOutputWriteBytes,
      );
      if (!Number.isSafeInteger(offset) || offset < 0) {
        throw new Error(`FFmpeg requested an invalid output offset: ${offset}.`);
      }

      if (pipeline) return pipeline.write(offset, source);
      metrics.queuedBytes = source.byteLength;
      metrics.peakQueuedBytes = Math.max(
        metrics.peakQueuedBytes,
        metrics.queuedBytes,
      );
      metrics.pendingOperations = 1;
      metrics.peakPendingOperations = Math.max(
        metrics.peakPendingOperations,
        metrics.pendingOperations,
      );
      metrics.maxWriteChunkBytes = Math.max(
        metrics.maxWriteChunkBytes,
        source.byteLength,
      );
      try {
        await writable.write({
          type: "write",
          position: offset,
          data: source,
        });
        recordWrite(offset, source.byteLength);
        return source.byteLength;
      } finally {
        metrics.queuedBytes = 0;
        metrics.pendingOperations = 0;
      }
    },
    rotate: writable.rotate
      ? async () => {
          assertActive();
          await writable.rotate!();
        }
      : undefined,
    truncateSync: writable.truncateSync
      ? (size) => {
          assertActive();
          flushCoalescedOutputSync();
          writable.truncateSync!(size);
          metrics.outputBytes = size;
        }
      : undefined,
    async truncate(size) {
      assertActive();
      if (!Number.isSafeInteger(size) || size < 0) {
        throw new Error(`FFmpeg requested an invalid truncate size: ${size}.`);
      }
      flushCoalescedOutputSync();
      if (pipeline) { await pipeline.drain(); assertActive(); }
      await writable.truncate(size);
      metrics.outputBytes = size;
    },
    flushSync: writable.flushSync
      ? () => {
          assertActive();
          flushCoalescedOutputSync();
          writable.flushSync!();
        }
      : undefined,
    async flush() {
      assertActive();
      flushCoalescedOutputSync();
      if (pipeline) { await pipeline.drain(); assertActive(); }
      await writable.flush?.();
    },
    cancelled: isCancelled,
    message(level, text) {
      if (level === 1) {
        const warning = profileId.startsWith("m2v-to-")
          ? text.replace(
              "normalizes variable frame timing to the source average frame rate.",
              "synthesizes timing from the detected encoded MPEG-2 sequence-header frame rate because the raw source has no container timestamps.",
            ).replace(
              "The selected frame-rate cap is at or above the source average, so the source average frame rate is retained without upconversion.",
              "The selected frame-rate cap is at or above the encoded MPEG-2 frame rate, so that frame rate is retained without upconversion.",
            )
          : text;
        post({ type: "warning", jobId, message: warning });
      } else if (level >= 2) {
        recordEngineError(text);
      }
    },
    progress(progress) {
      observeTimeline(progress.mediaTimeUs, progress.durationUs);
      if (!pipeline) metrics.outputBytes = Math.max(metrics.outputBytes, progress.outputSize);
      metrics.wasmMemoryBytes = progress.wasmMemoryBytes;
      if (progress.mpeg2EncoderSettings) metrics.mpeg2EncoderSettings = { ...progress.mpeg2EncoderSettings };
      // Only the AVIO view tells us whether this private Wasm backing is
      // shared. The progress callback supplies a byte count, not its type.
      const sharedHeap = !webCodecsVp9Core && (!(avcWebmInput || isoClock || videoFlac || correctedDirectMkv || privateMkvMpeg4Aac || mkvAac) || nativeInputBackingIsShared === true);
      metrics.sharedArrayBufferBytes =
        (sharedHeap ? progress.wasmMemoryBytes : 0) + writerSharedBytes + cancellationSharedBytes;
      metrics.peakWasmMemoryBytes = Math.max(
        metrics.peakWasmMemoryBytes ?? 0,
        progress.wasmMemoryBytes,
      );
      emitProgress(jobId, phase, metrics, startedAt);
    },
  };

  let outputBridge = bridge;
  if (m4aExtraction) {
    const [{ inspectMediaSource }, { m4aTracks, withM4aEdits }] = await Promise.all([
      import("../lib/media-source-inspection"), import("../lib/m4a-aac-edits"),
    ]);
    const inspected = await inspectMediaSource(file, "mkv");
    assertActive();
    outputBridge = withM4aEdits(bridge, m4aTracks(inspected));
  } else if (isoM4v) {
    const [{ readIsoM4vConfiguration }, { withM4vConfiguration }] = await Promise.all([
      import("../lib/media-source-inspection"), import("../lib/m4v-configuration"),
    ]);
    const config = await readIsoM4vConfiguration(file);
    assertActive();
    outputBridge = withM4vConfiguration(bridge, config);
  } else if (profileId === "h264-to-mp4") {
    const { withAvcFragmentClock } = await import("../lib/avc-fragment-clock");
    assertActive();
    outputBridge = withAvcFragmentClock(bridge);
  }

  const avcClock = avcWebm ? await (await import("../lib/elementary-video-inspection")).avcEncoderClock(file) : null;
  assertActive();
  const chapterBase = privateIsoClock === "avc-chapters" && profileId === AVC_MP4_ID
    ? "/engines/remux-qualification/within-mkv-avc-mp4" : null;
  const moduleUrl =
    chapterBase ? chapterBase + ".mjs" :
    vp9Mp4 ? VP9_MP4_BASE + ".mjs" :
    smallCore ? MKV_AAC_BASE + ".mjs" :
    avcWebm ? avcWebm + ".mjs" :
    hevcMov ? HEVC_MOV_BASE + ".mjs" :
    hevcMp4 ? HEVC_MP4_BASE + ".mjs" :
    profileId === AVC_MP4_ID ? AVC_MP4_BASE + ".mjs" :
    isoClock ? ISO_CLOCK_BASE + ".mjs" :
    videoFlac ? VIDEO_FLAC_BASE + ".mjs" :
    privateMkvMpeg4Aac ? MKV_MPEG4_AAC_BASE + ".mjs" :
    correctedDirectMkv
      ? CORRECTED_DIRECT_MKV_CORE.module
    : aiffSpecialistCore
      ? AIFF_MODULE_URL
    : remuxProfile === 39
      ? THEORA_MODULE_URL
    : useDirectRemuxCore
      ? DIRECT_REMUX_MODULE_URL
      : useSingleThreadVideoCore
        ? REMUX_MODULE_URL
      : useWebmQualityCore
        ? WEBM_QUALITY_MODULE_URL
      : remuxProfile === 4
      ? MPEG4_MODULE_URL
      : remuxProfile === 5 || remuxProfile === 7
        ? THREADED_VIDEO_MODULE_URL
      : remuxProfile === 10 || remuxProfile === 11
        ? VP9_MODULE_URL
        : REMUX_MODULE_URL;
  const wasmUrl =
    chapterBase ? chapterBase + ".wasm" :
    vp9Mp4 ? VP9_MP4_BASE + ".wasm" :
    smallCore ? MKV_AAC_BASE + ".wasm" :
    avcWebm ? avcWebm + ".wasm" :
    hevcMov ? HEVC_MOV_BASE + ".wasm" :
    hevcMp4 ? HEVC_MP4_BASE + ".wasm" :
    profileId === AVC_MP4_ID ? (wideAvc ? AVC_WIDE_BASE : AVC_MP4_BASE) + ".wasm" :
    isoClock ? ISO_CLOCK_BASE + ".wasm" :
    videoFlac ? VIDEO_FLAC_BASE + ".wasm" :
    privateMkvMpeg4Aac ? MKV_MPEG4_AAC_BASE + ".wasm" :
    correctedDirectMkv
      ? CORRECTED_DIRECT_MKV_CORE.wasm
    : webCodecsVp9Core
      ? webCodecsVp9Core.wasmUrl
    : vpxDecoderCore
      ? vpxDecoderCore.wasmUrl
    : aiffSpecialistCore
      ? AIFF_WASM_URL
    : remuxProfile === 39
      ? THEORA_WASM_URL
    : useDirectRemuxCore
      ? DIRECT_REMUX_WASM_URL
      : useSingleThreadVideoCore
        ? REMUX_WASM_URL
      : useWebmQualityCore
        ? WEBM_QUALITY_WASM_URL
      : remuxProfile === 4
      ? MPEG4_WASM_URL
      : remuxProfile === 5 || remuxProfile === 7
        ? THREADED_VIDEO_WASM_URL
      : remuxProfile === 10 || remuxProfile === 11
        ? VP9_WASM_URL
        : REMUX_WASM_URL;
  let engineModule: RemuxModule | undefined;
  let nativeJobPassed = false;
  try {
    const imported = webCodecsVp9Core
      ? { default: webCodecsVp9Core.factory }
      : vpxDecoderCore
      ? { default: vpxDecoderCore.factory }
      : mpeg2Runtime && mpeg2SplitCore
      ? { default: (options: RemuxFactoryOptions) =>
          mpeg2Runtime.createMpeg2SplitRuntime(options, mpeg2SplitCore) }
      : (await import(
      /* @vite-ignore */ moduleUrl
    )) as { default: RemuxModuleFactory };
    engineModule = await imported.default({
      withinBridge: outputBridge,
      locateFile: (path) =>
        path.endsWith(".wasm") ? wasmUrl : `/engines/remux/${path}`,
      print: () => {},
      printErr: (text) => {
        recordEngineError(text);
      },
    });
    assertActive();
    if (onNativeInitialized) {
      await onNativeInitialized({ engine: webCodecsVp9Core ? "webcodecs-vp9" : "wasm", helperWorkers: threadedWorkerPoolSize });
      assertActive();
    }
    // Factory/compilation messages can supersede the phase while initializing.
    // Force the genuine native-work phase even when encoding finishes within
    // the normal progress-throttle interval.
    emitProgress(jobId, phase, metrics, startedAt, true);

    const usesCertifiedSpecialistAbi =
      !videoFlac && !privateMkvMpeg4Aac && !vpxDecoderCore && moduleUrl !== REMUX_MODULE_URL && !webCodecsVp9Core && (
      useDirectRemuxCore ||
      useSingleThreadVideoCore ||
      useWebmQualityCore ||
      remuxProfile === 4 ||
      remuxProfile === 5 ||
      remuxProfile === 7 ||
      remuxProfile === 10 ||
      remuxProfile === 11);
    const videoArguments = [
      videoCodecCode(videoOptions?.codec ?? "automatic"),
      videoOptions?.maxWidth ?? 0,
      videoOptions?.bitRateBps ?? 0,
      videoOptions?.frameRateFps ?? 0,
      videoQualityCode(videoOptions?.quality ?? "automatic"),
    ];
    const qualityArgument = resolveAudioQualityArgument(profileId, remuxProfile, audioOptions?.quality ?? "automatic");
    const arguments_ = mediaNativeArguments(remuxProfile,
      [audioOptions?.bitRateBps ?? 0, audioOptions?.sampleRateHz ?? 0, audioOptions?.channels ?? 0],
      [audioCodecCode(audioOptions?.codec ?? "automatic"), audioCompressionCode(audioOptions?.compression ?? "automatic"), qualityArgument.nativeCode],
      videoArguments, usesCertifiedSpecialistAbi ? "legacy-specialist-9" : "general-12");
    if (avcClock) {
      if (arguments_.length !== 9) throw new Error("Incompatible AVC WebM clock ABI.");
      arguments_.push(...avcClock);
    }
    // Record exactly the argument used by this call, not inferred encoder state.
    if (!usesCertifiedSpecialistAbi) metrics.audioQualityArgument = qualityArgument;
    if (mkvInputLifecycle) mkvInputLifecycle.nativeReadyAt = Date.now();
    let result: number | undefined;
    try {
      result = await engineModule.ccall(
        aiffSpecialistCore ? "within_aiff" : "within_remux",
        "number",
        arguments_.map(() => "number" as const),
        arguments_,
        { async: true },
      );
    } finally {
      if (mkvInputLifecycle) mkvInputLifecycle.nativeSettledAt = Date.now();
      if (pipeline) await pipeline.drain(result === 0 && !isCancelled());
    }
    if (isCancelled()) {
      throw new DOMException("Conversion cancelled", "AbortError");
    }
    if (result === 0) {
      flushCoalescedOutputSync();
    }
    if (result === 0 && metrics.outputBytes === 0) {
      throw new Error(
        engineErrors.join(" | ") ||
          "FFmpeg completed without producing any output bytes.",
      );
    }
    if (result !== 0) {
      throw new Error(
        explainAudioMetadataBudgetError(engineErrors.join(" | ") || `FFmpeg remux failed with code ${result}.`),
      );
    }
    nativeJobPassed = true;
  } finally {
    if (mkvInputLifecycle) {
      // Stop browser-side source work before destination close/abort and
      // worker replacement, even if native exits early or the sink rejects.
      try {
        if (windowedInput) await windowedInput.close();
        else await finishMkvInputReader("MKV conversion finished");
        if (mkvInputLifecycle.releaseFailures !== 0) throw new Error("An earlier MKV source reader did not release");
      }
      catch (error) {
        if (nativeJobPassed) throw new Error("The MKV input stream did not release safely.", { cause: error });
        // Keep the original conversion failure; the local counter records
        // this secondary cleanup failure without copying any source details.
      } finally { mkvInputLifecycle.inputFinalizedAt = Date.now(); }
    } else if (mpeg2Runtime || webCodecsVp9Core) {
      try {
        engineModule?.dispose?.();
      } finally {
        await closeMpeg2InputReader();
      }
    }
  }
}
