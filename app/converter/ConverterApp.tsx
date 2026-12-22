"use client";
import { vp9Mp4Preview, vp9Mp4Problem } from "../../lib/webm-vp9-mp4";
import { privateAvcChapterPreview } from "../../lib/mkv-iso-clock-qualification";

import { PublishedFormatsCatalogue } from "./PublishedFormatsCatalogue";
import { ConversionError } from "./ConversionError";
import { createStagedWorkerCoordinator } from "../../lib/staged-worker-coordinator";
import { createVpxCompiledCoreSlot } from "../../lib/vpx-compiled-core";
import { createMpeg2CompiledCoreSlot } from "../../lib/mpeg2-compiled-core";
import { MPEG2_JOB_PROFILE } from "../../lib/mpeg2-stage-policy";
import { acquireOpfsActivity, batchUsesOpfs, describeOpfsSweep, sweepOpfsTemporaryStorage, usesStagedOutput } from "../../lib/opfs-activity";
import { isTimedTextPickerQualification, isTimedTextQualification, MKV_SUBRIP_ID, MKV_SUBRIP_LIMIT, timedTextTrackChoices, TIMED_TEXT_QUALIFICATION_INPUTS } from "../../lib/timed-text-qualification";
import { CORRECTED_DIRECT_MKV_BORROW_QUERY_VALUE, CORRECTED_DIRECT_MKV_PIPELINE_QUERY_VALUE, CORRECTED_DIRECT_MKV_PROFILE, CORRECTED_DIRECT_MKV_QUERY, CORRECTED_DIRECT_MKV_WINDOW_QUERY_VALUE } from "../../lib/mkv-corrected-direct-qualification";
import { isVideoFlac } from "../../lib/video-flac-qualification";
import { AVC_MP4_ID, AVC_MP4_LARGE_THRESHOLD, HEVC_MP4_ID, isMkvIsoCopy, mkvAvcSizeProblem, privateHevcMovPreview, privateHevcMp4Preview, type PrivateIsoClock } from "../../lib/mkv-iso-clock-qualification";
import { MKV_MPEG4_AAC_PROFILE, privateMkvMpeg4Preview } from "../../lib/mkv-mpeg4-aac-qualification";
import { MKV_HEVC_ID, mkvHevcSizeProblem } from "../../lib/mkv-hevc-limit";
import { MP4_IVF_LABEL, mp4IvfCodec, mp4IvfProblem } from "../../lib/mp4-ivf";
import { addMkvPickerCandidate, localMkvPicker, withHevcPicker } from "../../lib/mkv-picker-qualification";
import { MKV_TRANSPORT_ID, mkvTransportSizeProblem } from "../../lib/mkv-transport-limit";
import { MKV_WEBM_COPY_ID, mkvWebmCopyProblem } from "../../lib/mkv-webm-limit";
import { avcWebmSizeProblem, isAvcWebm } from "../../lib/avc-webm";
import { runMpeg2QualificationJob, validateMpeg2QualificationRequest, type Mpeg2QualificationResult } from "../../lib/mpeg2-qualification-job";
import { isVpxDecoderProfile } from "../../lib/vpx-decoder-policy";
import { runVpxQualificationJob, validateVpxQualificationRequest } from "../../lib/vpx-qualification-job";
import {
  conversionProfiles,
  detectFormat,
  formatById,
  preferredProfileFor,
  publicProfilesFor,
  timedTextPickerProfilesFor,
  temporarilyWithheldProfilesFor,
  type ConversionProfile,
} from "../../lib/capability-registry";
import {
  browserRequirementSatisfied,
  detectBrowserCapabilities,
  type BrowserCapabilities,
} from "../../lib/browser-capabilities";
import type {
  MediaSourceInspection,
  SourceStreamInspection,
} from "../../lib/media-source-inspection";
import { inspectMediaSelectionInWorker, supportsMediaInspection } from "../../lib/media-source-inspection-client";
import { describeJobProgress } from "../../lib/conversion-progress";
import {
  inspectStructuredSource,
  type StructuredSourceInspection,
} from "../../lib/structured-source-inspection";
import {
  inspectImageSource,
  type ImageSourceInspection,
} from "../../lib/image-source-inspection";
import {
  inspectPackageSource,
  type PackageSourceInspection,
} from "../../lib/package-source-inspection";
import {
  planMediaConversion,
  mediaPlanHasAction,
  chapterCopyAlternative,
  m4aCopyAlternative,
  planMediaBatch,
  initialMkvBatchProfile,
  initialMkvCopyProfile,
  hasHevcVideo,
  mkvMovSourceProblem,
  mkvAvcMp4SourceProblem,
  mkvStartupNotice,
  selectAutomaticMediaProfile,
  type MediaPlanAction,
} from "../../lib/media-conversion-plan";
import type {
  ConversionMetrics,
  StartConversionMessage,
  TestFault,
  WorkerRequest,
  WorkerResponse,
} from "../../lib/conversion-protocol";
import {
  DEFAULT_AUDIO_CONVERSION_OPTIONS,
  DEFAULT_VIDEO_CONVERSION_OPTIONS,
  AUDIO_QUALITIES,
  MP3_BIT_RATES_BPS,
  VIDEO_BIT_RATES_BPS,
  VIDEO_FRAME_RATES_FPS,
  VIDEO_MAX_WIDTHS,
  audioCodecForProfile,
  audioCompressionForCodec,
  automaticVorbisQualityNotice,
  normalizeAudioConversionOptionsForCodec,
  audioSampleRatesForCodec,
  supportsAudioEncodingOptions,
  supportsVideoEncodingOptions,
  type AudioConversionOptions,
  type VideoConversionOptions,
} from "../../lib/media-conversion-options";
import {
  MAX_BATCH_FILES,
  MAX_RETAINED_WARNINGS,
  MAX_WORKER_RESPONSE_TEXT_CHARS,
} from "../../lib/resource-limits";
import {
  type DragEvent,
  type ChangeEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

type JobState = "idle" | "running" | "complete" | "cancelled" | "error";

interface PerformanceWithMemory extends Performance {
  memory?: {
    usedJSHeapSize: number;
    totalJSHeapSize: number;
    jsHeapSizeLimit: number;
  };
}

interface TestBridge {
  runQualificationJob: (request: StartConversionMessage) => Promise<Mpeg2QualificationResult>;
  getState: () => {
    jobState: JobState;
    phase: string;
    metrics: ConversionMetrics | null;
    error: string | null;
    warnings: string[];
    automaticRouteNotice: string | null;
    selectedProfileId: string | null;
    audioOptions: AudioConversionOptions;
    videoOptions: VideoConversionOptions;
    opfsName: string | null;
    opfsNames: string[];
    batchOutputNames: string[];
    batchCompleted: number;
    batchTotal: number;
    startupCleanupComplete: boolean;
    workerStatus: "starting" | "ready" | "standby" | "error";
    capabilities: BrowserCapabilities | null;
  };
}

type TestBridgeState = ReturnType<TestBridge["getState"]>;

declare const __WITHIN_LOCAL_MKV_PICKER__: boolean;
declare const __WITHIN_LOCAL_HEVC_PICKER__: boolean;

interface ActiveBatch {
  files: File[];
  profile: ConversionProfile;
  outputNames: string[];
  destinationHandle: FileSystemFileHandle | null;
  destinationDirectoryHandle: FileSystemDirectoryHandle | null;
  testMode: boolean;
  testDirectoryMode: boolean;
  testFault?: TestFault;
  audioOptions?: AudioConversionOptions;
  videoOptions?: VideoConversionOptions;
  timedTextTrackId?: number;
  correctedDirectMkv?: true;
  correctedDirectMkvInputWindow?: true;
  correctedDirectMkvBorrowedWrites?: true;
  correctedDirectMkvPipeline?: true;
  correctedDirectMkvTransfer?: true;
  privateMkvMpeg4Aac?: true;
  privateIsoClock?: PrivateIsoClock;
  runId: string;
  index: number;
  opfsNames: string[];
}

declare global {
  interface Window {
    __WITHIN_TEST__?: TestBridge;
  }
}

const EMPTY_METRICS: ConversionMetrics = {
  inputBytes: 0,
  outputBytes: 0,
  queuedBytes: 0,
  peakQueuedBytes: 0,
  pendingOperations: 0,
  peakPendingOperations: 0,
  maxReadChunkBytes: 0,
  maxWriteChunkBytes: 0,
  elapsedMs: 0,
  wasmMemoryBytes: 0,
  peakWasmMemoryBytes: 0,
  sharedArrayBufferBytes: 0,
  activeWorkerCount: 1,
};

const TEST_FAULTS = new Set<TestFault>([
  "write",
  "quota",
  "permission",
  "worker-crash",
]);

async function removeAppOwnedOpfsEntry(name: string | null): Promise<boolean> {
  if (
    !name?.startsWith("within-test-") &&
    !name?.startsWith("within-stage-")
  ) {
    return true;
  }
  const root = await navigator.storage.getDirectory();
  for (let attempt = 0; attempt < 25; attempt += 1) {
    try {
      await root.removeEntry(name);
      return true;
    } catch (error) {
      if (error instanceof DOMException && error.name === "NotFoundError") {
        return true;
      }
      if (attempt === 24) return false;
      await new Promise<void>((resolve) => window.setTimeout(resolve, 200));
    }
  }
  return false;
}

async function removeIncompleteDirectoryOutput(
  batch: ActiveBatch | null,
): Promise<string | null> {
  const directory = batch?.destinationDirectoryHandle;
  const name = batch?.outputNames[batch.index];
  if (!directory || !name) return null;
  try {
    await directory.removeEntry(name);
    return null;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return `The incomplete output ${name} could not be deleted: ${detail}`.slice(
      0,
      MAX_WORKER_RESPONSE_TEXT_CHARS,
    );
  }
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes)) return "Unavailable";
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

