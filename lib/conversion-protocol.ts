import type {
  AudioConversionOptions,
  VideoConversionOptions,
} from "./media-conversion-options";
import type { VpxCompiledCore } from "./vpx-compiled-core";
import type { Mpeg2CompiledCore } from "./mpeg2-compiled-core";

export interface MkvOutputTransfer {
  strategy: "copy" | "borrow";
  copiedBytes: number;
  borrowedBytes: number;
  /** Unpacked MP4, reused in the converter worker until completion or abort. */
  avcSlot?: { capacityBytes: number; allocations: number; released: boolean };
  /** Private HEVC only. This buffer holds either a partial batch or one pending write. */
  localPackedSlot?: { capacityBytes: number; allocations: number; released: boolean };
  slotWorker?: { sent: number; returned: number; stopped: boolean; slotBytes: number };
  packing?: { callbacks: number; split: number; seeks: number; full: number; tails: number; discardedBytes: number };
  minimumReads?: { calls: number; bytes: number; maxBytes: number; short: number; allocations: number; waitMs: number };
  /** Demand-filled private HEVC input. minimumReads records physical calls, not AVIO deliveries. */
  inputBlock?: { capacityBytes: number; callbacks: number; cachedCallbacks: number; released: boolean };
  pipeline?: { submitted: number; completed: number; completedBytes: number; readsDuringWrite: number; blockedHandoffs: number };
}

export interface ConversionMetrics {
  inputBytes: number;
  outputBytes: number;
  queuedBytes: number;
  peakQueuedBytes: number;
  pendingOperations: number;
  peakPendingOperations: number;
  maxReadChunkBytes: number;
  maxWriteChunkBytes: number;
  elapsedMs: number;
  /** Bytes returned by the native input bridge, including seek rereads. */
  mediaReadBytes?: number;
  /** MPEG-TS or raw ADTS AVIO callbacks vs completed writes to the selected file. */
  transportWrites?: { capacityBytes: number; nativeWrites: number; destinationWrites: number; acknowledgedBytes: number };
  /** Native timeline high-water mark relative to the first usable timestamp. */
  mediaProcessedUs?: number;
  mediaDurationUs?: number;
  /** Final selected-destination copy only; elapsedMs excludes earlier encoding. */
  stagedSave?: { phase: "copying" | "committing"; copiedBytes: number; totalBytes: number; elapsedMs: number };
  /** Actual ccall quality argument, not a native AVCodecContext measurement. */
  audioQualityArgument?: { requested: AudioConversionOptions["quality"]; nativeCode: number; automaticPolicy: "opus-to-vorbis-q7" | null };
  /** Explicit JS input-buffer bookkeeping only, never a substitute for process memory. */
  audioInputTransport?: { strategy: "persistent-byob"; maximumBufferBytes: number; readCalls: number; streamOpens: number; seekReopens: number;
    explicitBufferAllocations: number; explicitAllocatedBufferBytes: number; maximumReadBytes: number; inFlight: number; peakInFlight: number };
  /** Separate raw-video metrics. Count actual AVIO callbacks and destination handoffs. */
  hevcExtraction?: { input: NonNullable<ConversionMetrics["audioInputTransport"]>;
    coalescingBytes: number; nativeWrites: number; destinationWrites: number; acknowledgedBytes: number };
  /** MKV reader ownership milestones, not evidence of garbage collection or OS memory. */
  mkvInputLifecycle?: { opened: number; released: number; releaseFailures: number;
    nativeReadyAt: number | null; nativeSettledAt: number | null; inputFinalizedAt: number | null };
  mkvInputWindow?: { limitBytes: number; maximumBlobSpanBytes: number; boundaryReopens: number; seekReopens: number;
    readCalls: number; maximumReadBytes: number };
  /** Bytes submitted to the actual writer, including overwrites; not OS-copy or memory evidence. */
  mkvOutputTransfer?: MkvOutputTransfer;
  wasmMemoryBytes?: number;
  peakWasmMemoryBytes?: number;
  /** Actual resvg linear-buffer observations. An unobservable maximum is never inferred from a manifest. */
  svgMemoryObservation?: {
    phase: "preparing" | "initialized" | "parsed" | "rasterized" | "encoded" | "released";
    currentBytes: number | null;
    peakBytes: number | null;
    currentPages: number | null;
    peakPages: number | null;
    maximumBytes: null;
    maximumPages: null;
    maximumStatus: "not-observed-from-runtime-binding";
    phaseBytes: Partial<Record<"preparing" | "initialized" | "parsed" | "rasterized" | "encoded" | "released", number | null>>;
    available: boolean;
    observations: number;
    unavailableObservations: number;
  };
  /** Explicit job-owned allocation bookkeeping, not OS memory or a GC observation. */
  svgExecutionResources?: {
    phase: "opened" | "closed" | "aborted" | "abort-unverified";
    cancellationBytes: number;
    destinationSharedBytes: number;
    allocatedSharedBytes: number;
    peakAllocatedSharedBytes: number;
    destinationWorkerCount: number | null;
    peakKnownWorkerCount: number;
    sharedBytesMeaning: "allocated-for-job-not-garbage-collection-or-process-memory";
  };
  /** Release attempts are not proof of native deallocation or linear-memory shrinkage. */
  svgReleaseObservation?: {
    attemptedObjects: number;
    releaseFailures: number;
    primaryFailurePreserved: boolean;
  };
  /** Bounded native runtime stack only, never arbitrary parser/source content. */
  svgRuntimeFailure?: {
    message: string;
    stack: string | null;
    lastObservedPhase: NonNullable<ConversionMetrics["svgMemoryObservation"]>["phase"] | null;
    /** Raw optional Wasm diagnostic globals, not automatic OOM classification. */
    probe?: { site: number; value: number } | null;
  };
  /** Actual MPEG-2 AVCodecContext fields after native settings-match succeeds. */
  mpeg2EncoderSettings?: { width: number; height: number; frameRateNumerator: number; frameRateDenominator: number;
    bitRateBps: number; qmin: number; qmax: number };
  wasmMemories?: Record<string, number>;
  codecWorkingBytes?: number;
  peakCodecWorkingBytes?: number;
  scratchBytes?: number;
  peakScratchBytes?: number;
  maxScratchReadChunkBytes?: number;
  maxScratchWriteChunkBytes?: number;
  archiveCompression?: "copy" | "lzma2";
  sharedArrayBufferBytes?: number;
  activeWorkerCount?: number;
  imageFrameFormat?: string | null;
  imageColorSpace?: {
    primaries: string | null;
    transfer: string | null;
    matrix: string | null;
    fullRange: boolean | null;
  };
  imageWorkingBytes?: number;
  peakImageWorkingBytes?: number;
  maxImagePixelStripBytes?: number;
}