function formatDuration(milliseconds: number): string {
  const seconds = Math.max(0, Math.round(milliseconds / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${seconds % 60}s`;
}

function formatMediaDuration(seconds: number): string {
  const wholeMinutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds - wholeMinutes * 60;
  return `${wholeMinutes}:${remainingSeconds.toFixed(2).padStart(5, "0")}`;
}

function formatBitrate(bitsPerSecond: number): string {
  return `${Math.round(bitsPerSecond / 1_000).toLocaleString("en-US")} kb/s`;
}

function describeSourceStream(stream: SourceStreamInspection): string {
  const facts = [stream.codec];
  if (stream.width && stream.height) facts.push(`${stream.width}×${stream.height}`);
  if (stream.isoVideoPresentation) {
    const { rotation, pixelAspect } = stream.isoVideoPresentation;
    if (rotation === "other") facts.push("container display transform is not a simple rotation");
    else if (rotation) facts.push(`container rotation: ${rotation}° counterclockwise`);
    if (pixelAspect) facts.push(`declared pixel aspect: ${pixelAspect.join(":")}`);
  }
  if (stream.matroskaVideoPresentation) {
    const { croppedSize, displaySize, projection, rotation } = stream.matroskaVideoPresentation;
    if (croppedSize) facts.push(`after container crop: ${croppedSize.join("×")}`);
    if (displaySize) {
      const { width, height, unit } = displaySize;
      facts.push(unit === "ratio" ? `declared display aspect: ${width}:${height}`
        : `declared display size: ${width}×${height} ${unit === "unknown" ? "(unit unspecified)" : unit}`);
    }
    if (projection) facts.push(`declared projection: ${projection}`);
    if (rotation === "other") facts.push("container display transform is not a simple rotation");
    else if (rotation) facts.push(`container rotation: ${Math.abs(rotation)}° ${rotation < 0 ? "clockwise" : "counterclockwise"}`);
  }
  const color = stream.isoVideoPresentation?.color ?? stream.matroskaVideoPresentation?.color;
  if (color) {
    const { primaries, transfer, matrix, range } = color;
    const colorCodes = [["primaries", primaries], ["transfer", transfer], ["matrix", matrix]]
      .filter(([, value]) => value !== undefined).map(([name, value]) => `${name} ${value}`);
    const label = primaries === 1 && transfer === 1 && matrix === 1 ? "BT.709" : colorCodes.join(", ");
    if (label) facts.push(`declared color: ${label}${range ? ` (${range} range)` : ""}`);
    else if (range) facts.push(`declared color range: ${range}`);
  }
  if (stream.frameRate) facts.push(`${stream.frameRate.toFixed(2)} fps`);
  if (stream.sampleRateHz) {
    facts.push(`${stream.sampleRateHz.toLocaleString("en-US")} Hz`);
  }
  if (stream.channelLayout) facts.push(stream.channelLayout);
  if (stream.codecDelayNs) facts.push(`codec delay: ${(stream.codecDelayNs / 1e6).toFixed(3)} ms`);
  if (stream.bitsPerSample) facts.push(`${stream.bitsPerSample}-bit`);
  if (stream.bitrateBps) facts.push(formatBitrate(stream.bitrateBps));
  if (stream.durationSeconds) facts.push(formatMediaDuration(stream.durationSeconds));
  return facts.join(" · ");
}

function mediaPlanActionLabel(action: MediaPlanAction): string {
  if (action === "copy") return "Copy";
  if (action === "re-encode") return "Re-encode";
  if (action === "reject") return "Reject";
  if (action === "verify") return "Native check";
  return "Exclude";
}

function outputName(file: File, profile: ConversionProfile): string {
  if (profile.id === "gzip-compress") return `${file.name}.gz`;
  if (profile.id === "bzip2-compress") return `${file.name}.bz2`;
  if (profile.id === "xz-compress") return `${file.name}.xz`;
  if (profile.id === "gzip-decompress") {
    return file.name.replace(/\.(?:gz|gzip)$/i, "") || "decompressed-file";
  }
  if (profile.id === "bzip2-decompress") {
    return file.name.replace(/\.(?:bz2|bzip2)$/i, "") || "decompressed-file";
  }
  if (profile.id === "xz-decompress") {
    return file.name.replace(/\.xz$/i, "") || "decompressed-file";
  }
  if (profile.id === "tar-gz-to-tar") {
    return (
      file.name.replace(/(?:\.tar\.gz|\.tgz)$/i, ".tar") ||
      "decompressed-archive.tar"
    );
  }
  if (profile.id === "tar-bz2-to-tar") {
    return (
      file.name.replace(/(?:\.tar\.bz2|\.tbz2|\.tbz)$/i, ".tar") ||
      "decompressed-archive.tar"
    );
  }
  if (profile.id === "tar-xz-to-tar") {
    return (
      file.name.replace(/(?:\.tar\.xz|\.txz)$/i, ".tar") ||
      "decompressed-archive.tar"
    );
  }
  const extension = formatById(profile.output)?.extensions[0] ?? "out";
  const inputExtensions = formatById(profile.input)?.extensions ?? [];
  const matchingInputExtension = [...inputExtensions]
    .sort((left, right) => right.length - left.length)
    .find((candidate) =>
      file.name.toLowerCase().endsWith(`.${candidate.toLowerCase()}`),
    );
  const stem = matchingInputExtension
    ? file.name.slice(0, -(matchingInputExtension.length + 1))
    : file.name.replace(/\.[^.]+$/, "");
  return `${stem || "converted-file"}${isVideoFlac(profile.id) ? "-flac" : ""}.${extension}`;
}

function numberedOutputName(name: string, number: number): string {
  const dot = name.lastIndexOf(".");
  return dot > 0
    ? `${name.slice(0, dot)}-${number}${name.slice(dot)}`
    : `${name}-${number}`;
}

function batchOutputNames(
  files: readonly File[],
  profile: ConversionProfile,
): string[] {
  const used = new Set<string>();
  return files.map((file) => {
    const initial = outputName(file, profile);
    let candidate = initial;
    let suffix = 2;
    while (used.has(candidate.toLowerCase())) {
      candidate = numberedOutputName(initial, suffix);
      suffix += 1;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

async function unusedFileHandle(
  directory: FileSystemDirectoryHandle,
  initialName: string,
): Promise<{ handle: FileSystemFileHandle; name: string }> {
  let candidate = initialName;
  let suffix = 2;
  for (;;) {
    try {
      await directory.getFileHandle(candidate);
      candidate = numberedOutputName(initialName, suffix);
      suffix += 1;
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== "NotFoundError") {
        throw error;
      }
      return {
        handle: await directory.getFileHandle(candidate, { create: true }),
        name: candidate,
      };
    }
  }
}

function outputPickerTypes(profile: ConversionProfile): FilePickerAcceptType[] {
  const format = formatById(profile.output);
  if (!format) return [];
  const extensions = format.extensions.map((extension) => `.${extension}`);
  const mime = format.mimeTypes[0] ?? "application/octet-stream";
  return [
    {
      description: format.label,
      accept: { [mime]: extensions.length ? extensions : [".bin"] },
    },
  ];
}

async function destinationMatchesSource(
  handle: FileSystemFileHandle,
  source: File,
): Promise<boolean> {
  const existing = await handle.getFile();
  return (
    existing.name === source.name &&
    existing.size === source.size &&
    existing.lastModified === source.lastModified
  );
}

export function ConverterApp() {
  const [file, setFile] = useState<File | null>(null);
  const [batchFiles, setBatchFiles] = useState<File[]>([]);
  const [inputFormat, setInputFormat] = useState("binary");
  const [requestedRoute, setRequestedRoute] = useState<{ id: string | null; automatic: boolean }>({ id: null, automatic: true });
  const [audioOptions, setAudioOptions] = useState<AudioConversionOptions>({
    ...DEFAULT_AUDIO_CONVERSION_OPTIONS,
  });
  const [videoOptions, setVideoOptions] = useState<VideoConversionOptions>({
    ...DEFAULT_VIDEO_CONVERSION_OPTIONS,
  });
  const [mediaInspection, setMediaInspection] =
    useState<{ files: File[]; results: readonly MediaSourceInspection[] } | null>(null);
  const [checkedFiles, setCheckedFiles] = useState(0);
  const [reviewIndex, setReviewIndex] = useState<number | null>(null);
  const mediaBatch = batchFiles.length > 1 && supportsMediaInspection(inputFormat);
  const inspectionFile = mediaBatch ? batchFiles[0] : file;
  const inspections = mediaInspection?.files === batchFiles ? mediaInspection.results : null;
  const sourceMediaInspection = file ? inspections?.[batchFiles.indexOf(file)] ?? null : null;
  const [timedTextSource, setTimedTextSource] = useState<{ file: File; choices: ReturnType<typeof timedTextTrackChoices> } | null>(null);
  const [timedTextSelection, setTimedTextSelection] = useState<{ file: File; id: number } | null>(null);
  const [sourceStructuredInspection, setSourceStructuredInspection] =
    useState<StructuredSourceInspection | null>(null);
  const [sourceImageInspection, setSourceImageInspection] =
    useState<ImageSourceInspection | null>(null);
  const [sourcePackageInspection, setSourcePackageInspection] =
    useState<PackageSourceInspection | null>(null);
  const [sourceInspectionStatus, setSourceInspectionStatus] = useState<
    "idle" | "inspecting" | "complete" | "unsupported" | "error"
  >("idle");
  const [sourceInspectionError, setSourceInspectionError] = useState<
    string | null
  >(null);
  const [destinationHandle, setDestinationHandle] =
    useState<FileSystemFileHandle | null>(null);
  const [destinationDirectoryHandle, setDestinationDirectoryHandle] =
    useState<FileSystemDirectoryHandle | null>(null);
  const [jobState, setJobState] = useState<JobState>("idle");
  const [phase, setPhase] = useState("Ready");
  const [metrics, setMetrics] = useState<ConversionMetrics | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [capabilities, setCapabilities] =
    useState<BrowserCapabilities | null>(null);
  const [jsHeap, setJsHeap] = useState<number | null>(null);
  const [peakJsHeap, setPeakJsHeap] = useState<number | null>(null);
  const [opfsName, setOpfsName] = useState<string | null>(null);
  const [opfsNames, setOpfsNames] = useState<string[]>([]);
  const [completedBatchOutputNames, setCompletedBatchOutputNames] = useState<
    string[]
  >([]);
  const [batchCompleted, setBatchCompleted] = useState(0);
  const [storageUsage, setStorageUsage] = useState<number | null>(null);
  const [storageQuota, setStorageQuota] = useState<number | null>(null);
  const [cleanupMessage, setCleanupMessage] = useState(
    "No app-owned temporary files detected.",
  );
  const [startupCleanupComplete, setStartupCleanupComplete] = useState(false);
  const [workerReady, setWorkerReady] = useState(false);
  const [workerStandby, setWorkerStandby] = useState(false);
  const [workerFailed, setWorkerFailed] = useState(false);
  const workerRef = useRef<Worker | null>(null);
  const jobIdRef = useRef<string | null>(null);
  const cancellationSignalRef = useRef<Int32Array<SharedArrayBuffer> | null>(null);
  const activeOpfsNameRef = useRef<string | null>(null);
  const releaseOpfsActivityRef = useRef<(() => void) | null>(null);
  const activeBatchRef = useRef<ActiveBatch | null>(null);
  const destinationRevision = useRef(0);
  const resetSelectedDestination = useCallback(() => {
    destinationRevision.current++;
    setDestinationHandle(null);
    setDestinationDirectoryHandle(null);
  }, []);
  const beginBatchItemRef = useRef<
    ((worker: Worker, batch: ActiveBatch, index: number) => Promise<void>) | null
  >(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const testBridgeStateRef = useRef<TestBridgeState | null>(null);
  const testMode =
    typeof window !== "undefined" &&
    (window.location.hostname === "127.0.0.1" ||
      window.location.hostname === "localhost" ||
      window.location.hostname === "[::1]") &&
    new URLSearchParams(window.location.search).get("test") === "1";
  const requestedTestFault =
    typeof window === "undefined"
      ? null
      : new URLSearchParams(window.location.search).get("fault");
  const testFault =
    testMode && TEST_FAULTS.has(requestedTestFault as TestFault)
      ? (requestedTestFault as TestFault)
      : undefined;
  const testDirectoryMode =
    testMode &&
    new URLSearchParams(window.location.search).get("directory") === "1";
  const requestedDirectMkv = testDirectoryMode ? new URLSearchParams(window.location.search).get(CORRECTED_DIRECT_MKV_QUERY) : null;
  const testWindowedDirectMkv = requestedDirectMkv === CORRECTED_DIRECT_MKV_WINDOW_QUERY_VALUE;
  const testBorrowedDirectMkv = requestedDirectMkv === CORRECTED_DIRECT_MKV_BORROW_QUERY_VALUE;
  const mkvPicker = __WITHIN_LOCAL_MKV_PICKER__ &&
    localMkvPicker(true, typeof window === "undefined" ? undefined : window.location);
  const hevcPicker = __WITHIN_LOCAL_HEVC_PICKER__ &&
    localMkvPicker(true, typeof window === "undefined" ? undefined : window.location);
  const testMkvTransfer = testDirectoryMode && requestedDirectMkv === "pipeline-transfer";
  const testMkvPipeline = requestedDirectMkv === CORRECTED_DIRECT_MKV_PIPELINE_QUERY_VALUE || testMkvTransfer;
  const testMkvMpeg4Aac = testDirectoryMode && requestedDirectMkv === "mpeg4-aac";
  const testHevcMov = testDirectoryMode && requestedDirectMkv === "hevc-mov";
  const testVp9Mp4 = testDirectoryMode && requestedDirectMkv === "vp9-mp4";
  const testAvcChapters = testDirectoryMode && requestedDirectMkv === "avc-chapters";
  const testHevcMp4 = testDirectoryMode && (requestedDirectMkv === "hevc-mp4" || requestedDirectMkv === "hevc-mp4-packed");
  const testCorrectedDirectMkv = testDirectoryMode && (requestedDirectMkv === "1" || testWindowedDirectMkv || testBorrowedDirectMkv || testMkvPipeline);
  const testCleanupMode =
    testMode &&
    new URLSearchParams(window.location.search).get("cleanup") === "1";
  const timedTextPicker = typeof window !== "undefined" &&
    isTimedTextPickerQualification(window.location.hostname, window.location.search);
  const timedTextQualification = testMode || timedTextPicker;
  const availableProfiles = useCallback(
    (format: string) => mkvPicker
      ? addMkvPickerCandidate(format, publicProfilesFor(format), conversionProfiles)
      : timedTextPicker
      ? timedTextPickerProfilesFor(format)
      : publicProfilesFor(format, testMode),
    [testMode, timedTextPicker, mkvPicker],
  );
  const movProblem = useMemo(() => {
    if (inputFormat !== "mkv" || testMode || !inspections) return null;
    for (const [index, source] of inspections.entries()) {
      const problem = mkvMovSourceProblem(source);
      if (problem) return mediaBatch ? `File ${index + 1}: ${problem}` : problem;
    }
    return null;
  }, [inputFormat, testMode, inspections, mediaBatch]);
  const avcMp4Limit = useMemo(() => inputFormat === "mkv" ? mkvAvcSizeProblem(batchFiles, inspections) : null,
    [inputFormat, batchFiles, inspections]);
  const avcMp4Eligible = inputFormat === "mkv" && !avcMp4Limit &&
    !!inspections?.length && inspections.length === batchFiles.length && inspections.every(s => !mkvAvcMp4SourceProblem(s));
  const hevcSizeProblem = useMemo(() => inputFormat === "mkv"
    ? mkvHevcSizeProblem(batchFiles) : null, [inputFormat, batchFiles]);
  const transportSizeProblem = useMemo(() => inputFormat === "mkv"
    ? mkvTransportSizeProblem(batchFiles) : null, [inputFormat, batchFiles]);
  const avcSizeProblem = useMemo(() => inputFormat === "h264"
    ? avcWebmSizeProblem(batchFiles) : null, [inputFormat, batchFiles]);
  const webmCopyProblem = useMemo(() => inputFormat === "mkv"
    ? mkvWebmCopyProblem(batchFiles) : null, [inputFormat, batchFiles]);
  const subripTooLarge = inputFormat === "mkv" && !!file && file.size > MKV_SUBRIP_LIMIT;
  const ivfCompatible = inputFormat === "mp4" && !!inspections?.length &&
    batchFiles.length === inspections.length && inspections.every(mp4IvfCodec);
  const ivfLimit = useMemo(() => {
    if (!ivfCompatible || !inspections) return null;
    for (const [index, item] of batchFiles.entries()) {
      const problem = mp4IvfProblem(item, inspections[index]);
      if (problem) return mediaBatch ? `File ${index + 1}: ${problem}` : problem;
    }
    return null;
  }, [batchFiles, inspections, ivfCompatible, mediaBatch]);
  const profiles = useMemo(() => {
    const base = availableProfiles(inputFormat);
    const available = testVp9Mp4 && inputFormat === "webm" && batchFiles.length === 1 &&
      inspections?.length === 1 && !vp9Mp4Problem(inspections[0]) ? [...base, vp9Mp4Preview] :
      testHevcMov ? base.map(privateHevcMovPreview) :
      testAvcChapters ? base.map(privateAvcChapterPreview) :
      testHevcMp4 ? base.map(privateHevcMp4Preview) :
      hevcPicker && inputFormat === "mkv" ? withHevcPicker(base, batchFiles, inspections) :
      testMkvMpeg4Aac ? base.map(privateMkvMpeg4Preview) : base;
    return available.filter(profile =>
      (profile.id !== AVC_MP4_ID || avcMp4Eligible) &&
      (profile.id !== "mp4-to-ivf" || ((ivfCompatible || testMode) && !ivfLimit)) &&
      !(subripTooLarge && profile.id === MKV_SUBRIP_ID) &&
      !(movProblem && profile.id === "mkv-to-mov") &&
      !(webmCopyProblem && profile.id === MKV_WEBM_COPY_ID) &&
      !(transportSizeProblem && profile.id === MKV_TRANSPORT_ID) &&
      !(avcSizeProblem && isAvcWebm(profile.id)) &&
      !(hevcSizeProblem && profile.id === MKV_HEVC_ID));
  }, [availableProfiles, inputFormat, movProblem, hevcSizeProblem, transportSizeProblem, avcSizeProblem, webmCopyProblem, subripTooLarge, testMkvMpeg4Aac, testHevcMov, testHevcMp4, testVp9Mp4, testAvcChapters, avcMp4Eligible, ivfCompatible, ivfLimit, testMode, hevcPicker, batchFiles, inspections]);
  const requestedProfile = useMemo(() => {
    if (requestedRoute.id === null && inputFormat === "mkv" && mediaBatch && inspections)
      return initialMkvBatchProfile(profiles, inspections, batchFiles);
    if (requestedRoute.id === null && inputFormat === "mkv" && file && sourceMediaInspection && batchFiles.length === 1)
      return initialMkvCopyProfile(profiles, sourceMediaInspection, file.size);
    return profiles.find((profile) => profile.id === requestedRoute.id) ?? null;
  }, [requestedRoute.id, profiles, inputFormat, file, sourceMediaInspection, batchFiles, mediaBatch, inspections]);
  // A format choice and its bounded inspection can arrive in either order.
  // Derive the effective route from both, so an older/default choice never
  // replaces the latest selection when the worker eventually replies.
  const automaticRoute = useMemo(
    () => requestedRoute.automatic && requestedProfile && sourceMediaInspection && batchFiles.length === 1 &&
      !(mkvPicker && requestedProfile.id === CORRECTED_DIRECT_MKV_PROFILE)
      ? selectAutomaticMediaProfile(requestedProfile, profiles, sourceMediaInspection, batchFiles[0].size)
      : null,
    [batchFiles, profiles, requestedProfile, requestedRoute.automatic, sourceMediaInspection, mkvPicker],
  );
  const selectedProfile = automaticRoute?.profile ?? requestedProfile;
  const profileId = selectedProfile?.id ?? null;
  const avcTimingNotice = useMemo(() => inputFormat === "mkv" && inspections &&
    (!profileId || isMkvIsoCopy(profileId)) ? mkvStartupNotice(inspections,profileId) : null,
    [inputFormat, inspections, profileId]);
  const automaticRouteNotice = automaticRoute?.reason ?? null;
  const isTimedTextJob = selectedProfile?.id === MKV_SUBRIP_ID ||
    (timedTextQualification && isTimedTextQualification(selectedProfile?.id));
  const timedTextChoices = timedTextSource && timedTextSource.file === file ? timedTextSource.choices : [];
  const selectedTimedTextTrackId = isTimedTextJob && timedTextSelection && timedTextSelection.file === file &&
    timedTextChoices.some(choice => choice.id === timedTextSelection.id) ? timedTextSelection.id : undefined;
  const svgRasterizationWithheld = inputFormat === "svg" && !testMode &&
    !profiles.some((profile) => profile.id === "svg-to-png");
  const temporarilyWithheldProfiles = useMemo(
    () => temporarilyWithheldProfilesFor(inputFormat).filter(profile =>
      profile.id !== "mkv-to-mp4" || inspections?.some(hasHevcVideo)),
    [inputFormat, inspections],
  );
  const audioEncodingOptionsEnabled = supportsAudioEncodingOptions(selectedProfile);
  const selectedAudioCodec = audioCodecForProfile(selectedProfile);
  const selectableAudioProfiles = useMemo(
    () => profiles.filter((profile) => supportsAudioEncodingOptions(profile)),
    [profiles],
  );
  const videoEncodingOptionsEnabled =
    supportsVideoEncodingOptions(selectedProfile);
  const privateMpeg2Options = selectedProfile?.id === MPEG2_JOB_PROFILE;
  const batchPlan = useMemo(() =>
    mediaBatch && selectedProfile && inspections && inspections.length === batchFiles.length
      ? planMediaBatch(selectedProfile, inspections,
          audioEncodingOptionsEnabled ? audioOptions : undefined,
          videoEncodingOptionsEnabled ? videoOptions : undefined)
      : null,
    [mediaBatch, selectedProfile, inspections, batchFiles.length, audioEncodingOptionsEnabled,
      audioOptions, videoEncodingOptionsEnabled, videoOptions],
  );
  const batchBlocked = mediaBatch && selectedProfile?.engine.startsWith("ffmpeg-") === true &&
    (!batchPlan || batchPlan.rejected > 0);
  const chapterAlternative = useMemo(() =>
    selectedProfile && inspections
      ? chapterCopyAlternative(selectedProfile, profiles, inspections, batchFiles)
      : null,
    [selectedProfile, profiles, inspections, batchFiles],
  );
  const m4aAlternative = useMemo(() =>
    selectedProfile && inspections
      ? m4aCopyAlternative(selectedProfile, profiles, inspections, batchFiles)
      : null,
    [selectedProfile, profiles, inspections, batchFiles],
  );
  const planIndex = reviewIndex ?? Math.max(0, batchPlan?.firstRejected ?? 0);
  const mediaConversionPlan = useMemo(
    () =>
      batchPlan ? batchPlan.plans[planIndex] : selectedProfile && sourceMediaInspection
        ? planMediaConversion(
            selectedProfile,
            sourceMediaInspection,
            audioEncodingOptionsEnabled ? audioOptions : undefined,
            videoEncodingOptionsEnabled ? videoOptions : undefined,
          )
        : null,
    [
      batchPlan,
      planIndex,
      audioOptions,
      audioEncodingOptionsEnabled,
      selectedProfile,
      sourceMediaInspection,
      videoEncodingOptionsEnabled,
      videoOptions,
    ],
  );

  useEffect(() => {
    let cancelled = false;
    const inspectionAbortController = new AbortController();
    const file = inspectionFile;
    if (!file) return;
    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      setMediaInspection(null);
      setTimedTextSource(null);
      setTimedTextSelection(null);
      setSourceStructuredInspection(null);
      setSourceImageInspection(null);
      setSourcePackageInspection(null);
      setSourceInspectionStatus("inspecting");
      setSourceInspectionError(null);
      try {
        const [
          results,
          structuredInspection,
          imageInspection,
          packageInspection,
        ] = await Promise.all([
          inspectMediaSelectionInWorker(batchFiles, inputFormat, inspectionAbortController.signal, completed => {
            if (!cancelled) setCheckedFiles(completed);
          }),
          inspectStructuredSource(file, inputFormat),
          inspectImageSource(file, inputFormat, inspectionAbortController.signal),
          inspectPackageSource(file, inputFormat),
        ]);
        if (cancelled) return;
        const inspection = results?.[0];
        setMediaInspection(results ? { files: batchFiles, results } : null);
        if (inspection?.streams && (inputFormat === "mkv" ||
            (timedTextQualification && TIMED_TEXT_QUALIFICATION_INPUTS.some(format => format === inputFormat))))
          setTimedTextSource({ file, choices: timedTextTrackChoices(inspection.streams, inputFormat === "mkv") });
        setSourceStructuredInspection(structuredInspection);
        setSourceImageInspection(imageInspection);
        setSourcePackageInspection(packageInspection);
        setSourceInspectionStatus(
          inspection || structuredInspection || imageInspection || packageInspection
            ? "complete"
            : "unsupported",
        );
      } catch (inspectionError: unknown) {
        if (cancelled) return;
        setSourceInspectionStatus("error");
        setSourceInspectionError(
          inspectionError instanceof Error
            ? inspectionError.message
            : "The bounded source inspection failed.",
        );
      }
    })();
    return () => {
      cancelled = true;
      inspectionAbortController.abort();
    };
  }, [inspectionFile, batchFiles, inputFormat, timedTextQualification]);

  useEffect(() => {
    let disposed = false;
    void detectBrowserCapabilities().then((detected) => {
      if (!disposed) setCapabilities(detected);
    });
    return () => {
      disposed = true;
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    let replacementTimer = 0;
    // Retain only immutable static code across coordinator replacement. Worker
    // instances, memories and all user-file/destination state still retire.
    const staticCodeSlot = createVpxCompiledCoreSlot();
    const mpeg2CodeSlot = createMpeg2CompiledCoreSlot();

    const beginBatchItem = async (
      worker: Worker,
      batch: ActiveBatch,
      index: number,
    ) => {
      const nextFile = batch.files[index];
      if (!nextFile) throw new Error("The next batch file is unavailable.");
      batch.index = index;
      setFile(nextFile);
      setBatchCompleted(index);
      setJobState("running");
      setPhase(
        batch.files.length > 1
          ? `Opening destination ${index + 1} of ${batch.files.length}`
          : "Opening destination",
      );
      setMetrics({ ...EMPTY_METRICS });
      setError(null);
      setPeakJsHeap(null);
      setOpfsName(null);

      const jobId = crypto.randomUUID();
      jobIdRef.current = jobId;
      const cancellationBuffer =
        (batch.profile.engine.startsWith("ffmpeg-") || batch.profile.id === "svg-to-png") &&
        typeof SharedArrayBuffer === "function"
          ? new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT)
          : undefined;
      cancellationSignalRef.current = cancellationBuffer
        ? new Int32Array(cancellationBuffer)
        : null;
      let destination:
        | { mode: "handle"; handle: FileSystemFileHandle }
        | {
            mode: "staged-handle";
            handle: FileSystemFileHandle;
            stagingName: string;
          }
        | { mode: "opfs-test"; name: string };
      const destinationForHandle = (
        handle: FileSystemFileHandle,
      ): typeof destination => {
        if (!usesStagedOutput(batch.profile.id, batch.correctedDirectMkv)) {
          activeOpfsNameRef.current = null;
          return { mode: "handle", handle };
        }
        const stagingName = `within-stage-${batch.profile.id}-${jobId}`;
        activeOpfsNameRef.current = stagingName;
        return { mode: "staged-handle", handle, stagingName };
      };
      if (batch.testMode && !batch.testDirectoryMode && batch.profile.id !== MPEG2_JOB_PROFILE) {
        destination = {
          mode: "opfs-test",
          name: `within-test-${batch.profile.id}-${batch.runId}-${index + 1}`,
        };
        activeOpfsNameRef.current = destination.name;
      } else if (batch.files.length === 1 && batch.destinationHandle) {
        destination = destinationForHandle(batch.destinationHandle);
      } else if (batch.destinationDirectoryHandle) {
        const available = await unusedFileHandle(
          batch.destinationDirectoryHandle,
          batch.outputNames[index],
        );
        batch.outputNames[index] = available.name;
        destination = destinationForHandle(available.handle);
      } else {
        throw new Error("Choose a destination folder for this batch first.");
      }

      const request: WorkerRequest = {
        type: "start",
        jobId,
        profileId: batch.profile.id,
        file: nextFile,
        destination,
        audioOptions: batch.audioOptions,
        videoOptions: batch.videoOptions,
        ...(batch.timedTextTrackId !== undefined ? { timedTextTrackId: batch.timedTextTrackId } : {}),
        ...(batch.correctedDirectMkv ? { correctedDirectMkv: true } : {}),
        ...(batch.correctedDirectMkvInputWindow ? { correctedDirectMkvInputWindow: true } : {}),
        ...(batch.correctedDirectMkvBorrowedWrites ? { correctedDirectMkvBorrowedWrites: true } : {}),
        ...(batch.correctedDirectMkvPipeline ? { correctedDirectMkvPipeline: true } : {}),
        ...(batch.correctedDirectMkvTransfer ? { correctedDirectMkvTransfer: true } : {}),
        ...(batch.privateMkvMpeg4Aac ? { privateMkvMpeg4Aac: true } : {}),
        ...(batch.privateIsoClock ? { privateIsoClock: batch.privateIsoClock } : {}),
        cancellationBuffer,
        testFault: batch.testFault,
      };
      worker.postMessage(request);
    };
    beginBatchItemRef.current = beginBatchItem;

    const replaceWorker = (
      retired: Worker,
      abandonedOpfsName: string | null = null,
    ) => {
      cancellationSignalRef.current = null;
      const releaseOpfs = releaseOpfsActivityRef.current;
      releaseOpfsActivityRef.current = null;
      retired.terminate();
      if (workerRef.current === retired) workerRef.current = null;
      setWorkerStandby(false);
      setWorkerReady(false);
      const restart = () => {
        releaseOpfs?.();
        if (disposed) return;
        replacementTimer = window.setTimeout(() => {
          if (!disposed) installWorker();
        }, 250);
      };
      if (abandonedOpfsName) {
        void removeAppOwnedOpfsEntry(abandonedOpfsName)
          .then((removed) => {
            if (!removed) {
              setWarnings((current) => [
                ...current.slice(1 - MAX_RETAINED_WARNINGS),
                "A temporary conversion file could not be removed automatically. Use Clear temporary files in Storage management.",
              ]);
            }
          })
          .catch(() => {
            setWarnings((current) => [
              ...current.slice(1 - MAX_RETAINED_WARNINGS),
              "Temporary-file cleanup failed. Use Clear temporary files in Storage management.",
            ]);
          })
          .finally(restart);
      } else {
        restart();
      }
    };

    const installWorker = () => {
      const worker = createStagedWorkerCoordinator(
        () => new Worker(new URL("../../workers/conversion.worker.ts", import.meta.url), { name: "within-conversion" }),
        () => new Worker(new URL("../../workers/staged-save.worker.ts", import.meta.url), { name: "within-final-save" }),
        staticCodeSlot,
        mpeg2CodeSlot,
      );
      workerRef.current = worker;
      const retireDirect = () => {
        // No staging file or saver remains. Keep just the coordinator;
        // the next request starts a clean worker and forwards cancellation.
        worker.retireCompletedItem();
        cancellationSignalRef.current = null;
        releaseOpfsActivityRef.current?.();
        releaseOpfsActivityRef.current = null;
        setWorkerReady(false);
        setWorkerStandby(true);
      };
      const pickedHevc = (batch: ActiveBatch | null) => Boolean(batch?.destinationHandle &&
        batch.files.length === 1 && batch.profile.id === HEVC_MP4_ID && !batch.testMode &&
        batch.privateIsoClock === "hevc-mp4-packed");
      worker.onmessage = async (event: MessageEvent<WorkerResponse>) => {
        const message = event.data;
        if (message.type === "ready") {
          setWorkerStandby(false);
          setWorkerReady(true);
          setWorkerFailed(false);
          return;
        }
        if (message.jobId !== jobIdRef.current) return;
        if (message.type === "progress") {
          setPhase(message.phase);
          setMetrics(message.metrics);
        } else if (message.type === "warning") {
          const batch = activeBatchRef.current;
          const warning =
            batch && batch.files.length > 1
              ? `${batch.files[batch.index]?.name ?? `File ${batch.index + 1}`}: ${message.message}`
              : message.message;
          const boundedWarning = warning.slice(0, MAX_WORKER_RESPONSE_TEXT_CHARS);
          setWarnings((current) => [
            ...current.slice(1 - MAX_RETAINED_WARNINGS),
            boundedWarning,
          ]);
        } else if (message.type === "complete") {
          const batch = activeBatchRef.current;
          activeOpfsNameRef.current = null;
          jobIdRef.current = null;
          setMetrics(message.metrics);
          if (batch) {
            if (message.opfsName) batch.opfsNames.push(message.opfsName);
            setOpfsNames([...batch.opfsNames]);
            const nextIndex = batch.index + 1;
            if (nextIndex < batch.files.length) {
              if (batch.profile.engine.startsWith("ffmpeg-")) worker.retireCompletedItem();
              setBatchCompleted(nextIndex);
              setPhase(`Saved ${nextIndex} of ${batch.files.length}`);
              void beginBatchItem(worker, batch, nextIndex).catch((error) => {
                const staleOpfsName = activeOpfsNameRef.current;
                activeBatchRef.current = null;
                activeOpfsNameRef.current = null;
                jobIdRef.current = null;
                setError(error instanceof Error ? error.message : String(error));
                setPhase("Batch stopped safely");
                setJobState("error");
                replaceWorker(worker, staleOpfsName);
              });
              return;
            }
            activeBatchRef.current = null;
            setBatchCompleted(batch.files.length);
            setCompletedBatchOutputNames([...batch.outputNames]);
            setOpfsName(
              batch.files.length === 1 ? (message.opfsName ?? null) : null,
            );
            setPhase(
              batch.files.length === 1
                ? "Saved"
                : `Saved ${batch.files.length} files`,
            );
            setJobState("complete");
            if (batch.correctedDirectMkvTransfer || (pickedHevc(batch) && !message.opfsName)) retireDirect();
            else replaceWorker(worker);
          } else {
            setOpfsName(message.opfsName ?? null);
            setPhase("Saved");
            setJobState("complete");
            replaceWorker(worker);
          }
        } else if (message.type === "cancelled") {
          const batch = activeBatchRef.current;
          const staleOpfsName = activeOpfsNameRef.current;
          activeBatchRef.current = null;
          activeOpfsNameRef.current = null;
          jobIdRef.current = null;
          const cleanupWarning = await removeIncompleteDirectoryOutput(batch);
          setMetrics(message.metrics);
          if (cleanupWarning) {
            setWarnings((current) => [
              ...current.slice(1 - MAX_RETAINED_WARNINGS),
              cleanupWarning,
            ]);
          }
          setPhase(
            batch && batch.files.length > 1
              ? `Cancelled after ${batch.index} of ${batch.files.length} files`
              : "Cancelled",
          );
          setJobState("cancelled");
          if (pickedHevc(batch) && !staleOpfsName) retireDirect();
          else replaceWorker(worker, staleOpfsName);
        } else {
          const batch = activeBatchRef.current;
          const staleOpfsName = activeOpfsNameRef.current;
          activeBatchRef.current = null;
          activeOpfsNameRef.current = null;
          jobIdRef.current = null;
          const cleanupWarning = await removeIncompleteDirectoryOutput(batch);
          setMetrics(message.metrics);
          setError(message.message);
          if (cleanupWarning) {
            setWarnings((current) => [
              ...current.slice(1 - MAX_RETAINED_WARNINGS),
              cleanupWarning,
            ]);
          }
          setPhase("Stopped safely");
          setJobState("error");
          if (pickedHevc(batch) && !staleOpfsName) retireDirect();
          else replaceWorker(worker, staleOpfsName);
        }
      };
      worker.onerror = async (event) => {
        event.preventDefault();
        const failedDuringConversion = jobIdRef.current !== null;
        const batch = activeBatchRef.current;
        const staleOpfsName = activeOpfsNameRef.current;
        activeBatchRef.current = null;
        activeOpfsNameRef.current = null;
        jobIdRef.current = null;
        const cleanupWarning = await removeIncompleteDirectoryOutput(batch);
        setWorkerFailed(true);
        const detail =
          event instanceof ErrorEvent && event.message
            ? event.message
            : "the browser blocked or rejected the worker script";
        setError(
          failedDuringConversion
            ? `Conversion worker failed: ${detail}.`
            : `Conversion worker failed to start: ${detail}.`,
        );
        if (cleanupWarning) {
          setWarnings((current) => [
            ...current.slice(1 - MAX_RETAINED_WARNINGS),
            cleanupWarning,
          ]);
        }
        setPhase("Worker unavailable");
        setJobState("error");
        replaceWorker(worker, staleOpfsName);
      };
      worker.onmessageerror = async () => {
        const batch = activeBatchRef.current;
        const staleOpfsName = activeOpfsNameRef.current;
        activeBatchRef.current = null;
        activeOpfsNameRef.current = null;
        jobIdRef.current = null;
        const cleanupWarning = await removeIncompleteDirectoryOutput(batch);
        setWorkerFailed(true);
        setError("The conversion worker returned an unreadable message.");
        if (cleanupWarning) {
          setWarnings((current) => [
            ...current.slice(1 - MAX_RETAINED_WARNINGS),
            cleanupWarning,
          ]);
        }
        setPhase("Worker unavailable");
        setJobState("error");
        replaceWorker(worker, staleOpfsName);
      };
    };

    installWorker();
    return () => {
      disposed = true;
      beginBatchItemRef.current = null;
      window.clearTimeout(replacementTimer);
      workerRef.current?.terminate();
      releaseOpfsActivityRef.current?.();
      releaseOpfsActivityRef.current = null;
      staticCodeSlot.dispose();
      mpeg2CodeSlot.dispose();
      workerRef.current = null;
      cancellationSignalRef.current = null;
    };
  }, []);

  const refreshStorageEstimate = useCallback(async () => {
    const estimate = await navigator.storage?.estimate?.();
    setStorageUsage(estimate?.usage ?? null);
    setStorageQuota(estimate?.quota ?? null);
  }, []);

  const clearAppTemporaryStorage = useCallback(async () => {
    const result = await sweepOpfsTemporaryStorage(navigator.storage, navigator.locks);
    await refreshStorageEstimate();
    return result;
  }, [refreshStorageEstimate]);

  useEffect(() => {
    if (testMode && !testCleanupMode) {
      const skippedCleanupTimer = window.setTimeout(
        () => setStartupCleanupComplete(true),
        0,
      );
      return () => window.clearTimeout(skippedCleanupTimer);
    }
    if (!testMode) {
      void navigator.serviceWorker?.register("/sw.js").catch(() => {});
    }
    const cleanupTimer = window.setTimeout(() => {
      void clearAppTemporaryStorage()
        .then((result) => setCleanupMessage(describeOpfsSweep(result, true)))
        .catch(() => {
          setCleanupMessage("Temporary storage is unavailable in this browser.");
        })
        .finally(() => setStartupCleanupComplete(true));
    }, 0);
    return () => window.clearTimeout(cleanupTimer);
  }, [clearAppTemporaryStorage, testCleanupMode, testMode]);

  useEffect(() => {
    if (jobState !== "running") return;
    const sample = () => {
      const memory = (performance as PerformanceWithMemory).memory;
      if (!memory) return;
      setJsHeap(memory.usedJSHeapSize);
      setPeakJsHeap((current) =>
        Math.max(current ?? 0, memory.usedJSHeapSize),
      );
    };
    sample();
    const timer = window.setInterval(sample, 500);
    return () => window.clearInterval(timer);
  }, [jobState]);

  useEffect(() => {
    testBridgeStateRef.current = {
      jobState,
      phase,
      metrics,
      error,
      warnings,
      automaticRouteNotice,
      selectedProfileId: profileId,
      audioOptions,
      videoOptions,
      opfsName,
      opfsNames,
      batchOutputNames: completedBatchOutputNames,
      batchCompleted,
      batchTotal: batchFiles.length,
      startupCleanupComplete,
      workerStatus: workerFailed ? "error" : workerReady ? "ready" :
        workerStandby && jobState !== "running" ? "standby" : "starting",
      capabilities,
    };
  }, [
    error,
    jobState,
    metrics,
    opfsName,
    opfsNames,
    completedBatchOutputNames,
    phase,
    profileId,
    audioOptions,
    videoOptions,
    batchCompleted,
    batchFiles.length,
    capabilities,
    startupCleanupComplete,
    testMode,
    warnings,
    automaticRouteNotice,
    workerFailed,
    workerReady,
    workerStandby,
  ]);

  useEffect(() => {
    if (!testMode) return;
    const lifetime = new AbortController();
    window.__WITHIN_TEST__ = {
      runQualificationJob: async request => {
        const vpx = isVpxDecoderProfile(request.profileId);
        if (vpx) validateVpxQualificationRequest(request); else validateMpeg2QualificationRequest(request);
        const worker = workerRef.current;
        if (!worker || jobIdRef.current || activeBatchRef.current || testBridgeStateRef.current?.workerStatus !== "ready") {
          throw new Error("The application conversion lifecycle is not ready.");
        }
        const releaseOpfs = await acquireOpfsActivity(navigator.locks);
        if (lifetime.signal.aborted || workerRef.current !== worker || jobIdRef.current || activeBatchRef.current) {
          releaseOpfs();
          throw new Error("The application conversion lifecycle is not ready.");
        }
        releaseOpfsActivityRef.current = releaseOpfs;
        jobIdRef.current = request.jobId;
        activeOpfsNameRef.current = request.destination.mode === "staged-handle" ? request.destination.stagingName : null;
        cancellationSignalRef.current = new Int32Array(request.cancellationBuffer!);
        setJobState("running"); setError(null); setWarnings([]); setMetrics({ ...EMPTY_METRICS });
        setPhase(vpx ? "Starting VPX qualification" : "Starting MPEG-2 qualification");
        try { return await (vpx ? runVpxQualificationJob(worker, request, lifetime.signal) : runMpeg2QualificationJob(worker, request, lifetime.signal)); }
        catch (error) {
          if (jobIdRef.current === request.jobId) {
            jobIdRef.current = null; activeOpfsNameRef.current = null; cancellationSignalRef.current = null;
            releaseOpfsActivityRef.current = null;
            releaseOpfs();
            setJobState("error"); setError(error instanceof Error ? error.message : String(error));
          }
          throw error;
        }
      },
      getState: () => {
        const state = testBridgeStateRef.current;
        if (!state) throw new Error("Test bridge state is unavailable.");
        return state;
      },
    };
    return () => {
      lifetime.abort(new DOMException("Qualification view closed", "AbortError"));
      delete window.__WITHIN_TEST__;
    };
  }, [testMode]);

  const acceptFiles = useCallback(
    (nextFiles: File[]) => {
      if (jobState === "running" || nextFiles.length === 0) return;
      setCheckedFiles(0);
      setReviewIndex(null);
      resetSelectedDestination();
      if (nextFiles.length > MAX_BATCH_FILES) {
        setFile(null);
        setBatchFiles([]);
        setInputFormat("binary");
        setRequestedRoute({ id: null, automatic: true });
        setAudioOptions({ ...DEFAULT_AUDIO_CONVERSION_OPTIONS });
        setVideoOptions({ ...DEFAULT_VIDEO_CONVERSION_OPTIONS });
        setMediaInspection(null);
        setSourceStructuredInspection(null);
        setSourceImageInspection(null);
        setSourcePackageInspection(null);
        setSourceInspectionStatus("idle");
        setSourceInspectionError(null);
        setJobState("idle");
        setPhase("Ready");
        setMetrics(null);
        setWarnings([]);
        setJsHeap(null);
        setPeakJsHeap(null);
        setOpfsName(null);
        setOpfsNames([]);
        setCompletedBatchOutputNames([]);
        setBatchCompleted(0);
        setError(
          `A batch is limited to ${MAX_BATCH_FILES} files so file handles, output names, and result state remain bounded.`,
        );
        if (fileInputRef.current) fileInputRef.current.value = "";
        return;
      }
      const nextFile = nextFiles[0];
      if (!nextFile) return;
      const detected = detectFormat(nextFile);
      const mismatched = nextFiles.find(
        (candidate) => detectFormat(candidate) !== detected,
      );
      if (mismatched) {
        setFile(null);
        setBatchFiles([]);
        setInputFormat("binary");
        setRequestedRoute({ id: null, automatic: true });
        setAudioOptions({ ...DEFAULT_AUDIO_CONVERSION_OPTIONS });
        setVideoOptions({ ...DEFAULT_VIDEO_CONVERSION_OPTIONS });
        setMediaInspection(null);
        setSourceStructuredInspection(null);
        setSourceImageInspection(null);
        setSourcePackageInspection(null);
        setSourceInspectionStatus("idle");
        setSourceInspectionError(null);
        setJobState("idle");
        setPhase("Ready");
        setMetrics(null);
        setWarnings([]);
        setJsHeap(null);
        setPeakJsHeap(null);
        setOpfsName(null);
        setOpfsNames([]);
        setCompletedBatchOutputNames([]);
        setBatchCompleted(0);
        setError(
          `Batch files must share one detected format. ${mismatched.name} does not match ${nextFile.name}.`,
        );
        if (fileInputRef.current) fileInputRef.current.value = "";
        return;
      }
      const nextProfiles = availableProfiles(detected);
      setFile(nextFile);
      setBatchFiles(nextFiles);
      setInputFormat(detected);
      // Never assume the first MKV output in the catalogue matches its tracks.
      // A user choice made while inspection runs always wins.
      const inspectFirst = detected === "mkv" && !testMode;
      setRequestedRoute({ id: inspectFirst ? null : preferredProfileFor(detected, nextProfiles)?.id ?? null, automatic: true });
      setAudioOptions({ ...DEFAULT_AUDIO_CONVERSION_OPTIONS });
      setVideoOptions({ ...DEFAULT_VIDEO_CONVERSION_OPTIONS });
      setMediaInspection(null);
      setSourceStructuredInspection(null);
      setSourceImageInspection(null);
      setSourcePackageInspection(null);
      setSourceInspectionStatus("inspecting");
      setSourceInspectionError(null);
      setJobState("idle");
      setPhase("Ready");
      setMetrics(null);
      setWarnings([]);
      setError(null);
      setJsHeap(null);
      setPeakJsHeap(null);
      setOpfsName(null);
      setOpfsNames([]);
      setCompletedBatchOutputNames([]);
      setBatchCompleted(0);
    },
    [availableProfiles, jobState, resetSelectedDestination, testMode],
  );

  const onFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    const nextFiles = Array.from(event.target.files ?? []);
    if (nextFiles.length) acceptFiles(nextFiles);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const nextFiles = Array.from(event.dataTransfer.files ?? []);
    if (nextFiles.length) acceptFiles(nextFiles);
  };

  const chooseDestination = async () => {
    if (!file || !selectedProfile || batchBlocked) return;
    const revision = ++destinationRevision.current;
    // Keep the authority of an async picker response tied to the selection
    // and to this picker attempt, not to whichever file is currently shown.
    const stillCurrent = () =>
      destinationRevision.current === revision && !jobIdRef.current && !activeBatchRef.current;
    try {
      if (batchFiles.length > 1) {
        if (!window.showDirectoryPicker) return;
        const directory = await window.showDirectoryPicker({
          id: "within-batch-output",
          mode: "readwrite",
        });
        if (!stillCurrent()) return;
        destinationRevision.current++;
        setDestinationDirectoryHandle(directory);
        setDestinationHandle(null);
        setError(null);
        return;
      }
      if (!window.showSaveFilePicker) return;
      const handle = await window.showSaveFilePicker({
        suggestedName: outputName(file, selectedProfile),
        types: outputPickerTypes(selectedProfile),
        excludeAcceptAllOption: false,
      });
      if (!stillCurrent()) return;
      const sameAsSource = await destinationMatchesSource(handle, file);
      if (!stillCurrent()) return;
      if (sameAsSource) {
        resetSelectedDestination();
        setError(
          "Choose a different destination name or folder. The source file cannot also be the output.",
        );
        return;
      }
      destinationRevision.current++;
      setDestinationHandle(handle);
      setDestinationDirectoryHandle(null);
      setError(null);
    } catch (pickerError) {
      if (!stillCurrent()) return;
      if (!(pickerError instanceof DOMException) || pickerError.name !== "AbortError") {
        setError(
          pickerError instanceof Error
            ? pickerError.message
            : "The destination could not be opened.",
        );
      }
    }
  };

  const startConversion = async () => {
    if (jobIdRef.current || activeBatchRef.current) return;
    const worker = workerRef.current;
    if (!file || !selectedProfile || !worker || !beginBatchItemRef.current || batchBlocked) return;
    const revision = destinationRevision.current;
    const stillCurrent = () => destinationRevision.current === revision &&
      !jobIdRef.current && !activeBatchRef.current && workerRef.current === worker;
    const files = batchFiles.length ? batchFiles : [file];
    if (isTimedTextJob && (files.length !== 1 || selectedTimedTextTrackId === undefined)) {
      setError("Choose one subtitle track from one source file.");
      return;
    }

    if (!testMode) {
      if (files.length > 1 && !destinationDirectoryHandle) {
        setError("Choose a destination folder for this batch first.");
        return;
      }
      if (files.length === 1 && !destinationHandle) {
        setError("Choose where the converted file should be saved first.");
        return;
      }
      if (files.length === 1 && destinationHandle) {
        try {
          const sameAsSource = await destinationMatchesSource(destinationHandle, file);
          if (!stillCurrent()) return;
          if (sameAsSource) {
            resetSelectedDestination();
            setError(
              "The destination now matches the source file. Choose a different destination before converting.",
            );
            return;
          }
        } catch (destinationError) {
          if (!stillCurrent()) return;
          setError(
            destinationError instanceof Error
              ? `The destination is no longer accessible: ${destinationError.message}`
              : "The destination is no longer accessible.",
          );
          return;
        }
      }
    }

    const batch: ActiveBatch = {
      files,
      profile: selectedProfile,
      audioOptions: audioEncodingOptionsEnabled
        ? { ...audioOptions }
        : undefined,
      videoOptions: videoEncodingOptionsEnabled
        ? { ...videoOptions }
        : undefined,
      ...(selectedTimedTextTrackId !== undefined ? { timedTextTrackId: selectedTimedTextTrackId } : {}),
      ...((mkvPicker || testCorrectedDirectMkv) && selectedProfile.id === CORRECTED_DIRECT_MKV_PROFILE ? { correctedDirectMkv: true } : {}),
      ...(testWindowedDirectMkv && selectedProfile.id === CORRECTED_DIRECT_MKV_PROFILE ? { correctedDirectMkvInputWindow: true } : {}),
      ...(testBorrowedDirectMkv && selectedProfile.id === CORRECTED_DIRECT_MKV_PROFILE ? { correctedDirectMkvBorrowedWrites: true } : {}),
      ...((mkvPicker || testMkvPipeline) && selectedProfile.id === CORRECTED_DIRECT_MKV_PROFILE ? { correctedDirectMkvPipeline: true } : {}),
      ...((mkvPicker || testMkvTransfer) && selectedProfile.id === CORRECTED_DIRECT_MKV_PROFILE ? { correctedDirectMkvTransfer: true } : {}),
      ...(testMkvMpeg4Aac && selectedProfile.id === MKV_MPEG4_AAC_PROFILE ? { privateMkvMpeg4Aac: true } : {}),
      ...(testHevcMov && selectedProfile.id === "mkv-to-mov" ? { privateIsoClock: "hevc-mov" as const } : {}),
      ...(testAvcChapters && selectedProfile.id === AVC_MP4_ID ? { privateIsoClock: "avc-chapters" as const } : {}),
      ...(testHevcMp4 && selectedProfile.id === HEVC_MP4_ID ? { privateIsoClock: requestedDirectMkv } : {}),
      ...(hevcPicker && selectedProfile.id === HEVC_MP4_ID ? { privateIsoClock: "hevc-mp4-packed" as const } : {}),
      ...(requestedDirectMkv === "avc-baseline" && selectedProfile.id === AVC_MP4_ID ? { privateIsoClock: "avc-baseline" as const } : {}),
      outputNames: batchOutputNames(files, selectedProfile),
      destinationHandle,
      destinationDirectoryHandle: testDirectoryMode || (testMode && selectedProfile.id === MPEG2_JOB_PROFILE)
        ? await navigator.storage.getDirectory()
        : destinationDirectoryHandle,
      testMode,
      testDirectoryMode,
      testFault,
      runId: `${Date.now()}-${crypto.randomUUID()}`,
      index: 0,
      opfsNames: [],
    };
    if (!stillCurrent()) return;
    let releaseOpfs: (() => void) | null = null;
    try {
      if (batchUsesOpfs(batch.profile.id, batch.testMode, batch.correctedDirectMkv)) {
        releaseOpfs = await acquireOpfsActivity(navigator.locks);
      }
    } catch (error) {
      if (stillCurrent()) {
        setError(error instanceof Error ? error.message : String(error));
      }
      return;
    }
    // Destination/lock preflight awaited browser APIs. Another start may have
    // acquired this lifecycle while those checks were pending.
    if (!stillCurrent()) {
      releaseOpfs?.();
      return;
    }
    releaseOpfsActivityRef.current = releaseOpfs;
    activeBatchRef.current = batch;
    setWarnings([]);
    setOpfsNames([]);
    setCompletedBatchOutputNames([...batch.outputNames]);
    setBatchCompleted(0);
    try {
      await beginBatchItemRef.current(worker, batch, 0);
    } catch (startError) {
      releaseOpfsActivityRef.current = null;
      releaseOpfs?.();
      activeBatchRef.current = null;
      activeOpfsNameRef.current = null;
      jobIdRef.current = null;
      cancellationSignalRef.current = null;
      setError(startError instanceof Error ? startError.message : String(startError));
      setPhase("Batch stopped safely");
      setJobState("error");
    }
  };

  const cancelConversion = () => {
    const jobId = jobIdRef.current;
    if (!jobId || !workerRef.current) return;
    const signal = cancellationSignalRef.current;
    if (signal) Atomics.store(signal, 0, 1);
    const request: WorkerRequest = { type: "cancel", jobId };
    workerRef.current.postMessage(request);
    setPhase("Cancelling safely");
  };

  const clearFile = () => {
    if (jobState === "running") return;
    resetSelectedDestination();
    setFile(null);
    setBatchFiles([]);
    setInputFormat("binary");
    setRequestedRoute({ id: null, automatic: true });
    setAudioOptions({ ...DEFAULT_AUDIO_CONVERSION_OPTIONS });
    setVideoOptions({ ...DEFAULT_VIDEO_CONVERSION_OPTIONS });
    setMediaInspection(null);
    setSourceStructuredInspection(null);
    setSourceImageInspection(null);
    setSourcePackageInspection(null);
    setSourceInspectionStatus("idle");
    setSourceInspectionError(null);
    setMetrics(null);
    setWarnings([]);
    setError(null);
    setPhase("Ready");
    setOpfsName(null);
    setOpfsNames([]);
    setCompletedBatchOutputNames([]);
    setBatchCompleted(0);
    setJobState("idle");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const chooseOutput = (id: string) => {
    if (jobState === "running") return;
    resetSelectedDestination();
    setReviewIndex(null);
    setRequestedRoute({ id, automatic: true });
    setAudioOptions({ ...DEFAULT_AUDIO_CONVERSION_OPTIONS });
    setVideoOptions({ ...DEFAULT_VIDEO_CONVERSION_OPTIONS });
    setJobState("idle");
    setPhase("Ready");
    setMetrics(null);
    setWarnings([]);
    setError(null);
    setOpfsName(null);
    setOpfsNames([]);
    setCompletedBatchOutputNames([]);
    setBatchCompleted(0);
  };

  const mediaProfile =
    selectedProfile?.engine === "ffmpeg-remux" ||
    selectedProfile?.engine === "ffmpeg-audio" ||
    selectedProfile?.engine === "ffmpeg-video";
  const { percent: progress, estimatedRemainingMs, saving, committing, saveBytesPerSecond } = describeJobProgress({
    metrics, state: jobState, kind: mediaProfile ? "media" : isTimedTextJob && profileId !== MKV_SUBRIP_ID ? "unknown" : "bytes",
    sourceBytes: file?.size, savedFiles: batchCompleted, totalFiles: batchFiles.length,
  });
  const progressText = progress === null
    ? jobState === "running" ? "In progress" : "Unavailable"
    : `${progress.toFixed(progress < 10 ? 1 : 0)}%`;
  const activelySaving = saving && jobState === "running";
  const totalInputBytes = batchFiles.reduce(
    (total, candidate) => total + candidate.size,
    0,
  );
  const readBytes = mediaProfile ? metrics?.mediaReadBytes ?? 0 : metrics?.inputBytes ?? 0;
  const throughput =
    metrics && metrics.elapsedMs > 0
      ? readBytes / (metrics.elapsedMs / 1000)
      : 0;
  const inputMimeType = formatById(inputFormat)?.mimeTypes[0];
  const missingCapabilities: string[] = [];
  if (capabilities) {
    if (!capabilities.secure) missingCapabilities.push("a secure HTTPS or localhost context");
    if (!capabilities.workers) {
      missingCapabilities.push("the Web Worker API");
    } else if (workerFailed) {
      missingCapabilities.push("a conversion worker that starts successfully");
    }
    for (const requirement of selectedProfile?.browserRequirements ?? []) {
      if (testMode && requirement === "File System Access") continue;
      if (!browserRequirementSatisfied(requirement, capabilities, inputMimeType)) {
        missingCapabilities.push(requirement);
      }
    }
    if (mediaProfile && !capabilities.wasmSimd) {
      missingCapabilities.push("WebAssembly SIMD required by the media core");
    }
    if (!testMode && batchFiles.length > 1 && !capabilities.directoryAccess) {
      missingCapabilities.push("the destination-folder picker API");
    }
    if (testMode && !capabilities.opfs) {
      missingCapabilities.push("functional Origin Private File System test storage");
    }
  }
  const uniqueMissingCapabilities = [...new Set(missingCapabilities)];
  const onDemand = workerStandby && jobState !== "running" && !workerFailed;
  const featureReady = Boolean(capabilities && (workerReady || onDemand) && uniqueMissingCapabilities.length === 0);
  const workerStarting = Boolean(capabilities?.workers && !workerReady && !workerFailed && !onDemand);

  const capabilityItems: [string, boolean][] = capabilities
    ? [
        ["Private context", capabilities.secure],
        [
          "Direct-save picker API",
          batchFiles.length > 1
            ? capabilities.directoryAccess
            : capabilities.fileSystemAccess,
        ],
        [onDemand ? "Conversion worker starts on demand" : "Conversion worker running", capabilities.workers && (workerReady || onDemand)],
        ["Wasm core validated", capabilities.wasm],
        ...(mediaProfile
          ? ([["Wasm SIMD validated", capabilities.wasmSimd]] as [string, boolean][])
          : []),
        ["Shared buffers", capabilities.sharedArrayBuffer],
        ...(selectedProfile?.browserRequirements.includes("ImageDecoder")
          ? ([
              [
                `Image decoder: ${inputMimeType ?? "selected input"}`,
                inputMimeType
                  ? capabilities.imageDecoderTypes[inputMimeType] === true
                  : capabilities.imageDecoder,
              ],
            ] as [string, boolean][])
          : []),
        ["Offscreen canvas functional", capabilities.offscreenCanvas],
        ["OPFS opened", capabilities.opfs],
        ["Storage quota measured", capabilities.storageEstimate],
        ["Cross-origin isolated", capabilities.crossOriginIsolated],
        ["Web Crypto digest functional", capabilities.webCrypto],
        [
          "WebCodecs config (optional)",
          capabilities.webCodecsVideo || capabilities.webCodecsAudio,
        ],
      ]
    : [];

  const publishedFormatsSection = <PublishedFormatsCatalogue />;

  return (
    <main>
      <header className="site-header">
        <a className="brand" href="#top" aria-label="Within home">
          <span className="brand-mark" aria-hidden="true">
            W
          </span>
          <span>Within</span>
        </a>
        <nav aria-label="Page sections">
          <a href="#converter">Convert</a>
          <a href="#proof">How it stays private</a>
          <a href="#formats">Verified formats</a>
        </nav>
        <div className="privacy-chip">
          <span className="pulse-dot" aria-hidden="true" />
          Local only
        </div>
      </header>

      <section className="hero" id="top">
        <div className="hero-copy">
          <p className="eyebrow">Private by architecture, not by promise</p>
          <h1>
            Big files.
            <br />
            <em>Small memory.</em>
          </h1>
          <p className="hero-lede">
            Convert directly from your file to the destination you choose.
            Nothing is uploaded, and no full-size copy waits in browser memory.
          </p>
          <div className="hero-notes" aria-label="Core guarantees">
            <span>0 bytes uploaded</span>
            <span>1 write in flight</span>
            <span>Bounded write cap</span>
          </div>
        </div>

        <section className="converter-card" id="converter" aria-labelledby="convert-title">
          <div className="card-heading">
            <div>
              <p className="step-label">01 / Choose a file</p>
              <h2 id="convert-title">Convert on this device</h2>
            </div>
            <span className={`readiness ${featureReady ? "ready" : "limited"}`}>
              {featureReady ? "Ready" : workerStarting ? "Starting worker" : "Check browser"}
            </span>
          </div>

          {capabilities && selectedProfile && uniqueMissingCapabilities.length ? (
            <div className="conversion-plan-blocker" role="alert" data-testid="capability-blocker">
              <strong>This profile cannot run with the capabilities verified in this browser.</strong>
              <ul>
                {uniqueMissingCapabilities.map((missing) => (
                  <li key={missing}>{missing}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <div
            className={`drop-zone ${dragging ? "dragging" : ""} ${file ? "has-file" : ""}`}
            onDragEnter={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <input
              ref={fileInputRef}
              data-testid="file-input"
              id="file-input"
              type="file"
              multiple
              onChange={onFileInput}
              disabled={jobState === "running"}
            />
            {file ? (
              <div className="selected-file">
                <div className="file-glyph" aria-hidden="true">
                  {batchFiles.length > 1
                    ? "BATCH"
                    : file.name.split(".").pop()?.slice(0, 4).toUpperCase() ||
                      "FILE"}
                </div>
                <div className="file-copy">
                  <strong>
                    {file.name}
                    {batchFiles.length > 1
                      ? ` + ${batchFiles.length - 1} more`
                      : ""}
                  </strong>
                  <span>
                    {formatById(inputFormat)?.label ?? "Unknown format"} ·{" "}
                    {formatBytes(
                      batchFiles.length > 1 ? totalInputBytes : file.size,
                    )}
                  </span>
                </div>
                <button
                  className="text-button"
                  type="button"
                  onClick={clearFile}
                  disabled={jobState === "running"}
                >
                  Remove
                </button>
              </div>
            ) : (
              <label htmlFor="file-input">
                <span className="plus" aria-hidden="true">
                  +
                </span>
                <strong>Drop files here</strong>
                <span>or choose one or more matching files from your device</span>
              </label>
            )}
          </div>

          {file ? (
            <details className="source-inspection" data-testid="source-inspection">
              <summary>Source inspection</summary>
              <dl>
                <div>
                  <dt>Detected format</dt>
                  <dd>{formatById(inputFormat)?.label ?? "Unknown"}</dd>
                </div>
                <div>
                  <dt>Category</dt>
                  <dd>{formatById(inputFormat)?.category ?? "Unknown"}</dd>
                </div>
                <div>
                  <dt>Browser MIME</dt>
                  <dd>{file.type || "Not provided"}</dd>
                </div>
                <div>
                  <dt>Files</dt>
                  <dd>{batchFiles.length}</dd>
                </div>
                <div>
                  <dt>Exact input bytes</dt>
                  <dd>{totalInputBytes.toLocaleString("en-US")}</dd>
                </div>
                <div>
                  <dt>Last modified</dt>
                  <dd>
                    {batchFiles.length === 1
                      ? new Date(file.lastModified).toLocaleString()
                      : "Varies by file"}
                  </dd>
                </div>
                {sourceMediaInspection ? (
                  <>
                    <div>
                      <dt>Container</dt>
                      <dd>{sourceMediaInspection.container}</dd>
                    </div>
                    <div>
                      <dt>Primary codec</dt>
                      <dd>{sourceMediaInspection.codec}</dd>
                    </div>
                    <div>
                      <dt>Duration</dt>
                      <dd>
                        {sourceMediaInspection.durationSeconds
                          ? formatMediaDuration(
                              sourceMediaInspection.durationSeconds,
                            )
                          : "Unavailable"}
                      </dd>
                    </div>
                    <div>
                      <dt>Primary bitrate</dt>
                      <dd>
                        {sourceMediaInspection.bitrateBps
                          ? formatBitrate(sourceMediaInspection.bitrateBps)
                          : "Unavailable"}
                      </dd>
                    </div>
                    {sourceMediaInspection.mediaType === "audio" ? (
                      <>
                        <div>
                          <dt>Sample rate</dt>
                          <dd>
                            {sourceMediaInspection.sampleRateHz
                              ? `${sourceMediaInspection.sampleRateHz.toLocaleString("en-US")} Hz`
                              : "Unavailable"}
                          </dd>
                        </div>
                        <div>
                          <dt>Channel layout</dt>
                          <dd>{sourceMediaInspection.channelLayout ?? "Unavailable"}</dd>
                        </div>
                        <div>
                          <dt>Bit depth</dt>
                          <dd>
                            {sourceMediaInspection.bitsPerSample
                              ? `${sourceMediaInspection.bitsPerSample}-bit`
                              : "Not declared"}
                          </dd>
                        </div>
                      </>
                    ) : (
                      <>
                        <div>
                          <dt>Resolution</dt>
                          <dd>
                            {sourceMediaInspection.width && sourceMediaInspection.height
                              ? `${sourceMediaInspection.width}×${sourceMediaInspection.height}`
                              : "Unavailable"}
                          </dd>
                        </div>
                        <div>
                          <dt>Frame rate</dt>
                          <dd>
                            {sourceMediaInspection.frameRate
                              ? `${sourceMediaInspection.frameRate.toFixed(2)} fps`
                              : "Unavailable"}
                          </dd>
                        </div>
                      </>
                    )}
                    {sourceMediaInspection.streams ? (
                      <>
                        <div>
                          <dt>Stream count</dt>
                          <dd>{sourceMediaInspection.streams.length}</dd>
                        </div>
                        {sourceMediaInspection.streams.map((stream, index) => (
                          <div key={`${stream.mediaType}-${index}`}>
                            <dt>
                              Stream {index + 1} ({
                                stream.mediaType === "video"
                                  ? "Video"
                                  : stream.mediaType === "audio"
                                    ? "Audio"
                                    : "Subtitle"
                              })
                            </dt>
                            <dd>{describeSourceStream(stream)}</dd>
                          </div>
                        ))}
                      </>
                    ) : null}
                    <div>
                      <dt>Metadata signals</dt>
                      <dd>
                        {sourceMediaInspection.metadataSignals.length
                          ? sourceMediaInspection.metadataSignals.join(", ")
                          : "None found in bounded scan"}
                      </dd>
                    </div>
                    {sourceMediaInspection.matroskaAttachments?.map((item, index) => (
                      <div key={index} data-testid={`media-attachment-${index}`}>
                        <dt>Attachment {index + 1}</dt>
                        <dd>{item.kind} (declared) · {item.bytes.toLocaleString("en-US")} bytes</dd>
                      </div>
                    ))}
                    <div>
                      <dt>Inspection read</dt>
                      <dd>
                        {sourceMediaInspection.inspectedBytes.toLocaleString(
                          "en-US",
                        )}{" "}
                        bytes (max{" "}
                        {sourceMediaInspection.maximumInspectionBytes.toLocaleString(
                          "en-US",
                        )})
                      </dd>
                    </div>
                  </>
                ) : null}
                {sourceStructuredInspection ? (
                  <>
                    <div>
                      <dt>Detected structure</dt>
                      <dd>{sourceStructuredInspection.structure}</dd>
                    </div>
                    <div>
                      <dt>Text encoding</dt>
                      <dd>UTF-8</dd>
                    </div>
                    {sourceStructuredInspection.facts.map((fact) => (
                      <div key={fact.label}>
                        <dt>{fact.label}</dt>
                        <dd>{fact.value}</dd>
                      </div>
                    ))}
                    <div>
                      <dt>Inspection read</dt>
                      <dd>
                        {sourceStructuredInspection.inspectedBytes.toLocaleString(
                          "en-US",
                        )}{" "}
                        bytes (max{" "}
                        {sourceStructuredInspection.maximumInspectionBytes.toLocaleString(
                          "en-US",
                        )})
                      </dd>
                    </div>
                  </>
                ) : null}
                {sourceImageInspection ? (
                  <>
                    <div>
                      <dt>Detected structure</dt>
                      <dd>{sourceImageInspection.format} image header</dd>
                    </div>
                    <div>
                      <dt>Dimensions</dt>
                      <dd>
                        {sourceImageInspection.width.toLocaleString("en-US")}×
                        {sourceImageInspection.height.toLocaleString("en-US")}
                      </dd>
                    </div>
                    <div>
                      <dt>Color model</dt>
                      <dd>{sourceImageInspection.colorModel}</dd>
                    </div>
                    <div>
                      <dt>Bit depth</dt>
                      <dd>
                        {sourceImageInspection.bitDepth
                          ? `${sourceImageInspection.bitDepth}-bit`
                          : "Validated during conversion"}
                      </dd>
                    </div>
                    <div>
                      <dt>Animation</dt>
                      <dd>{sourceImageInspection.animation}</dd>
                    </div>
                    <div>
                      <dt>Metadata signals</dt>
                      <dd>
                        {sourceImageInspection.metadataSignals.length
                          ? sourceImageInspection.metadataSignals.join(", ")
                          : "None found in bounded scan"}
                      </dd>
                    </div>
                    <div>
                      <dt>Inspection read</dt>
                      <dd>
                        {sourceImageInspection.inspectedBytes.toLocaleString(
                          "en-US",
                        )}{" "}
                        bytes (max{" "}
                        {sourceImageInspection.maximumInspectionBytes.toLocaleString(
                          "en-US",
                        )})
                      </dd>
                    </div>
                  </>
                ) : null}
                {sourcePackageInspection ? (
                  <>
                    <div>
                      <dt>Detected structure</dt>
                      <dd>{sourcePackageInspection.structure}</dd>
                    </div>
                    {sourcePackageInspection.facts.map((fact) => (
                      <div key={fact.label}>
                        <dt>{fact.label}</dt>
                        <dd>{fact.value}</dd>
                      </div>
                    ))}
                    <div>
                      <dt>Inspection read</dt>
                      <dd>
                        {sourcePackageInspection.inspectedBytes.toLocaleString(
                          "en-US",
                        )}{" "}
                        bytes (max{" "}
                        {sourcePackageInspection.maximumInspectionBytes.toLocaleString(
                          "en-US",
                        )})
                      </dd>
                    </div>
                  </>
                ) : null}
              </dl>
              <div data-testid="media-inspection-status">
                {sourceInspectionStatus === "inspecting" ? (
                  <p>Reading a bounded local header slice…</p>
                ) : sourceInspectionStatus === "error" ? (
                  <p>{sourceInspectionError}</p>
                ) : sourceMediaInspection ? (
                  <>
                    {sourceMediaInspection.notes.map((note) => (
                      <p key={note}>{note}</p>
                    ))}
                    <p>
                      These stream facts came from bounded local header reads for
                      {` ${file.name}`}; no media payload was uploaded or decoded.
                    </p>
                  </>
                ) : sourceStructuredInspection ? (
                  <>
                    {sourceStructuredInspection.notes.map((note) => (
                      <p key={note}>{note}</p>
                    ))}
                    <p>
                      These structural facts came from a bounded local UTF-8
                      read; source text was not displayed, retained, or uploaded.
                    </p>
                  </>
                ) : sourceImageInspection ? (
                  <>
                    {sourceImageInspection.notes.map((note) => (
                      <p key={note}>{note}</p>
                    ))}
                    <p>
                      These image facts came from a bounded local header read;
                      pixel data was not decoded, displayed, retained, or uploaded.
                    </p>
                  </>
                ) : sourcePackageInspection ? (
                  <>
                    {sourcePackageInspection.notes.map((note) => (
                      <p key={note}>{note}</p>
                    ))}
                    <p>
                      These package facts came from bounded local archive-metadata
                      reads; embedded filenames and file contents were not
                      displayed, retained, or uploaded.
                    </p>
                  </>
                ) : (
                  <p>
                    Detailed pre-conversion parsing is not yet implemented for this
                    format. The destination limitations below, when present,
                    describe planned exclusions. The selected worker validates
                    the file locally during conversion and reports unsupported
                    or unsafe input as an error.
                  </p>
                )}
              </div>
            </details>
          ) : null}

          {error && !file ? (
            <ConversionError message={error} />
          ) : null}

          {file && hevcPicker && profiles.some(p => p.id === HEVC_MP4_ID) ? (
            <div className="honesty-note" role="status" data-testid="private-hevc-picker">
              <strong>Private HEVC to MP4 check</strong>
              <span>Select HEVC stream copy explicitly. Long saves exceeded the 250 MiB memory limit in Chrome.</span>
            </div>
          ) : file && mkvPicker && inputFormat === "mkv" ? (
            <div className="honesty-note" role="status" data-testid="private-mkv-picker">
              <strong>Private MKV to MP4 check</strong>
              <span>Choose the corrected writer explicitly. HEVC to MP4 copy is still on hold.</span>
            </div>
          ) : file && !testMode && !avcMp4Eligible ? temporarilyWithheldProfiles.map(profile => (
            <div key={profile.id} className="honesty-note" role="status"
              data-testid="withheld-profile-notice" data-profile-id={profile.id}>
              <strong>{profile.publicationHold!.title}</strong>
              <span>{profile.publicationHold!.reason}</span>
            </div>
          )) : null}
          {file && avcMp4Limit && !movProblem ? (
            <p className="warning" role="status" data-testid="mkv-avc-mp4-limit">{avcMp4Limit}</p>
          ) : null}
          {profileId === AVC_MP4_ID && batchFiles.some(f => f.size > AVC_MP4_LARGE_THRESHOLD) ? (
            <p role="status" data-testid="mkv-avc-large-copy">
              Large MP4 copy keeps H.264 video and AAC audio without re-encoding. Allow space for an output about the size of the input.
              Chrome background services can push longer saves over the tested memory budget.
            </p>
          ) : null}
          {file && movProblem ? (
            <p className="warning" role="status" data-testid="mkv-mov-unavailable">{movProblem}</p>
          ) : null}
          {file && webmCopyProblem ? (
            <p className="warning" role="status" data-testid="mkv-webm-size-limit">{webmCopyProblem}</p>
          ) : null}
          {file && avcSizeProblem ? (
            <p className="warning" role="status" data-testid="avc-webm-size-limit">{avcSizeProblem}</p>
          ) : null}
          {file && transportSizeProblem ? (
            <p className="warning" role="status" data-testid="mkv-transport-size-limit">{transportSizeProblem}</p>
          ) : null}
          {file && hevcSizeProblem ? (
            <p className="warning" role="status" data-testid="mkv-hevc-size-limit">{hevcSizeProblem}</p>
          ) : null}
          {file && ivfLimit ? (
            <p className="warning" role="status" data-testid="mp4-ivf-limit">{ivfLimit}</p>
          ) : null}
          {subripTooLarge ? (
            <p className="warning" role="status">SRT subtitle extraction is limited to one MKV up to 2,958,573,265 bytes.</p>
          ) : null}

          {file && svgRasterizationWithheld ? (
            <div className="honesty-note" role="status" data-testid="svg-qualification-notice">
              <strong>SVG-to-PNG is temporarily unavailable.</strong>
              <span>
                Its source-built renderer has not passed the full fidelity, memory,
                and recovery checks. Lossless compression of the original file is
                still available; it does not rasterize the image.
              </span>
            </div>
          ) : null}

          {file && profiles.length === 0 ? (
            <div className="honesty-note" role="status">
              <strong>This format is not publicly enabled yet.</strong>
              <span>
                Its engine remains hidden until real output and memory tests pass.
                Renaming the extension is never offered as a fallback.
              </span>
            </div>
          ) : null}

          {file && profiles.length > 0 ? (
            <>
              <div className="control-grid">
                <label>
                  <span>Convert to</span>
                  <select
                    data-testid="format-select"
                    value={profileId ?? ""}
                    onChange={(event) => chooseOutput(event.target.value)}
                    disabled={jobState === "running"}
                  >
                    {!profileId ? <option value="" disabled>Choose a destination</option> : null}
                    {profiles.map((profile) => (
                      <option key={profile.id} value={profile.id}>
                        {isVideoFlac(profile.id) ? "Matroska · keep video, convert AAC to FLAC (private)" :
                          profile.id === "mp4-to-ivf" ? MP4_IVF_LABEL :
                          formatById(profile.output)?.label ?? profile.output}
                        {timedTextPicker && isTimedTextQualification(profile.id) ? " (local qualification)" : ""}
                        {mkvPicker && profile.id === CORRECTED_DIRECT_MKV_PROFILE ? " (private corrected writer)" : ""}
                        {profile.id === AVC_MP4_ID ? " (H.264 + AAC stream copy)" : ""}
                        {profile.id === HEVC_MP4_ID ? " (private HEVC + AAC stream copy)" : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="route-panel">
                  <span>Processing route</span>
                  <strong>
                    {!selectedProfile ? "Awaiting selection" : selectedProfile.route === "stream"
                      ? "Bounded stream"
                      : selectedProfile?.route === "stream-copy"
                        ? batchPlan?.trimChanges || mediaConversionPlan?.streams.some(s => s.dropsAudioTrim)
                          ? "Packet copy · audio trim changes"
                          : "Lossless stream copy"
                        : "Decode + re-encode"}
                  </strong>
                </div>
              </div>

              {audioEncodingOptionsEnabled && selectedAudioCodec ? (
                <fieldset className="encoding-options" disabled={jobState === "running"}>
                  <legend>Audio encoding options</legend>
                  <p>
                    Automatic retains the fastest certified profile. Codec and
                    compression choices move to a genuinely tested destination;
                    custom values are applied by the native encoder.
                  </p>
                  <div className="encoding-options-grid">
                    <label>
                      <span>Codec</span>
                      <select
                        data-testid="audio-codec-select"
                        value={audioOptions.codec}
                        onChange={(event) => {
                          const codec = event.target.value as AudioConversionOptions["codec"];
                          const effectiveCodec =
                            codec === "automatic" ? selectedAudioCodec : codec;
                          setAudioOptions((current) =>
                            normalizeAudioConversionOptionsForCodec(
                              { ...current, codec, compression: "automatic" },
                              effectiveCodec,
                            ),
                          );
                          if (codec === "automatic") return;
                          const replacement = selectableAudioProfiles.find(
                            (profile) => audioCodecForProfile(profile) === codec,
                          );
                          if (replacement) {
                            if (replacement.id !== profileId) resetSelectedDestination();
                            setRequestedRoute({ id: replacement.id, automatic: false });
                          }
                        }}
                      >
                        <option value="automatic">
                          Automatic ({selectedAudioCodec.toUpperCase()})
                        </option>
                        {[...new Set(
                          selectableAudioProfiles
                            .map((profile) => audioCodecForProfile(profile))
                            .filter((codec): codec is NonNullable<typeof codec> => codec !== null),
                        )].map((codec) => (
                          <option key={codec} value={codec}>
                            {codec === "pcm" ? "PCM" : codec.toUpperCase()}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>Compression</span>
                      <select
                        data-testid="audio-compression-select"
                        value={audioOptions.compression}
                        onChange={(event) => {
                          const compression = event.target.value as AudioConversionOptions["compression"];
                          const replacement =
                            compression === "automatic"
                              ? null
                              : selectableAudioProfiles.find((profile) => {
                                  const codec = audioCodecForProfile(profile);
                                  return codec && audioCompressionForCodec(codec) === compression;
                                });
                          const replacementCodec = audioCodecForProfile(
                            replacement ?? null,
                          );
                          setAudioOptions((current) =>
                            normalizeAudioConversionOptionsForCodec(
                              {
                                ...current,
                                codec: "automatic",
                                compression,
                              },
                              replacementCodec ?? selectedAudioCodec,
                            ),
                          );
                          if (replacement) {
                            if (replacement.id !== profileId) resetSelectedDestination();
                            setRequestedRoute({ id: replacement.id, automatic: false });
                          }
                        }}
                      >
                        <option value="automatic">
                          Automatic ({audioCompressionForCodec(selectedAudioCodec)})
                        </option>
                        {selectableAudioProfiles.some((profile) => {
                          const codec = audioCodecForProfile(profile);
                          return codec && audioCompressionForCodec(codec) === "lossy";
                        }) ? <option value="lossy">Lossy</option> : null}
                        {selectableAudioProfiles.some((profile) => {
                          const codec = audioCodecForProfile(profile);
                          return codec && audioCompressionForCodec(codec) === "lossless";
                        }) ? <option value="lossless">Lossless</option> : null}
                      </select>
                    </label>
                    <label>
                      <span>Bitrate</span>
                      <select
                        data-testid="audio-bitrate-select"
                        value={audioOptions.bitRateBps}
                        onChange={(event) =>
                          setAudioOptions((current) => ({
                            ...current,
                            bitRateBps: Number(event.target.value) as AudioConversionOptions["bitRateBps"],
                          }))
                        }
                      >
                        <option value={0}>Automatic</option>
                        {(selectedAudioCodec === "mp3" ||
                        selectedAudioCodec === "aac" ||
                        selectedAudioCodec === "opus" ||
                        selectedAudioCodec === "wma"
                          ? MP3_BIT_RATES_BPS
                          : []).map((value) => (
                          <option key={value} value={value}>
                            {value / 1_000} kb/s
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>Sample rate</span>
                      <select
                        data-testid="audio-sample-rate-select"
                        value={audioOptions.sampleRateHz}
                        onChange={(event) =>
                          setAudioOptions((current) => ({
                            ...current,
                            sampleRateHz: Number(event.target.value) as AudioConversionOptions["sampleRateHz"],
                          }))
                        }
                      >
                        <option value={0}>Automatic</option>
                        {audioSampleRatesForCodec(selectedAudioCodec).map((value) => (
                          <option key={value} value={value}>
                            {value.toLocaleString("en-US")} Hz
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>Channels</span>
                      <select
                        data-testid="audio-channels-select"
                        value={audioOptions.channels}
                        onChange={(event) =>
                          setAudioOptions((current) => ({
                            ...current,
                            channels: Number(event.target.value) as AudioConversionOptions["channels"],
                          }))
                        }
                      >
                        <option value={0}>Automatic</option>
                        {selectedAudioCodec !== "amr" ? (
                          <>
                            <option value={1}>Mono</option>
                            <option value={2}>Stereo</option>
                          </>
                        ) : null}
                      </select>
                    </label>
                    <label>
                      <span>Quality policy</span>
                      <select
                        data-testid="audio-quality-select"
                        value={audioOptions.quality}
                        onChange={(event) =>
                          setAudioOptions((current) => ({
                            ...current,
                            quality: event.target.value as AudioConversionOptions["quality"],
                          }))
                        }
                      >
                        {AUDIO_QUALITIES.map((quality) => (
                          <option
                            key={quality}
                            value={quality}
                            disabled={
                              quality !== "automatic" &&
                              !["mp3", "aac", "opus", "vorbis", "wma"].includes(
                                selectedAudioCodec,
                              )
                            }
                          >
                            {quality === "automatic"
                              ? automaticVorbisQualityNotice(selectedProfile?.id, "automatic")
                                ? "Automatic (Vorbis quality 7)"
                                : "Automatic (fastest certified)"
                              : quality === "smaller"
                                ? "Smaller file"
                                : quality === "balanced"
                                  ? "Balanced"
                                  : "Higher quality"}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {automaticVorbisQualityNotice(selectedProfile?.id, audioOptions.quality) ? (
                    <p data-testid="audio-automatic-quality-notice" role="status">
                      {automaticVorbisQualityNotice(selectedProfile?.id, audioOptions.quality)}
                    </p>
                  ) : null}
                </fieldset>
              ) : null}

              {videoEncodingOptionsEnabled ? (
                <fieldset
                  data-testid="video-encoding-options"
                  className="encoding-options"
                  disabled={jobState === "running"}
                >
                  <legend>Video encoding options</legend>
                  <p>
                    {privateMpeg2Options
                      ? "Qualification-only controls: automatic retains the current private MPEG-2 policy; broader memory and fidelity gates remain open."
                      : "Automatic retains the fastest certified profile."} Width and
                    frame rate are no-upscale caps; the encoder never invents
                    resolution or frames above the source.
                  </p>
                  <div className="encoding-options-grid">
                    <label>
                      <span>Codec</span>
                      <select
                        data-testid="video-codec-select"
                        disabled={privateMpeg2Options}
                        value={videoOptions.codec}
                        onChange={(event) => {
                          const codec =
                            event.target.value as VideoConversionOptions["codec"];
                          setVideoOptions((current) => ({
                            ...current,
                            codec,
                          }));
                          if (selectedProfile && codec === "vp9") {
                            const vp9Id = selectedProfile.id.endsWith("-vp9")
                              ? selectedProfile.id
                              : `${selectedProfile.id}-vp9`;
                            if (
                              conversionProfiles.some(
                                (profile) => profile.id === vp9Id,
                              )
                            ) {
                              if (vp9Id !== profileId) resetSelectedDestination();
                              setRequestedRoute({ id: vp9Id, automatic: false });
                            }
                          } else if (
                            selectedProfile &&
                            codec === "vp8" &&
                            selectedProfile.id.endsWith("-vp9")
                          ) {
                            resetSelectedDestination();
                            setRequestedRoute({ id: selectedProfile.id.slice(0, -4), automatic: false });
                          }
                        }}
                      >
                        <option value="automatic">
                          {privateMpeg2Options ? "MPEG-2 (fixed)" : `Automatic (${selectedProfile?.output === "webm-vp9"
                            ? "VP9"
                            : selectedProfile?.output === "webm"
                              ? "VP8"
                              : selectedProfile?.output === "ogv"
                                ? "Theora"
                              : "MPEG-4 Part 2"})`}
                        </option>
                        {privateMpeg2Options ? null : selectedProfile?.output === "ogv" ? (
                          <option value="theora">Theora</option>
                        ) : selectedProfile?.output === "webm" ||
                          selectedProfile?.output === "webm-vp9" ? (
                          <>
                            <option value="vp8">VP8</option>
                            <option value="vp9">VP9</option>
                          </>
                        ) : (
                          <option value="mpeg4">MPEG-4 Part 2</option>
                        )}
                      </select>
                    </label>
                    <label>
                      <span>Maximum width</span>
                      <select
                        data-testid="video-width-select"
                        value={videoOptions.maxWidth}
                        onChange={(event) =>
                          setVideoOptions((current) => ({
                            ...current,
                            maxWidth: Number(event.target.value) as VideoConversionOptions["maxWidth"],
                          }))
                        }
                      >
                        <option value={0}>Automatic</option>
                        {VIDEO_MAX_WIDTHS.map((value) => (
                          <option key={value} value={value}>
                            {value}px cap
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>Bitrate</span>
                      <select
                        data-testid="video-bitrate-select"
                        value={videoOptions.bitRateBps}
                        disabled={selectedProfile?.output === "ogv"}
                        onChange={(event) =>
                          setVideoOptions((current) => ({
                            ...current,
                            bitRateBps: Number(event.target.value) as VideoConversionOptions["bitRateBps"],
                          }))
                        }
                      >
                        <option value={0}>
                          {selectedProfile?.output === "ogv"
                            ? "Quality-based VBR"
                            : "Automatic"}
                        </option>
                        {selectedProfile?.output !== "ogv"
                          ? VIDEO_BIT_RATES_BPS.map((value) => (
                              <option key={value} value={value}>
                                {value / 1_000} kb/s
                              </option>
                            ))
                          : null}
                      </select>
                    </label>
                    <label>
                      <span>Maximum frame rate</span>
                      <select
                        data-testid="video-frame-rate-select"
                        value={videoOptions.frameRateFps}
                        onChange={(event) =>
                          setVideoOptions((current) => ({
                            ...current,
                            frameRateFps: Number(event.target.value) as VideoConversionOptions["frameRateFps"],
                          }))
                        }
                      >
                        <option value={0}>Automatic</option>
                        {VIDEO_FRAME_RATES_FPS.map((value) => (
                          <option key={value} value={value}>
                            {value} fps cap
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>Quality policy</span>
                      <select
                        data-testid="video-quality-select"
                        value={videoOptions.quality}
                        onChange={(event) =>
                          setVideoOptions((current) => ({
                            ...current,
                            quality: event.target.value as VideoConversionOptions["quality"],
                          }))
                        }
                      >
                        <option value="automatic">{privateMpeg2Options ? "Automatic" : "Automatic (fastest certified)"}</option>
                        <option value="smaller">Smaller file</option>
                        <option value="balanced">Balanced</option>
                        <option value="higher">{privateMpeg2Options ? "Higher quality" : "Higher visual quality"}</option>
                      </select>
                    </label>
                  </div>
                </fieldset>
              ) : null}

              {isTimedTextJob ? (
                <fieldset className="conversion-plan">
                  <legend>{inputFormat === "mkv" ? "Matroska SubRip track" : "MPEG-4 Timed Text track"}</legend>
                  {inputFormat === "mkv" ? <p>This saves subtitles only. Video, audio, other tracks and attachments stay in the original file.</p> : null}
                  {batchFiles.length !== 1 ? <p>Choose one source file for subtitle extraction.</p>
                    : sourceInspectionStatus === "inspecting" ? <p>Inspecting subtitle tracks…</p>
                    : timedTextChoices.length ? (
                      <label>
                        <span>Track to extract</span>
                        <select data-testid="timed-text-track-select" value={selectedTimedTextTrackId ?? ""}
                          disabled={jobState === "running"}
                          onChange={event => setTimedTextSelection(file && event.target.value
                            ? { file, id: Number(event.target.value) } : null)}>
                          <option value="">Choose a track</option>
                          {timedTextChoices.map(choice => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
                        </select>
                      </label>
                    ) : <p>No selectable {inputFormat === "mkv" ? "SubRip" : "MPEG-4 Timed Text"} track was found in the bounded source scan.</p>}
                </fieldset>
              ) : null}

              {mediaBatch && sourceInspectionStatus === "inspecting" ? (
                <p role="status" data-testid="media-batch-progress">
                  Checking media headers: {checkedFiles} of {batchFiles.length} files.
                </p>
              ) : mediaBatch && sourceInspectionStatus === "error" ? (
                <p className="warning" role="alert" data-testid="media-batch-error">
                  {sourceInspectionError} No output was opened. Check this file separately or select another batch.
                </p>
              ) : null}
              {mediaConversionPlan ? (
                <section
                  className="conversion-plan"
                  data-testid="media-conversion-plan"
                  aria-labelledby="media-conversion-plan-heading"
                >
                  <div className="conversion-plan-heading">
                    <strong id="media-conversion-plan-heading">
                      Conversion plan
                    </strong>
                    <span>Based on the bounded source scan</span>
                  </div>
                  {batchPlan ? (
                    <div className="batch-plan" data-testid="media-batch-plan">
                      <p role="status">
                        {batchPlan.plans.length} files checked · {batchPlan.exclusions} with excluded streams
                        {batchPlan.plans.some(p => p.chapters) ? ", chapters or attachments" :
                          batchPlan.plans.some(p => p.attachments?.length) ? " or attachments" : ""}
                        {" · "}{batchPlan.reencoded} with re-encoding
                        {batchPlan.trimChanges ? ` · ${batchPlan.trimChanges} with audio trim changes` : ""}
                        {batchPlan.deferred ? ` · ${batchPlan.deferred} need a compatibility check during conversion` : ""}
                      </p>
                      {batchPlan.rejected ? (
                        <p className="warning" role="alert" data-testid="media-batch-blocked">
                          {batchPlan.rejected} of {batchPlan.plans.length} files incompatible. Review file {batchPlan.firstRejected + 1} or choose another destination. No files will be written.
                        </p>
                      ) : null}
                      <label>
                        Review file
                        <select data-testid="media-batch-review" value={planIndex}
                          onChange={event => setReviewIndex(Number(event.target.value))}>
                          {batchPlan.plans.map((plan, index) => (
                            <option key={index} value={index}>
                              {index + 1}. {batchFiles[index].name}
                              {plan.blockingReasons.length ? " — Incompatible" : ""}
                              {plan.streams.some(s => s.dropsAudioTrim) ? " — Audio trim changes" : ""}
                              {mediaPlanHasAction(plan, "exclude") ? " — Exclusions" : ""}
                              {plan.streams.some(s => s.action === "re-encode") ? " — Re-encode" : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  ) : null}
                  {mediaConversionPlan.blockingReasons.length ? (
                    <div className="conversion-plan-blocker" role="alert">
                      <strong>This fixed profile cannot accept the inspected source.</strong>
                      <ul>
                        {mediaConversionPlan.blockingReasons.map((reason) => (
                          <li key={reason}>{reason}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  <ul>
                    {mediaConversionPlan.streams.map((stream) => (
                      <li
                        key={`${stream.mediaType}-${stream.streamIndex}`}
                        data-testid={`media-plan-stream-${stream.streamIndex}`}
                      >
                        <span
                          className={`plan-action plan-action-${stream.action}`}
                        >
                          {mediaPlanActionLabel(stream.action)}
                        </span>
                        <span>
                          <strong>
                            Stream {stream.streamIndex + 1}: {stream.codec}
                          </strong>
                          {stream.detail}
                          {stream.presentationNotes?.length ? (
                            <small className="plan-presentation-note" data-testid={`media-plan-presentation-${stream.streamIndex}`}>
                              {stream.presentationNotes.join(" ")}
                            </small>
                          ) : null}
                        </span>
                      </li>
                    ))}
                    {mediaConversionPlan.chapters ? (
                      <li data-testid="media-plan-chapters">
                        <span className={`plan-action plan-action-${mediaConversionPlan.chapters.action}`}>
                          {mediaPlanActionLabel(mediaConversionPlan.chapters.action)}
                        </span>
                        <span>
                          <strong>{mediaConversionPlan.chapters.label}</strong>
                          {mediaConversionPlan.chapters.detail}
                        </span>
                      </li>
                    ) : null}
                    {mediaConversionPlan.attachments?.map((item, index) => (
                      <li key={`attachment-${index}`} data-testid={`media-plan-attachment-${index}`}>
                        <span className={`plan-action plan-action-${item.action}`}>
                          {mediaPlanActionLabel(item.action)}
                        </span>
                        <span>
                          <strong>Attachment {index + 1}: {item.kind} (declared) · {formatBytes(item.bytes)}</strong>
                          {item.detail}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p>{mediaConversionPlan.metadataSummary}</p>
                  {m4aAlternative && jobState !== "running" ? (
                    <p>
                      Raw AAC keeps only the first AAC track. M4A can keep all detected AAC tracks and their declared startup trim without re-encoding.
                      <button type="button" className="text-button" data-testid="m4a-copy-alternative"
                        onClick={() => chooseOutput(m4aAlternative.id)}>
                        {batchPlan ? "Switch all files to M4A" : "Switch to M4A"}
                      </button>
                    </p>
                  ) : null}
                  {chapterAlternative && jobState !== "running" ? (
                    <p>
                      MKV can keep compatible chapter markers without re-encoding.
                      <button type="button" className="text-button" data-testid="chapter-copy-alternative"
                        onClick={() => chooseOutput(chapterAlternative.id)}>
                        {batchPlan ? "Switch all files to MKV" : "Switch to MKV"}
                      </button>
                    </p>
                  ) : null}
                  {batchPlan ? (
                    <p>
                      This plan describes file {planIndex + 1}. Header checks cannot detect every error.
                      Each file is validated during conversion; files already saved will remain if a later job fails.
                    </p>
                  ) : null}
                </section>
              ) : null}

              {avcTimingNotice ? (
                <p className="warning" role="status" data-testid="mkv-startup-timing">
                  {avcTimingNotice}{!selectedProfile ? " Choose a destination to review what it keeps." : ""}
                </p>
              ) : !selectedProfile && inputFormat === "mkv" ? (
                <p className="warning" role="status" data-testid="mkv-destination-choice">
                  {sourceInspectionStatus === "inspecting"
                    ? "Checking which destinations can copy your video and audio…"
                    : batchFiles.length > 1
                      ? "Choose a destination for the batch. Tracks can differ between MKV files."
                      : "No automatic copy choice covers the detected tracks and file size. Choose a destination to review its tested size and any streams it would exclude or re-encode."}
                </p>
              ) : null}
              {automaticRouteNotice ? (
                <p
                  className="warning"
                  data-testid="automatic-route-notice"
                  role="status"
                >
                  {automaticRouteNotice}
                </p>
              ) : null}

              {!testMode ? (
                <button
                  className="destination-button"
                  type="button"
                  onClick={chooseDestination}
                  disabled={
                    !selectedProfile ||
                    batchBlocked ||
                    (selectedProfile.id === "mkv-to-mov" && sourceInspectionStatus !== "complete") ||
                    jobState === "running" ||
                    !(batchFiles.length > 1
                      ? capabilities?.directoryAccess
                      : capabilities?.fileSystemAccess)
                  }
                >
                  <span>
                    {batchFiles.length > 1
                      ? destinationDirectoryHandle
                        ? destinationDirectoryHandle.name
                        : "Choose destination folder"
                      : destinationHandle
                        ? destinationHandle.name
                        : "Choose destination file"}
                  </span>
                  <span aria-hidden="true">Browse →</span>
                </button>
              ) : (
                <div className="test-mode-note">
                  Test output uses isolated browser storage
                  {batchFiles.length > 1
                    ? ` for ${batchFiles.length} sequential files.`
                    : "."}
                </div>
              )}

              {selectedProfile ? (
                <div className="profile-evidence">
                  {selectedProfile.automatedTestStatus === "passed" &&
                  selectedProfile.maxTestedBytes != null
                    ? `Recorded Chrome tests: valid output and complete-process-tree memory checks through ${formatBytes(selectedProfile.maxTestedBytes)}. Not a certification of this browser/version or a live memory measurement.`
                    : "Test-only route: not certified for public use; consult the route limitations and retained test evidence."}
                </div>
              ) : null}

              {selectedProfile &&
              (selectedProfile.metadataLimitations.length ||
                selectedProfile.fidelityLimitations.length) ? (
                <details className="limitations">
                  <summary>What this destination cannot preserve</summary>
                  <ul>
                    {[
                      ...selectedProfile.metadataLimitations,
                      ...selectedProfile.fidelityLimitations,
                    ].map((limitation) => (
                      <li key={limitation}>{limitation}</li>
                    ))}
                  </ul>
                </details>
              ) : null}

              {metrics ? (
                <div className="progress-panel" data-testid="conversion-progress" aria-live="polite">
                  <div className="progress-topline">
                    <strong>{phase}</strong>
                    <span>{activelySaving ? committing ? "Finalizing save" : progress === null ? "Saving" : `Saving ${progressText}` : progressText}</span>
                  </div>
                  <div
                    className="progress-track"
                    role="progressbar"
                    aria-label={activelySaving ? "Save progress" : "Conversion progress"}
                    aria-valuenow={progress ?? undefined}
                  >
                    <span style={{ transform: `scaleX(${(progress ?? 0) / 100})` }} />
                  </div>
                  <dl className="live-metrics">
                    <div>
                      <dt>{mediaProfile ? "Read (includes rereads)" : "Read"}</dt>
                      <dd>{formatBytes(readBytes)}</dd>
                    </div>
                    {mediaProfile && metrics.mediaProcessedUs !== undefined && metrics.mediaDurationUs !== undefined ? (
                      <div>
                        <dt>Media time</dt>
                        <dd>{formatDuration(metrics.mediaProcessedUs / 1000)} / {formatDuration(metrics.mediaDurationUs / 1000)}</dd>
                      </div>
                    ) : null}
                    <div>
                      <dt>{activelySaving ? "Copied to destination" : "Written"}</dt>
                      <dd>{formatBytes(activelySaving ? metrics.stagedSave?.copiedBytes ?? 0 : metrics.outputBytes)}</dd>
                    </div>
                    <div>
                      <dt>{activelySaving ? "Save throughput" : "Read throughput"}</dt>
                      <dd>{activelySaving
                        ? saveBytesPerSecond === null ? "Unavailable" : `${formatBytes(saveBytesPerSecond)}/s`
                        : `${formatBytes(throughput)}/s`}</dd>
                    </div>
                    <div>
                      <dt>Elapsed</dt>
                      <dd>{formatDuration(metrics.elapsedMs)}</dd>
                    </div>
                    <div>
                      <dt>{activelySaving ? "Estimated copy remaining" : batchFiles.length > 1 ? "Estimated remaining (current file)" : "Estimated remaining"}</dt>
                      <dd>
                        {jobState === "error" || jobState === "cancelled"
                          ? "Not applicable"
                          : estimatedRemainingMs == null
                          ? "Unavailable"
                          : estimatedRemainingMs > 0 && estimatedRemainingMs < 1000 ? "<1s" : formatDuration(estimatedRemainingMs)}
                      </dd>
                    </div>
                    <div>
                      <dt>Active engine</dt>
                      <dd>{selectedProfile?.engine ?? "Unavailable"}</dd>
                    </div>
                    <div>
                      <dt>Queued</dt>
                      <dd>{formatBytes(metrics.queuedBytes)}</dd>
                    </div>
                    <div>
                      <dt>Peak Wasm</dt>
                      <dd>
                        {metrics.svgMemoryObservation
                          ? metrics.svgMemoryObservation.peakBytes === null
                            ? "Unavailable"
                            : formatBytes(metrics.svgMemoryObservation.peakBytes)
                          : metrics.peakWasmMemoryBytes
                          ? formatBytes(metrics.peakWasmMemoryBytes)
                          : "Not used"}
                        {Boolean(metrics.svgMemoryObservation?.unavailableObservations) && " (incomplete)"}
                      </dd>
                    </div>
                    <div>
                      <dt>Conversion workers</dt>
                      <dd>{metrics.activeWorkerCount ?? "Unavailable"}</dd>
                    </div>
                    <div>
                      <dt>Peak JS heap</dt>
                      <dd>{peakJsHeap == null ? "Unavailable" : formatBytes(peakJsHeap)}</dd>
                    </div>
                    <div>
                      <dt>Incremental private</dt>
                      <dd>Profiler only</dd>
                    </div>
                  </dl>
                </div>
              ) : null}

              {warnings.map((warning) => (
                <p className="warning" key={warning}>
                  {warning}
                </p>
              ))}
              {error ? (
                <ConversionError message={error} />
              ) : null}

              {jobState === "running" ? (
                <button
                  className="convert-button cancel"
                  type="button"
                  onClick={cancelConversion}
                  disabled={metrics?.stagedSave?.phase === "committing"}
                >
                  Cancel safely
                </button>
              ) : (
                <button
                  data-testid="convert-button"
                  className="convert-button"
                  type="button"
                  onClick={startConversion}
                  disabled={
                    !selectedProfile ||
                    batchBlocked ||
                    (isTimedTextJob && (batchFiles.length !== 1 || selectedTimedTextTrackId === undefined)) ||
                    (mediaProfile && sourceInspectionStatus === "inspecting") ||
                    Boolean(mediaConversionPlan?.blockingReasons.length) ||
                    (!testMode &&
                      (batchFiles.length > 1
                        ? !destinationDirectoryHandle
                        : !destinationHandle)) ||
                    !featureReady
                  }
                >
                  {jobState === "complete"
                    ? batchFiles.length > 1
                      ? "Convert batch again"
                      : "Convert again"
                    : batchFiles.length > 1
                      ? `Convert ${batchFiles.length} files`
                      : "Start conversion"}
                  <span aria-hidden="true">↗</span>
                </button>
              )}
            </>
          ) : null}
        </section>
      </section>

      <section className="proof-section" id="proof">
        <div className="section-intro">
          <p className="eyebrow">The privacy proof</p>
          <h2>Your file takes the short route.</h2>
          <p>
            Browser APIs connect a bounded reader to a worker and then directly
            to the destination you approve. The hosting server only supplies the
            app itself.
          </p>
        </div>
        <ol className="data-flow">
          <li>
            <span>1</span>
            <div>
              <strong>Open locally</strong>
              <p>Read small chunks from the original browser File.</p>
            </div>
          </li>
          <li>
            <span>2</span>
            <div>
              <strong>Process off-screen</strong>
              <p>A dedicated worker owns the active engine and its fixed buffers.</p>
            </div>
          </li>
          <li>
            <span>3</span>
            <div>
              <strong>Write with backpressure</strong>
              <p>One awaited write at a time prevents an output queue from growing.</p>
            </div>
          </li>
        </ol>
        <div className="capability-strip">
          {capabilityItems.map(([label, available]) => (
            <span key={label} className={available ? "yes" : "no"}>
              <i aria-hidden="true" />
              {label}
            </span>
          ))}
        </div>
        <div className="storage-card">
          <div>
            <strong>App-owned temporary storage</strong>
            <p data-testid="opfs-private-mode-notice">
              Use a normal browser window for large jobs. Private/Incognito
              browser storage can be RAM-backed and is not qualified for
              large-file temporary storage. Your files still stay on this device.
            </p>
            <p>
              {cleanupMessage} User-selected destination files are never included
              in this cleanup.
            </p>
            <small>
              {storageUsage == null
                ? "Browser storage usage unavailable"
                : `${formatBytes(storageUsage)} used${storageQuota == null ? "" : ` of ${formatBytes(storageQuota)}`}`}
            </small>
          </div>
          <button
            type="button"
            onClick={() => {
              setCleanupMessage("Checking app-owned temporary storage…");
              void clearAppTemporaryStorage()
                .then((result) => setCleanupMessage(describeOpfsSweep(result, false)))
                .catch(() => {
                  setCleanupMessage(
                    "Temporary storage could not be cleared in this browser.",
                  );
                });
            }}
            disabled={jobState === "running" || !capabilities?.opfs}
          >
            Clear temporary storage
          </button>
        </div>
      </section>

      {publishedFormatsSection}

      <footer>
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            W
          </span>
          <span>Within</span>
        </div>
        <p>
          No accounts. No analytics. No file or filename telemetry. No PDFs.{" "}
          <a href="/THIRD_PARTY_NOTICES.txt">Codec notices</a>.
        </p>
        <span className="footer-memory">
          Current page JS heap: {jsHeap == null ? "unavailable" : formatBytes(jsHeap)}
        </span>
      </footer>
    </main>
  );
}