export type TestFault =
  | "write"
  | "quota"
  | "permission"
  | "worker-crash";

export interface StartConversionMessage {
  type: "start";
  jobId: string;
  profileId: string;
  file: File;
  destination:
    | { mode: "handle"; handle: FileSystemFileHandle }
    | {
        mode: "staged-handle";
        handle: FileSystemFileHandle;
        stagingName: string;
      }
    | { mode: "opfs-test"; name: string };
  audioOptions?: AudioConversionOptions;
  videoOptions?: VideoConversionOptions;
  /** Explicit on-disk ISO track ID (local only) or Matroska TrackNumber. */
  timedTextTrackId?: number;
  /** Localhost-only corrected-core MKV direct-destination qualification. */
  correctedDirectMkv?: true;
  correctedDirectMkvInputWindow?: true;
  correctedDirectMkvBorrowedWrites?: true;
  correctedDirectMkvPipeline?: true;
  correctedDirectMkvTransfer?: true;
  privateMkvMpeg4Aac?: true;
  privateIsoClock?: import("./mkv-iso-clock-qualification").PrivateIsoClock;
  /** Coordinator-owned static code only; never caller-provided user data. */
  vpxCompiledCore?: VpxCompiledCore;
  /** Coordinator-owned immutable MPEG-2 code pair, never caller media/state. */
  mpeg2CompiledCore?: Mpeg2CompiledCore;
  /** Lets synchronous Wasm observe cancellation before its worker can process another message. */
  cancellationBuffer?: SharedArrayBuffer;
  /** Localhost-only Playwright fault injection; never sent for user destinations. */
  testFault?: TestFault;
}

export interface CancelConversionMessage {
  type: "cancel";
  jobId: string;
}

export type WorkerRequest = StartConversionMessage | CancelConversionMessage;

export type WorkerResponse =
  | { type: "ready" }
  | {
      type: "progress";
      jobId: string;
      phase: string;
      /** Bounded local stream preview; never a complete inventory or qualification claim. */
      mediaPlan?: import("./media-conversion-plan").MediaConversionPlan;
      metrics: ConversionMetrics;
    }
  | { type: "warning"; jobId: string; message: string }
  | {
      type: "complete";
      jobId: string;
      metrics: ConversionMetrics;
      opfsName?: string;
    }
  | {
      type: "cancelled";
      jobId: string;
      metrics: ConversionMetrics;
    }
  | {
      type: "error";
      jobId: string;
      message: string;
      metrics: ConversionMetrics;
    };
