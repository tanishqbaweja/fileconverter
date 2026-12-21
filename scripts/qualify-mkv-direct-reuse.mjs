// Private normal-service browser qualification and bounded diagnostics.
import "./lib/hidden-unit-subprocesses.mjs";
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, constants } from "node:fs";
import { copyFile, lstat, readFile, readdir, realpath, stat, statfs, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";
import { chromium } from "playwright";
import { createOwnedRuntimeScratch, finishOwnedCleanup } from "./lib/owned-runtime-scratch.mjs";
import { startOwnedProductionTestServer } from "./lib/owned-production-test-server.mjs";
import { startClassifiedChromiumMemoryMonitor } from "./lib/birth-type-capture.mjs";
import { startCensusMonitor } from "./lib/windows-census-monitor.mjs";
import { stableWindow, sampleChromiumTree } from "./lib/chromium-private-memory.mjs";
import { inspectInstalledChromePin, assertInstalledChromePinsEqual } from "./lib/installed-chrome-pin.mjs";
import { inspectTimedTextBrowserPin, assertTimedTextBrowserPinsEqual } from "./lib/timed-text-browser-pins.mjs";
import { selectTimedTextBlankPage } from "./lib/timed-text-browser-control.mjs";
import { inspectStressHostMemory } from "./lib/host-memory-preflight.mjs";
import { cleanupOwnedChromium, queryObservedPidCensus } from "./lib/owned-chromium-cleanup.mjs";
import { cleanupOwnedEdgeChromium } from "./lib/graceful-owned-chromium-cleanup.mjs";
import { reconcileChromiumBirths } from "./lib/reconcile-chromium-births.mjs";
import { queryReliableProcessIdentity } from "./lib/reliable-owned-identity.mjs";
import { boundedErrorDetails } from "./lib/bounded-error-details.mjs";
import { buildMkvDirectReuseOverlay } from "./lib/mkv-direct-reuse-overlay.mjs";
import { isCompatibilityStaticPath } from "./lib/installed-compatibility-plan.mjs";
import { classifyPrivateRequest } from "./lib/private-browser-request.mjs";
import { selectOwnedLocalBrowserFile } from "./lib/select-owned-local-browser-file.mjs";
import { encodeBoundedValidationChunk } from "./lib/bounded-validation-chunk.mjs";
import { bindOpfsOutputValidationBacking, bindLargeAudioOutputValidationBacking, bindProtectedMkvOutputValidationBacking, bindScalingMkvOutputValidationBacking, bindSustainedMkvOutputValidationBacking, assertOpfsOutputValidationBackingUnchanged } from "./lib/opfs-output-validation-backing.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./lib/cancel-browser-conversion-before-cleanup.mjs";
import { compareSmallMkvPacketClocks } from "./lib/mkv-direct-packet-clocks.mjs";
import { readMkvMp4TimelineBoxes } from "./lib/mkv-mp4-timeline-boxes.mjs";
import { loadMkvEditListBuildArtifact } from "./lib/mkv-edit-list-build-artifact.mjs";
import { validateCopiedAudioTiming } from "./lib/copied-audio-timing.mjs";
import { mkvStagedReference, mkvHevcRegressionFixture, mkvFixedHevcReference, readMkvExactAacStagedReference, readMkvHevcRegressionReference, readMkvFixedHevcReference } from "./lib/mkv-exact-aac-staged-reference.mjs";
import { compareMkvVideoPackets, probeMkvVideoPackets } from "./lib/mkv-streaming-video-fidelity.mjs";
import { compareMkvSustainedAac, probeMkvSustainedAac } from "./lib/mkv-sustained-aac-fidelity.mjs";
import { selectExactLocalOriginal } from "./lib/mpeg2-original-gate.mjs";
import { assertMkvProtectedSource, assertMkvProtectedOutput, mkvProtectedCopy } from "./lib/mkv-protected-copy-contract.mjs";
import { assertSameMkvNativeBuild, protectedRepeatReference, readProtectedRepeatReference, summarizeProtectedWindow } from "./lib/mkv-protected-repeat-contract.mjs";
import { decodeCompleteProtectedVideo, decodeFreshProtectedVideo } from "./lib/mkv-full-video-decode.mjs";
import { complexMkvFixture, bframeMkvFixture, positiveBFrameMkvFixture, assertBFrameMkvSource, compareComplexMkvPackets, assertComplexMkvMetadata, assertComplexMkvStructure } from "./lib/mkv-complex-fidelity.mjs";
import { validateComplexFragmentedTimeline } from "./lib/mkv-complex-presentation-timeline.mjs";
import { h264VfrWrapperSha256 } from "../media/ffmpeg/mkv-h264-vfr-candidate.mjs";
import { h264ProbeWrapperSha256 } from "../media/ffmpeg/mkv-h264-probe-decoder-candidate.mjs";
import { h264StartupWrapperSha256 } from "../media/ffmpeg/mkv-h264-startup-candidate.mjs";
import { assertMkvStartupCore, readStartupComplexReference, startupComplexReference,
  readStartupSmallRegressions, startupSmallRegressions, readStartupProtectedReference, protectedCompleteVideoReference } from "./lib/mkv-startup-core-reference.mjs";
import { createSmallMkvScalingLoop, createSustainedMkvSuspensionLoop } from "./lib/mkv-scaling-fixture.mjs";
import { compareMkvGapAwareVideoPackets } from "./lib/mkv-gap-aware-video-fidelity.mjs";
import { hevcKnownDtsWrapperSha256 } from "../media/ffmpeg/mkv-hevc-known-dts-candidate.mjs";
import { headerParserH264Regression, assertHevcHeaderParserCore, readHevcHeaderLoopReference, hevcHeaderLoopReference, assertStartupDtsDisclosure } from "./lib/mkv-hevc-header-core-reference.mjs";
import { headerCoreH264References, readHeaderCoreH264Regressions, readPriorCompleteProtectedVideo, canInheritCompleteProtectedVideo,
  headerProtectedReference, readHeaderProtectedReference } from "./lib/mkv-header-protected-reference.mjs";
import { MKV_RETENTION_LIMITS, createMkvRetentionDiagnostic } from "./lib/mkv-retention-diagnostic.mjs";
import { MKV_SCALE_5GB, createLargeMkvScalingSource, assertLargeScalingExtent, decodeCompleteScalingContent } from "./lib/mkv-large-scaling.mjs";
import { createLosslessNativeMemoryJournal, compactLosslessNativeMemoryJournal } from "./lib/lossless-native-memory-journal.mjs";
import { createScalingSampleView } from "./lib/mkv-scaling-sample-view.mjs";
import { largeScalingReference, readLargeScalingReference } from "./lib/mkv-large-scaling-reference.mjs";
import { chooseMkvBudgetRoleCandidates, matchOwnedBurstRole } from "./lib/owned-burst-role.mjs";
import { MKV_SCALE_NEAR10GB, createNear10GbScalingSource, assertNear10GbExtent, decodeNear10GbContent, near10GbExpectedPcmSamples } from "./lib/mkv-near10gb-scaling.mjs";
import { verifyMkvTransferBinding, verifyProductionWorkerBinding } from "./lib/production-worker-binding.mjs";
import { observeMkvWorkerLifetimes } from "./lib/mkv-worker-lifetimes.mjs";
import { loadQualifiedHeaderDirectAssets, loadQualifiedHeaderNativeCache, headerNativeCodeCache } from "./lib/mkv-header-native-cache.mjs";
import { headerStagedReference, readHeaderStagedReference } from "./lib/mkv-header-staged-reference.mjs";
import { assertMkvRecoveryPage, currentBraveMkvProductionRecovery, currentEdgeMkvProductionRecovery, currentMkvProductionRecovery, readCurrentBraveMkvProductionRecovery, readCurrentEdgeMkvProductionRecovery, readCurrentMkvProductionRecovery } from "./lib/mkv-current-production-recovery.mjs";
import { near10GbContentReference, readNear10GbContentReference } from "./lib/mkv-near10gb-content-reference.mjs";
import { buildMkvIoProfileModule, extractMkvIoProfile, readMkvIoProfile } from "./lib/mkv-direct-io-profile.mjs";
import { mkvReadAbOrder, summarizeMkvReadAb } from "./lib/mkv-byob-read-fill.mjs";
import { createChromiumBurstRoleWitness } from "./lib/chromium-burst-role-witness.mjs";
import { readBuiltMkvConverterPage, stagePrivateMkvStaticPackage, verifyPrivateMkvStaticAssets, verifyServedMkvConverterPage } from "./lib/mkv-static-package.mjs";
import { installPageListenerCensus } from "./lib/page-listener-census.mjs";
import { loadMkvJspiBuildArtifact } from "./lib/mkv-jspi-build-artifact.mjs";
import { mkvBorrowWriteAbOrder, mkvInputWindowAbOrder, mkvSuspensionAbExtent, mkvSuspensionAbOrder, summarizeMkvBorrowWriteAb, summarizeMkvInputWindowAb, summarizeMkvSuspensionAb } from "./lib/mkv-suspension-ab.mjs";
import { captureMkvCleanupPhases, readMkvSuspensionCleanupReference, suspensionCleanupReference } from "./lib/mkv-suspension-cleanup.mjs";
import { CORRECTED_DIRECT_MKV_BORROW_QUERY_VALUE, CORRECTED_DIRECT_MKV_WINDOW_QUERY_VALUE, MKV_INPUT_STREAM_BYTES } from "../lib/mkv-corrected-direct-qualification.ts";
import { CORRECTED_DIRECT_MKV_PIPELINE_QUERY_VALUE } from "../lib/mkv-corrected-direct-qualification.ts";
import { assertPipelineProgress, readPipelineMkvRecovery } from "./lib/mkv-current-production-recovery.mjs";
import { requirePipelineOriginal } from "./lib/mkv-pipeline-original.mjs";
import { requireTransferredOriginal, transferOriginalReceipt } from "./lib/mkv-transfer-original.mjs";
import { pipeline5Gb, requirePipeline5Gb } from "./lib/mkv-pipeline-5gb.mjs";

assert.equal(process.platform, "win32");
const stagedDiagnostic = process.argv[2] === "--staged-clock-diagnostic";
const terminalDiagnostic = process.argv[2] === "--h264-vfr-error-diagnostic";
const fixedHevcBaseline = process.argv[2] === "--exact-aac-fixed-hevc-baseline";
const startupHevcControl = process.argv[2] === "--h264-startup-hevc-control";
const startupSimpleControl = process.argv[2] === "--h264-startup-no-b-control";
const edgeQualification = process.argv[5] === "--browser=edge";
const braveQualification = process.argv[5] === "--browser=brave";
const traceInputLifecycle = process.argv[6] === "--trace-input-lifecycle";
const jspiArtifact = /^--jspi(-unshared)?=([1-9]\d{1,14}):([a-f0-9]{40})$/.exec(process.argv[6] ?? "");
const unsharedJspi = jspiArtifact?.[1] === "-unshared";
const alternativeBrowser = edgeQualification ? "edge" : braveQualification ? "brave" : null;
const qualificationBrowserName = edgeQualification ? "Edge" : braveQualification ? "Brave" : "Chrome";
const headerH264Regression = headerParserH264Regression(process.argv.slice(2, alternativeBrowser ? 5 : undefined));
const headerStagedOriginalRepeats = process.argv[2] === "--hevc-header-parser-production-staged-original-repeats-cache";
const transferLifetime = process.argv[2] === "--mkv-transfer-lifetime-cache";
const transferSmall = transferLifetime || process.argv[2] === "--mkv-transfer-small-cache";
const pipelineSmall = transferSmall || process.argv[2] === "--mkv-pipeline-small-cache";
const pipelineAb = /^--mkv-(?:pipeline-original-(?:ab|repeats)|transfer-original-repeats)=(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z):([a-f0-9]{64})$/.exec(process.argv[2] ?? "");
const transferOriginal = !!pipelineAb && process.argv[2].startsWith("--mkv-transfer-original-repeats=");
const transferScale = /^--mkv-transfer-scale-5gb-repeats=(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z):([a-f0-9]{64}):(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z):([a-f0-9]{64})$/.exec(process.argv[2] ?? "");
const transferGate = transferScale && {
  file: "evidence/" + transferScale[3] + "-mkv-transfer-original-repeats.json", sha256: transferScale[4],
};
const transferWriter = transferSmall || transferOriginal || !!transferScale;
const pipelineRepeats = transferOriginal || (!!pipelineAb && process.argv[2].startsWith("--mkv-pipeline-original-repeats="));
const pipelineScale = transferScale || /^--mkv-pipeline-scale-(?:5gb|near10gb)-repeats=(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z):([a-f0-9]{64})$/.exec(process.argv[2] ?? "");
const pipelineNear = !!pipelineScale && process.argv[2].startsWith("--mkv-pipeline-scale-near10gb-repeats=");
const pipelineCheck = pipelineSmall || !!pipelineAb || !!pipelineScale;
if (pipelineCheck) assert.equal(process.argv.length, 5, "Only installed Chrome and the exact native core");
const pipelineOrder = pipelineRepeats ? ["pipeline", "pipeline"] : ["serial", "pipeline", "pipeline", "serial"];
const headerProductionDirectOriginal = !!pipelineAb || process.argv[2] === "--hevc-header-parser-production-direct-original-repeats-cache";
const headerProtectedRetention = process.argv[2] === "--hevc-header-parser-protected-retention";
const headerProtectedRepeats = headerProtectedRetention || headerStagedOriginalRepeats || headerProductionDirectOriginal || process.argv[2] === "--hevc-header-parser-protected-repeats";
const headerProtected = headerProtectedRepeats || process.argv[2] === "--hevc-header-parser-protected";
const headerProductionStaticSmall = pipelineSmall || process.argv[2] === "--hevc-header-parser-production-static-small-cache";
const headerProductionStaticRepeats = !!pipelineScale || process.argv[2] === "--hevc-header-parser-production-static-scale-5gb-repeats-cache";
const headerProductionStaticSuspensionAb = process.argv[2] === "--hevc-header-parser-production-static-suspension-ab-cache";
const traceSuspensionCleanup = process.argv[7] === "--trace-cleanup";
const inputWindowAb = process.argv[7] === "--input-window-ab";
const borrowedSmall = process.argv[7] === "--borrow-writes";
const borrowWriteAb = /^--borrow-write-ab=(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z):([a-f0-9]{64})$/.exec(process.argv[7] ?? "");
const inspectStaticMedia = headerProductionStaticSmall || headerProductionStaticSuspensionAb;
if (edgeQualification) assert.ok(headerProductionStaticSmall || headerProductionStaticRepeats, "Only small and exact 5.35 GB served-static repeat modes are supported in Edge");
if (braveQualification) assert.ok(inspectStaticMedia || headerProductionStaticRepeats, "Unsupported served-static Brave mode");
if (traceInputLifecycle) assert.ok(braveQualification && headerProductionStaticSmall, "The input lifecycle trace is a bounded Brave small diagnostic only");
if (jspiArtifact) assert.ok(braveQualification && inspectStaticMedia, "JSPI is restricted to private small and sustained Brave diagnostics");
if (unsharedJspi) assert.ok(braveQualification && (headerProductionStaticSmall || (headerProductionStaticSuspensionAb && borrowWriteAb)), "Unshared candidate requires installed Brave and an exact private oracle");
if (borrowedSmall) assert.ok(unsharedJspi && headerProductionStaticSmall, "Borrowed-write recovery is restricted to the unshared small gate");
if (borrowWriteAb) assert.ok(unsharedJspi && headerProductionStaticSuspensionAb, "Borrowed-write comparison is restricted to the sustained unshared gate");
if (headerProductionStaticSuspensionAb) assert.ok(braveQualification && jspiArtifact, "The matched diagnostic requires installed Brave and an exact hosted JSPI build");
if (traceSuspensionCleanup) assert.ok(headerProductionStaticSuspensionAb && jspiArtifact, "Cleanup trace requires the sustained private JSPI harness");
if (inputWindowAb) assert.ok(headerProductionStaticSuspensionAb && jspiArtifact, "Input-window comparison requires the sustained private JSPI harness");
const originalReceipt = !pipelineNear && !transferScale && pipelineScale && { file: `evidence/${pipelineScale[1]}-mkv-pipeline-original-repeats.json`, sha256: pipelineScale[2] };
const priorPipeline = originalReceipt && await requirePipelineOriginal(originalReceipt.file, originalReceipt.sha256);
const pipelineRecovery = transferScale || (pipelineNear ? pipelineScale : pipelineAb);
const boundSmallRecovery = priorPipeline ? { file: priorPipeline.file, sha256: priorPipeline.sha256 }
  : pipelineRecovery ? { file: `evidence/${pipelineRecovery[1]}-mkv-${transferWriter ? "transfer" : "pipeline"}-small.json`, sha256: pipelineRecovery[2] }
  : edgeQualification ? currentEdgeMkvProductionRecovery : braveQualification ? currentBraveMkvProductionRecovery : currentMkvProductionRecovery;
const inspectQualificationBrowser = edgeQualification ? async () => {
  const timeoutMs = headerProductionStaticRepeats ? 15000 : 5000, start = Date.now();
  try { return await inspectTimedTextBrowserPin("edge", timeoutMs); }
  catch (error) {
    (report.edgeBrowserIdentityLookupFailures ??= []).push({
      timeoutMs, elapsedMs: Date.now() - start, killed: error?.killed === true,
      code: typeof error?.code === "number" || typeof error?.code === "string" ? error.code : null,
      signal: typeof error?.signal === "string" ? error.signal : null,
    });
    throw error;
  }
} : braveQualification ? () => inspectTimedTextBrowserPin("brave") : inspectInstalledChromePin;
const assertQualificationBrowserPinsEqual = alternativeBrowser
  ? (before, after) => assertTimedTextBrowserPinsEqual(alternativeBrowser, before, after) : assertInstalledChromePinsEqual;
const headerProductionStaticListenerCensus = process.argv[2] === "--hevc-header-parser-production-static-scale-5gb-listener-census-cache";
const headerProductionStaticRetention = headerProductionStaticListenerCensus || process.argv[2] === "--hevc-header-parser-production-static-scale-5gb-renderer-diagnostic-cache";
const headerProductionStatic = !!pipelineAb || inspectStaticMedia || headerProductionStaticRepeats || headerProductionStaticRetention;
const largeScalingRepeats = headerProductionStaticRepeats || process.argv[2] === "--hevc-header-parser-scale-5gb-repeats";
const headerProductionDirectReadAb = process.argv[2] === "--hevc-header-parser-production-direct-scale-5gb-read-ab-cache";
const headerProductionDirectNear10GbIoProfile = process.argv[2] === "--hevc-header-parser-production-direct-scale-near10gb-io-profile-cache";
const headerProductionDirectIoProfile = headerProductionDirectNear10GbIoProfile || headerProductionDirectReadAb;
const headerProductionDirectNear10Gb = pipelineNear || headerProductionDirectNear10GbIoProfile || process.argv[2] === "--hevc-header-parser-production-direct-scale-near10gb-cache";
const headerProductionDirectScaling = headerProductionStaticRepeats || headerProductionStaticRetention || headerProductionDirectNear10Gb || headerProductionDirectReadAb || process.argv[2] === "--hevc-header-parser-production-direct-scale-5gb-cache";
const near10GbScaling = headerProductionDirectNear10Gb || process.argv[2] === "--hevc-header-parser-scale-near10gb";
const headerStagedCachedCore = headerStagedOriginalRepeats || process.argv[2] === "--hevc-header-parser-production-staged-cache";
const headerStagedIntegration = headerStagedCachedCore || process.argv[2] === "--hevc-header-parser-production-staged";
const headerProductionDirectSmall = headerProductionStaticSmall || process.argv[2] === "--hevc-header-parser-production-direct-cache";
const headerProductionDirect = headerProductionDirectSmall || headerProductionDirectOriginal || headerProductionDirectScaling || headerProductionStaticSuspensionAb;
const largeScaling = near10GbScaling || largeScalingRepeats || headerProductionDirectScaling || process.argv[2] === "--hevc-header-parser-scale-5gb";
const scalingCase = near10GbScaling ? MKV_SCALE_NEAR10GB : MKV_SCALE_5GB;
const hevcHeaderParser = headerProductionDirect || headerStagedIntegration || largeScaling || headerProtected || !!headerH264Regression || process.argv[2] === "--hevc-header-parser-loop-source-control";
const hevcKnownDts = hevcHeaderParser || process.argv[2] === "--hevc-known-dts-loop-source-control";
const scalingLoopControl = headerProductionDirectSmall || headerProductionStaticSuspensionAb || (headerStagedIntegration && !headerStagedOriginalRepeats) || largeScaling || ["--hevc-header-parser-loop-source-control", "--hevc-known-dts-loop-source-control", "--h264-startup-loop-source-control"].includes(process.argv[2]);
const startupProtectedRepeats = process.argv[2] === "--h264-startup-protected-repeats";
const startupProtected = startupProtectedRepeats || process.argv[2] === "--h264-startup-protected";
const probeHevcControl = startupHevcControl || process.argv[2] === "--h264-probe-decoder-hevc-control";
const pinnedHevc = fixedHevcBaseline || probeHevcControl;
const positiveStartCandidate = process.argv[2] === "--h264-startup-positive";
const startupHeaderDiagnostic = process.argv[2] === "--h264-startup-header-diagnostic";
const startupCandidate = startupHeaderDiagnostic || positiveStartCandidate || process.argv[2] === "--h264-startup-bframes";
const startupCore = headerProtected || scalingLoopControl || startupProtected || startupCandidate || startupHevcControl || startupSimpleControl;
const bframeControl = startupCandidate || process.argv[2] === "--h264-probe-decoder-bframes";
const selectedComplexFixture = positiveStartCandidate ? positiveBFrameMkvFixture : bframeControl ? bframeMkvFixture : complexMkvFixture;
const probeDecoder = startupCore || bframeControl || probeHevcControl || process.argv[2] === "--h264-probe-decoder-complex";
const h264Vfr = probeDecoder || terminalDiagnostic || process.argv[2] === "--h264-vfr-complex";
const complexTimeline = !headerProtected && !scalingLoopControl && !startupProtected && ((h264Vfr && !probeHevcControl) || process.argv[2] === "--edit-list-aac-complex");
const sustained = process.argv[2] === "--edit-list-aac-sustained";
const protectedRepeats = headerProtectedRepeats || startupProtectedRepeats || process.argv[2] === "--edit-list-aac-protected-repeats";
const protectedFullDecode = process.argv[2] === "--edit-list-aac-protected-full-decode";
const protectedMode = headerProtected || startupProtected || protectedFullDecode || protectedRepeats || process.argv[2] === "--edit-list-aac-protected";
const largeRun = protectedMode || largeScaling;
const repeatJobs = protectedRepeats || largeScalingRepeats;
const compareDestinations = sustained || process.argv[2] === "--edit-list-aac-destination-control";
const exactAacCandidate = pinnedHevc || probeDecoder || complexTimeline || protectedMode || compareDestinations || process.argv[2] === "--edit-list-aac-candidate";
const editListCandidate = exactAacCandidate || process.argv[2] === "--edit-list-candidate";
assert.equal(process.argv.length, (editListCandidate ? headerH264Regression ? 6 : 5 : stagedDiagnostic ? 3 : 2) + Number(alternativeBrowser !== null) + Number(traceInputLifecycle || !!jspiArtifact) + Number(traceSuspensionCleanup || inputWindowAb || borrowedSmall || !!borrowWriteAb));
const root = path.resolve(import.meta.dirname, ".."), execute = promisify(execFile), profileId = "mkv-to-mp4";
const syntheticName = scalingLoopControl ? "within-test-scaled-hevc" : complexTimeline ? "within-test-complex-remux-source" : sustained ? "within-test-sustained-hevc-aac" : "within-test-synthetic-hevc-aac";
const mib = 1048576, minSustainedBytes = 128 * mib, maxSustainedBytes = 256 * mib;
const smallControl = { file: "evidence/2026-11-08T01-21-27-483Z-mkv-exact-aac-destination-control.json",
  sha256: "3eca8a3b925ef55fb22cb444f42a237ab12ed412c6c613d06264903d22e777bb" };
const sustainedControl = { file: "evidence/2026-11-08T13-13-11-767Z-mkv-exact-aac-sustained.json",
  sha256: "82baa7d9f3543fc653e162ef73d012a6cdc9cf2d461fb6672f43a39de4d28080" };
const sha = bytes => createHash("sha256").update(bytes).digest("hex"), stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
const report = { schemaVersion: 1, status: "running", scope: "Small real MKV-to-MP4 packet copy. Two private async direct arms; not the public staged route, original-file, speed, or promotion.",
  headed: false, browserServicesDisabled: false, peakLimitMiB: 250, cleanupLimitMiB: 96, nativeConversionUsed: false,
  originalMediaSelected: false, productionFilesReplaced: false, speedGainProven: false, publicAcceptance: false, arms: [], failures: [] };
if (alternativeBrowser) report.browserId = alternativeBrowser;
if (stagedDiagnostic) report.scope = "One unchanged public staged-handle MKV-to-MP4 small-fixture diagnostic against retained private output hashes; not a rerun of the direct A/B or acceptance of shifted clocks.";
if (editListCandidate) report.scope = "Unpublished MKV edit-list tools only, normal staged worker and same bounded HEVC/AAC fixture. Not original-file, speed or public acceptance.";
if (exactAacCandidate) report.exactAacCandidate = true;
if (compareDestinations) report.scope = "Matched small-fixture staged, direct-fresh and direct-reuse controls, one exact AAC-correct Wasm; not a sustained throughput or promotion test.";
if (sustained) report.scope = "Matched 128–256 MiB synthetic HEVC/AAC staged and direct saves; no original-file, 10 GB, manual-browser or promotion claim.";
if (protectedMode) report.scope = "One original 2.96 GB browser direct-reuse remux, whole-file packet/PCM and sampled independent video decode; no repeat, production promotion or 10 GB claim.";
if (protectedRepeats) report.scope = "Three same-page protected original remuxes plus one clean-session repeat, each full-hash matched to independent packet/PCM evidence; no full-video-decode or public claim.";
if (protectedFullDecode) report.scope = "One real protected browser remux, full-file identity to prior packet/PCM evidence and independent complete video decode; not a public release or scaling claim.";
if (complexTimeline) report.scope = "Existing complex VFR/two-AAC fixture, exact unpublished candidate, direct-reuse browser pipeline, strict packet/trim/decoded-content/metadata and recovery gates; not a speed, original-file, scale or public claim.";
if (h264Vfr) report.h264VfrCandidate = true;
if (probeDecoder) report.h264ProbeDecoderCandidate = true;
if (bframeControl) {
  report.h264BFrameControl = true;
  report.scope = "Pinned H.264 B-frame/VFR/two-AAC source on the authenticated probe core, all compressed packet decode-order identity, presentation clocks, known source DTS, trim/decoded content/metadata/recovery/memory gates; not nonzero-start, original-file, scale or public acceptance.";
}
if (startupCandidate) {
  report.h264StartupDtsCandidate = true;
  report.scope = "Pinned B-frame/VFR/two-AAC source on isolated bounded startup-DTS candidate; all PTS/known DTS/payload/order/trim/decoded-content/metadata/recovery/memory gates, initial missing-DTS scheduling explicitly disclosed; not nonzero-start, original-file, scale or public acceptance.";
}
if (startupHevcControl || startupSimpleControl) {
  report.h264StartupDtsCandidate = true;
  report.startupCoreRegression = startupHevcControl ? "hevc" : "h264-no-b-frames";
  report.scope = "Same pinned HEVC or no-B-frame VFR input on exact startup-DTS core, full output-byte identity to independently qualified older-core baseline plus all original fidelity/recovery/full-tree-memory checks; no original/scale/speed/public acceptance.";
}
if (startupProtected) {
  report.h264StartupDtsCandidate = true; report.startupProtectedCandidate = true;
  report.scope = "Original 2.96GB browser remux on exact changed startup core, fresh whole-tree memory and whole-output SHA-256 identity to prior complete independent packet/PCM/video validators. Different engine under test, not a fresh full native decode, public release or scale claim.";
}
if (scalingLoopControl) {
  report.h264StartupDtsCandidate = true; report.scalingLoopSourceControl = true;
  report.scope = "Small real-media loop-join construction control on exact startup core, strict existing packet/clock/PCM/full-decode and250MiB gates. New finite read-only validation extent, not actual >4GB/near10GB scaling, native conversion or public acceptance.";
}
if (hevcKnownDts && scalingLoopControl) {
  report.hevcKnownDtsCandidate = true;
  report.scope = "Same real12MB HEVC/AAC loop-source control on newly authenticated known-DTS core. Every payload/knownPTS/DTS at1ms, adjacent output decode intervals, exact trim/complete decoded content/recovery and unchanged full-tree memory; not >4GB/near10GB or public acceptance.";
}
if (hevcHeaderParser) report.hevcHeaderParserCandidate = true;
if (headerStagedIntegration) {
  report.hevcHeaderProductionStagedIntegration = true;
  report.scope = "Corrected exact header core on UNMODIFIED production worker, real staged-save I/O, no worker/media/writer overlay. Fresh loop-source content/clocks/trim/recovery/full-tree250MiB checks. Only authenticated native asset responses substituted; not public promotion, direct-writer or large-file/repeat acceptance.";
}
if (headerProductionDirectSmall) report.scope = "Small HEVC/AAC on the unmodified production app and worker, with only the two authenticated private core URLs supplied by the harness. Real selected OPFS-backed file handle, exact packet/timing and complete decoded fidelity, zero app staging, cancellation, write failure and recovery. Not protected-file, 3+1 repeats, speed, native-picker, or release acceptance.";
if (positiveStartCandidate) {
  report.positiveStartCandidate = true;
  report.scope = "Exact +5s B-frame/VFR/two-AAC fixture on bounded startup-DTS core, unchanged packet/known-DTS/PTS/trim/decoded-content/metadata/recovery/memory gates, packet-derived header semantics and empty edit delays; no timestamp rebasing, original-file/scale/public acceptance or manual-headed claim.";
}
if (startupHeaderDiagnostic) {
  report.diagnosticOnly = true;
  report.scope = "One diagnostic output on the startup candidate: collect all packet/known-clock/PCM/decode/edit evidence before the SAME failing raw-duration assertion; no header/fidelity/memory/recovery acceptance claim.";
}
if (probeHevcControl) report.scope = "Exact pinned HEVC/AAC source on the changed probe core, whole-output identity to a same-input independently validated old-core baseline plus full fidelity/recovery/memory; not historical regenerated input, speed, scale or public acceptance.";
if (fixedHevcBaseline) report.scope = "Unchanged previously validated exact-AAC core on the pinned bitexact HEVC source, independently verified content and deterministic recovery; prepares a same-input baseline, not speed or new-core acceptance.";
if (terminalDiagnostic) {
  report.diagnosticOnly = true;
  report.scope = "One bounded browser-engine error capture for the failed H.264 candidate; no fidelity, recovery, speed or acceptance claim.";
}
if (headerH264Regression) {
  report.hevcKnownDtsCandidate = true; report.hevcHeaderParserRegression = headerH264Regression;
  report.scope = "Existing pinned H264 no-B/B-frame/+5s regression on exact corrected HEVC header-parser core. Unchanged all-packet/known-clock/PTS/metadata/trim/full-decoded-content/recovery and250MiB gates, no replay of accepted HEVC loop or claim of original/scale/speed/public acceptance.";
}
if (headerProtected) {
  report.hevcHeaderProtectedCandidate = true;
  report.scope = "Actual original2.96GB remux on exact corrected header-parser core after current-core small regressions. Fresh all-packet/clocks/codec-configuration/PCM/structure/trim checks; prior complete-video proof inheritable ONLY through entire-output byte identity, otherwise fresh complete independent decode. No new-original-repeat, scale, speed or public acceptance.";
}
if (headerProtectedRepeats) {
  report.hevcHeaderProtectedRepeats = true;
  report.scope = "Three same-page original remuxes and one clean-session repeat on exact corrected header core, each complete-output hash bound to the fresh current-core all-packet/codec/PCM/complete-video proof. Original blank/loaded-idle baselines unchanged; outputs removed before next run. Not fresh native decoding, speed, scale or release acceptance.";
}
if (headerProtectedRetention) {
  report.diagnosticOnly = true; report.hevcHeaderProtectedRetention = true;
  report.scope = "Six same-page original remuxes, exact current native and every output byte bound to fresh complete content proof; bounded realm/DOM/allocator checkpoints investigate rising cleanup. Instrumentation perturbs memory, no forced GC, no release acceptance, no fresh full decode, no speed or scale claim.";
}
if (largeScaling) {
  report.largeScalingCandidate = true;
  report.scope = "First real >4GiB/5–6GB valid HEVC/AAC loop source on exact corrected core and same production browser path. Every packet/payload/clock, codec initialization, complete independently decoded video+PCM and unchanged full-tree memory/I/O/cleanup gates. One job, not repeat/near10GB/public acceptance or a speedup benchmark.";
}
if (largeScalingRepeats) {
  report.largeScalingRepeats = true;
  report.scope = "Three same-page and one clean-session real5.35GB remuxes. Fresh full disk-output SHA and structure/edit checks; complete content proof inherited ONLY through EVERY input/output byte and SAME exact authenticated native build. All100ms native rows retained; original blank/loaded idle unchanged. Not fresh native decode, near10GB, speedup or release acceptance.";
}
if (near10GbScaling) {
  report.near10GbScalingCandidate = true;
  report.scope = "First actual9–10.2GB/1600-loop HEVC/AAC remux through same authenticated production browser path. Complete packet/payload/clocks/codec and full independently decoded raw video/PCM SHA-256 equality, unchanged250MiB fulltree/originalblank, I/O and cleanup. New bounded decoded-pipe validator; not repeat/long-session/public acceptance or converter speedup.";
}
if (headerStagedOriginalRepeats) {
  report.hevcHeaderProductionStagedOriginalRepeats = true;
  report.scope = "Three SAME-page and one clean-session actual protected original remuxes on UNMODIFIED production-staged worker/I/O and exact cached header core. Fresh EVERY-output-byte identity to complete current-core original packet/PCM/video proof, not fresh native decoding. Same original blank/loaded-idle250MiB/96MiB, full100ms native samples, real full-output scratch plus bounded512KiB selected-destination copy and finally cleanup. Not public/near10GB or a matched speedup.";
}
if (headerProductionDirectOriginal) report.scope = "Three same-page direct saves and one clean Chrome session of the complete protected original, using the unmodified production worker and exact authenticated core. Zero app staging; full fresh disk-output hash, structure and edits in each job. Inherited packet/PCM/full-video content only through exact complete native/input/output identity. Normal services and unchanged 250 MiB blank-baseline and 96 MiB idle-cleanup gates. Not fresh decode, matched speed, native-picker, scaling or public acceptance.";
if (headerProductionDirectScaling) {
  report.productionDirectScaling = near10GbScaling ? "near10gb" : "5gb";
  report.scope = "One new Headless Chrome production direct-handle scaling run with normal services, authentic bounded I/O and zero app staging. Independently parse actual output and hash every regenerated source and written output byte against the exact prior complete-content proof and same native build. Fresh 250 MiB full-tree/96 MiB cleanup and privacy gates. Not a new native decode, repeat, matched speed, manual-picker or public acceptance.";
}
if (headerProductionDirectNear10GbIoProfile) report.scope = "Private near-10 GB I/O-attribution diagnostic. Real production worker, same exact Wasm and output fidelity/cleanup checks, but the loader JavaScript alone adds timing wrappers and one numeric-only local report. Not an uninstrumented acceptance result, causal comparison, or release benchmark.";
if (headerProductionDirectReadAb) report.scope = "Instrumented 5.35 GB control/fill/fill/control comparison. Identical real production worker, native binary, fixture, normal Chrome, filesystem path type, and whole-tree/cleanup/byte-fidelity checks. The only experimental change is how the existing bounded read destination fills across short reads. Fresh owned browser sessions, no OS cache controls or public acceptance.";
if (headerProductionStatic) {
  report.staticDelivery = { responseBodiesOverridden: false, release: false, scope: "real qualified static assets in owned loopback copy only" };
  report.scope = headerProductionStaticSmall ? `Small ${qualificationBrowserName} content and recovery gate against genuinely served private static assets. No fulfilled/modified browser responses. Not large-repeat, manual-picker or public acceptance.`
    : `Three same-page and one clean-session 5.35 GB direct remuxes in normal-service headless ${qualificationBrowserName} on static private package assets from the real loopback server. Every output independently SHA/structure checked against full native content proof. No overridden responses or public, native-picker, near-10 GB or matched-speed claim.`;
}
if (headerProductionStaticRetention) report.scope = "One real 5.35 GB served-static browser conversion for renderer attribution; three bounded light allocator checkpoints: pre-input, active after 1 GiB output, stable cleanup. Identical content and full-tree cap with no GC or service change. Sampling perturbs the browser; not the failed repeat replay, steady-state allocator causation, or acceptance.";
if (headerProductionStaticListenerCensus) report.scope += " Also counts explicit main-world listener method calls by target family; does not observe isolated worlds, native registrations or on* properties, or equate calls to live listeners.";
if (traceInputLifecycle) {
  report.diagnosticOnly = true;
  report.scope += " Records worker arrival/exit and native-ready, native-exit, BYOB release and output-validation timestamps, without changing the original whole-tree window or using per-phase peaks to qualify a route.";
}
if (jspiArtifact) {
  report.diagnosticOnly = true;
  report.scope += unsharedJspi ?
    " Uses authenticated unshared native JSPI with the same direct writer and its owned copy. The AVIO backing supplies the observed memory type. No borrowed output, scaling, or speed claim." :
    " Uses the authenticated JSPI linker candidate instead of the retained Asyncify content-oracle core, only at the private localhost URLs. Not a matched speed or memory-delta claim.";
}
if (headerProductionStaticSuspensionAb) report.scope = "Counterbalanced Asyncify/JSPI test on one 128–256 MiB HEVC/AAC input in fresh normal-service Brave sessions. Unmodified production page, worker and destination adapter; only private static native assets differ. Not scale, headed or release acceptance.";
if (traceSuspensionCleanup) report.scope = "One normal-service private JSPI sustained run, exact prior source/output, with sequential post-gate idle, source removal and normal tab navigation observations. Not an A/B, a causal experiment, or release acceptance.";
if (inputWindowAb) report.scope = "Tail-to-EOF versus 8 MiB physical source windows, same private JSPI linker and actual static production page/worker/writer, same full input/output oracle, and unchanged normal Brave peak/cleanup gates. No scale, headed, or release acceptance.";
if (borrowedSmall) report.scope = "Private headless Brave unshared-JSPI borrowed writes, with exact small input and independent full output oracle, payload cancel, write failure and recovery. Not a speed comparison, scaling, native picker or public acceptance.";
if (borrowWriteAb) report.scope = "Matched copy/borrow/borrow/copy on one exact 128–256 MiB input and the same unshared JSPI core, real production worker, writer and normal Brave measuring the whole tree. One app copy changes, not Chromium internal copies. No scaling, native picker or public acceptance.";
if (pipelineSmall) report.scope = "One owned-slot MKV pipeline: actual static production assets, content, positive-payload cancellation, rejected write and recovery. Not a large-file result.";
if (transferSmall) report.scope = "Private MKV transferred slot. One additional file worker. Three saves plus payload cancellation and rejected write; no release claim.";
if (transferLifetime) report.scope = "Private transferred-slot lifecycle diagnostic. Three small saves without navigation, not an adverse, scale or release test.";
if (pipelineAb) {
  report.scope = "Serial/pipelined/pipelined/serial writes on the entire original in four fresh normal Chrome sessions. Same core, page, source, one owned slot and one pending write. Not a same-session repeat or a publication gate.";
  report.pipelineOrder = pipelineOrder;
  if (pipelineRepeats) report.scope = "Candidate only, complete original: three saves in one session and one clean session, one owned write slot. Not a matched benchmark, 5 GB scaling or publication acceptance.";
  if (transferOriginal) report.scope = "Private transferred slot with cooperative retirement. Full original: three saves in one session and one fresh session. Not a speed or public claim.";
}
const hashFile = async file => {
  const hash = createHash("sha256");
  for await (const bytes of createReadStream(file, { highWaterMark: 262144 })) hash.update(bytes);
  return hash.digest("hex");
};
const prefix = headerProductionStaticSuspensionAb ? `evidence/${stamp}-mkv-hevc-header-core-production-static-suspension-${traceSuspensionCleanup ? "cleanup" : inputWindowAb ? "input-window-ab" : "ab"}` : `evidence/${stamp}-mkv-${headerProductionStatic ? `hevc-header-core-production-static-${headerProductionStaticSmall ? "small" : headerProductionStaticRetention ? "scale-5gb-renderer-diagnostic" : "scale-5gb-repeats"}` : headerProductionDirect ? `hevc-header-core-production-direct-${headerProductionDirectOriginal ? "original-repeats" : headerProductionDirectScaling ? `scale-${near10GbScaling ? "near10gb" : "5gb"}${headerProductionDirectReadAb ? "-read-ab" : headerProductionDirectIoProfile ? "-io-profile" : ""}` : "small"}` : headerStagedOriginalRepeats ? "hevc-header-core-production-staged-original-repeats" : headerStagedIntegration ? "hevc-header-core-production-staged" : near10GbScaling ? "hevc-header-core-scale-near10gb" : largeScaling ? `hevc-header-core-scale-5gb${largeScalingRepeats ? "-repeats" : ""}` : headerProtected ? `hevc-header-core-protected${headerProtectedRetention ? "-retention-diagnostic" : headerProtectedRepeats ? "-repeats" : ""}` : headerH264Regression ? `hevc-header-core-${headerH264Regression}` : hevcHeaderParser ? "hevc-header-parser-loop-source-control" : hevcKnownDts ? "hevc-known-dts-loop-source-control" : scalingLoopControl ? "startup-core-loop-source-control" : startupProtectedRepeats ? "startup-core-protected-repeats" : startupProtected ? "startup-core-protected" : startupHevcControl ? "startup-core-hevc-control" : startupSimpleControl ? "startup-core-no-b-control" : fixedHevcBaseline ? "fixed-input-hevc-baseline" : probeHevcControl ? "probe-decoder-hevc-control" : positiveStartCandidate ? "startup-dts-positive" : startupCandidate ? "startup-dts-bframes" : bframeControl ? "probe-decoder-bframes" : complexTimeline ? "exact-aac-complex" : protectedFullDecode ? "exact-aac-protected-full-decode" : protectedRepeats ? "exact-aac-protected-repeats" : protectedMode ? "exact-aac-protected" : sustained ? "exact-aac-sustained" : compareDestinations ? "exact-aac-destination-control" : exactAacCandidate ? "edit-list-aac-candidate" : editListCandidate ? "edit-list-candidate" : stagedDiagnostic ? "staged-clock" : "direct-reuse"}`;
if (pipelineNear) report.scope = "9.51 GB normal Chrome static pipeline. Three same-page remuxes and a fresh session with exact full-content hash and structural validation. No public or speed claim.";
const experimentPrefix = transferLifetime ? `evidence/${stamp}-mkv-transfer-lifetime` :
  transferSmall ? `evidence/${stamp}-mkv-transfer-small` :
  transferOriginal ? `evidence/${stamp}-mkv-transfer-original-repeats` :
  pipelineNear ? `evidence/${stamp}-mkv-pipeline-scale-near10gb-repeats` :
  pipelineAb || pipelineSmall ? `evidence/${stamp}-mkv-pipeline-${pipelineRepeats ? "original-repeats" : pipelineAb ? "original-ab" : "small"}` :
  borrowWriteAb ? `evidence/${stamp}-mkv-unshared-borrow-write-ab` :
  borrowedSmall ? `evidence/${stamp}-mkv-unshared-borrow-small` : prefix;
const borrowRecoveryFile = borrowWriteAb ? `evidence/${borrowWriteAb[1]}-mkv-unshared-borrow-small.json` : null;
const ffmpeg = "C:/ffmpeg/bin/ffmpeg.exe", ffprobe = "C:/ffmpeg/bin/ffprobe.exe";
const runNative = (file, args, env, timeout = 90000) => execute(file, args, { cwd: root, env, windowsHide: true, timeout, maxBuffer: 2097152 });
const probe = async (file, env) => JSON.parse((await runNative(ffprobe, ["-v", "error", "-count_packets", "-show_streams", "-show_format", "-of", "json", file], env, near10GbScaling ? 180000 : 90000)).stdout);
const probeProtected = async (file, env) => JSON.parse((await runNative(ffprobe, ["-v", "error", "-show_streams", "-show_format", "-show_chapters", "-of", "json", file], env)).stdout);
const complexPackets = async (file, env) => JSON.parse((await runNative(ffprobe, ["-v", "error", "-show_packets", "-show_entries",
  "packet=stream_index,pts_time,dts_time,duration_time,data_hash:packet_side_data=side_data_type,skip_samples,discard_padding",
  "-show_data_hash", "sha256", "-of", "json", file], env)).stdout).packets.filter(p => p.stream_index <= 2);
const complexDecodedHashes = async (file, env) => {
  const result = (await runNative(ffmpeg, ["-v", "error", "-xerror", "-threads", "1", "-noautorotate", "-i", file,
    "-map", "0:v:0", "-map", "0:a:0", "-map", "0:a:1", "-c:v", "rawvideo", "-pix_fmt", "yuv420p",
    "-fps_mode", "passthrough", "-c:a", "pcm_s16le", "-f", "streamhash", "-hash", "sha256", "-"], env)).stdout.trim();
  assert.match(result, /^0,v,SHA256=[a-f0-9]{64}\r?\n1,a,SHA256=[a-f0-9]{64}\r?\n2,a,SHA256=[a-f0-9]{64}$/);
  return result;
};
const packetClocks = async (file, env) => JSON.parse((await runNative(ffprobe,
  ["-v", "error", "-show_packets", "-show_entries", "packet=stream_index,pts_time,dts_time", "-of", "json", file], env)).stdout).packets;
const packets = async (file, env) => (await runNative(ffmpeg,
  ["-v", "error", "-i", file, "-map", "0:v:0", "-map", "0:a:0", "-c", "copy", "-f", "streamhash", "-hash", "sha256", "-"], env, near10GbScaling ? 180000 : 90000)).stdout.trim();
const aacPackets = async (file, env) => JSON.parse((await runNative(ffprobe, ["-v", "error", "-select_streams", "a:0", "-show_packets",
  "-show_entries", "packet=stream_index,pts_time,dts_time,duration_time:packet_side_data=side_data_type,skip_samples,discard_padding", "-of", "json", file], env)).stdout).packets;
const decodedPcm = async (file, env) => {
  const result = (await runNative(ffmpeg, ["-v", "error", "-xerror", "-threads", "1", "-i", file,
    "-map", "0:a:0", "-c:a", "pcm_s16le", "-f", "streamhash", "-hash", "sha256", "-"], env, protectedMode ? 480000 : 90000)).stdout.trim();
  assert.match(result, /^0,a,SHA256=[a-f0-9]{64}$/i);
  return result;
};
const disk = await statfs(root), diskRequired = largeScaling ? scalingCase.requiredDiskBytes : (protectedMode ? 8192 : sustained || headerProductionStaticSuspensionAb ? 2048 : 512) * mib;
assert.ok(disk.bavail * disk.bsize >= diskRequired, "Insufficient repository disk scratch for the selected case");
if (sustained || largeRun) report.diskPreflight = { availableBytes: disk.bavail * disk.bsize, requiredBytes: diskRequired };
const protectedPath = path.join(root, "test.mkv");
const original = async () => {
  const info = await lstat(protectedPath);
  assert.ok(info.isFile() && !info.isSymbolicLink());
  assert.equal((await realpath(protectedPath)).toLowerCase(), protectedPath.toLowerCase());
  return { bytes: info.size, sha256: await hashFile(protectedPath) };
};

async function validateProtectedOutput(fixture, output, bytes, baseline, warnings, env, row) {
  const validation = row.validation = { outputSha256: await hashFile(output) };
  const inspected = await probeProtected(output, env);
  validation.structure = assertMkvProtectedOutput(baseline.probe, inspected, warnings, bytes);
  validation.serializedTimeline = await readMkvMp4TimelineBoxes(output, { protectedPrefix: true });
  assert.deepEqual(validation.serializedTimeline.tracks.map(t => [t.kind, t.editListPresent]), [["vide", true], ["soun", true]]);
  assert.equal(validation.serializedTimeline.tracks[1].edits[0].mediaTimeTicks, String(mkvProtectedCopy.primingSamples));
  if (headerProtectedRepeats) {
    assert.equal(bytes, baseline.protectedReference.outputBytes);
    assert.equal(validation.outputSha256, baseline.protectedReference.outputSha256, "Current-core repeat changed independently validated complete output");
    assert.ok(validation.structure.durationDeltaSeconds < 0.05);
    validation.independentValidation = { ...baseline.protectedReference,
      method: "complete current disk-output byte identity to current-native all-packet/codec/PCM/complete-video proof; no new native decode" };
    validation.fullVideoDecode = false; validation.fullVideoDecodeInheritedThroughWholeOutputIdentity = true;
    validation.candidateGate = { passed: true }; return;
  }
  if (headerProtected) {
    validation.video = await compareMkvGapAwareVideoPackets(probeMkvVideoPackets(fixture, 0, { cwd: root, env }),
      probeMkvVideoPackets(output, 0, { cwd: root, env }), { sourceIndex: 0, outputIndex: 0, sourceReorderDepth: baseline.probe.streams[0].has_b_frames });
    assert.equal(validation.video.packets, mkvProtectedCopy.videoPackets);
    validation.aac = await compareMkvSustainedAac(probeMkvSustainedAac(fixture, { cwd: root, env }), probeMkvSustainedAac(output, { cwd: root, env }));
    assert.equal(validation.aac.packets, 289221); assert.equal(validation.aac.initialSkipSamples, mkvProtectedCopy.primingSamples);
    const codecHashes = async file => {
      const data = JSON.parse((await runNative(ffprobe, ["-v", "error", "-show_streams", "-show_data_hash", "sha256", "-show_entries",
        "stream=index,codec_name,extradata_size,extradata_hash:stream_tags=:stream_disposition=", "-of", "json", file], env)).stdout);
      return data.streams.filter(s => s.index < 2).map(s => {
        assert.match(s.extradata_hash, /^SHA256:[a-f0-9]{64}$/); assert.ok(s.extradata_size > 0 && s.extradata_size <= 262144);
        return { index: s.index, codec: s.codec_name, bytes: s.extradata_size, sha256: s.extradata_hash };
      });
    };
    validation.codecConfiguration = { source: await codecHashes(fixture), output: await codecHashes(output) };
    assert.deepEqual(validation.codecConfiguration.output, validation.codecConfiguration.source, "Codec initialization bytes changed");
    validation.aac.sourcePcm = await decodedPcm(fixture, env); validation.aac.outputPcm = await decodedPcm(output, env);
    assert.equal(validation.aac.outputPcm, validation.aac.sourcePcm, "Protected HE-AAC decoded PCM differs");
    assert.ok(validation.structure.durationDeltaSeconds < 0.05);
    const prior = baseline.priorCompleteVideo;
    if (canInheritCompleteProtectedVideo(prior, bytes, validation.outputSha256)) {
      validation.independentValidation = { ...prior, method: "prior complete video decode bound ONLY by entire current output byte identity; fresh packet/PCM/codec checks above" };
      validation.fullVideoDecode = false; validation.fullVideoDecodeInheritedThroughWholeOutputIdentity = true;
    } else {
      try {
        validation.completeVideo = await decodeFreshProtectedVideo(output, { cwd: root, env, expectedOutputBytes: bytes,
          onProgress: update => console.log(JSON.stringify(update)) });
      } catch (error) {
        validation.completeVideo = error.mkvFullDecodeEvidence ?? { status: "incomplete-independent-video-decode", errorName: error.name };
        validation.fullVideoDecode = false; throw error;
      }
      validation.fullVideoDecode = true; validation.fullVideoDecodeInheritedThroughWholeOutputIdentity = false;
    }
    validation.candidateGate = { passed: true }; return;
  }
  if (startupProtected || protectedRepeats || protectedFullDecode) {
    assert.equal(bytes, baseline.protectedReference.outputBytes);
    assert.equal(validation.outputSha256, baseline.protectedReference.outputSha256, "Protected repeat differs from independently validated full output");
    assert.ok(validation.structure.durationDeltaSeconds < 0.05);
    validation.independentValidation = { ...baseline.protectedReference, method: startupProtected
      ? "full disk-output SHA-256 equality to independently packet/PCM/full-video-decoded bytes, same source and deliberately different authenticated engine"
      : "full disk-output SHA-256 equality, same source and byte-exact rebuilt native engine" };
    if (startupProtected) validation.fullVideoDecodeInheritedThroughWholeOutputIdentity = true;
    if (protectedFullDecode) {
      try {
        validation.completeVideo = await decodeCompleteProtectedVideo(output, { cwd: root, env,
          onProgress: update => console.log(JSON.stringify(update)) });
      } catch (error) {
        validation.completeVideo = error.mkvFullDecodeEvidence ?? { status: "incomplete-independent-video-decode", errorName: error.name };
        validation.fullVideoDecode = false;
        throw error;
      }
      validation.fullVideoDecode = true;
    } else validation.fullVideoDecode = false;
    validation.candidateGate = { passed: true };
    return;
  }
  validation.video = await compareMkvVideoPackets(probeMkvVideoPackets(fixture, 0, { cwd: root, env }),
    probeMkvVideoPackets(output, 0, { cwd: root, env }), { sourceIndex: 0, outputIndex: 0 });
  assert.equal(validation.video.packets, mkvProtectedCopy.videoPackets);
  validation.aac = await compareMkvSustainedAac(probeMkvSustainedAac(fixture, { cwd: root, env }), probeMkvSustainedAac(output, { cwd: root, env }));
  assert.equal(validation.aac.initialSkipSamples, mkvProtectedCopy.primingSamples);
  validation.aac.sourcePcm = await decodedPcm(fixture, env);
  validation.aac.outputPcm = await decodedPcm(output, env);
  assert.equal(validation.aac.outputPcm, validation.aac.sourcePcm, "Protected HE-AAC decoded PCM differs");
  validation.decodedVideoSpans = [];
  for (const seconds of [0, 6170, 12337]) {
    const { stdout } = await runNative(ffmpeg, ["-v", "error", "-xerror", "-ss", String(seconds), "-threads", "1", "-i", output,
      "-t", "2", "-map", "0:v:0", "-f", "framehash", "-hash", "sha256", "-"], env);
    const frames = stdout.split(/\r?\n/).filter(line => /^\s*0\s*,/.test(line)).length;
    assert.equal(frames, 48, "Independent 2-second decode window must contain all 48 frames");
    validation.decodedVideoSpans.push({ seconds, frames });
  }
  assert.ok(validation.structure.durationDeltaSeconds < 0.05, "Protected duration differs by at least 50 ms");
  validation.fullVideoDecode = false;
  validation.candidateGate = { passed: true };
}

async function validateSustainedOutput(fixture, output, bytes, baseline, env, row) {
  const validation = row.validation = { outputSha256: await hashFile(output) };
  if (baseline.reference) {
    assert.equal(validation.outputSha256, baseline.reference.outputSha256, "Destination or repeat changed a fully validated MP4");
    assert.equal(bytes, baseline.reference.outputBytes);
    validation.independentValidation = "full SHA-256 identity to the independently decoded and packet-validated output";
    validation.candidateGate = { passed: true };
    return;
  }
  const inspected = await probe(output, env), streams = inspected.streams;
  assert.deepEqual(streams.map(s => s.codec_name), ["hevc", "aac"]);
  for (const [index, fields] of [[0, ["width", "height", "r_frame_rate", "pix_fmt"]], [1, ["sample_rate", "channels", "profile"]]]) {
    for (const field of fields) assert.equal(streams[index][field], baseline.probe.streams[index][field]);
    assert.equal(streams[index].nb_read_packets, baseline.probe.streams[index].nb_read_packets);
  }
  assert.match(inspected.format.format_name, /mp4/);
  validation.sourceDurationSeconds = Number(baseline.probe.format.duration);
  validation.outputDurationSeconds = Number(inspected.format.duration);
  validation.durationDeltaSeconds = Math.abs(validation.outputDurationSeconds - validation.sourceDurationSeconds);
  validation.serializedTimeline = await readMkvMp4TimelineBoxes(output, { sustained: true });
  assert.deepEqual(validation.serializedTimeline.tracks.map(t => [t.kind, t.editListPresent]), [["vide", true], ["soun", true]]);
  validation.video = await compareMkvVideoPackets(probeMkvVideoPackets(fixture, 0, { cwd: root, env }),
    probeMkvVideoPackets(output, 0, { cwd: root, env }), { sourceIndex: 0, outputIndex: 0 });
  validation.aac = await compareMkvSustainedAac(probeMkvSustainedAac(fixture, { cwd: root, env }), probeMkvSustainedAac(output, { cwd: root, env }));
  assert.equal(validation.video.packets, Number(streams[0].nb_read_packets));
  assert.equal(validation.aac.packets, Number(streams[1].nb_read_packets));
  assert.equal(validation.aac.initialSkipSamples, 1024);
  assert.equal(validation.serializedTimeline.tracks[1].edits[0].mediaTimeTicks, "1024");
  validation.aac.sourcePcm = baseline.sourcePcm;
  validation.aac.outputPcm = await decodedPcm(output, env);
  assert.equal(validation.aac.outputPcm, validation.aac.sourcePcm);
  await runNative(ffmpeg, ["-v", "error", "-xerror", "-threads", "1", "-i", output,
    "-map", "0:v:0", "-map", "0:a:0", "-f", "null", "-"], env, 180000);
  validation.fullDecode = true;
  assert.ok(validation.durationDeltaSeconds < 0.05, "Container duration differs by at least 50 ms");
  validation.candidateGate = { passed: true };
}

async function validateLoopSourceOutput(fixture, output, baseline, env, row) {
  if (largeScalingRepeats || headerProductionDirectScaling) {
    const v = row.validation = { outputSha256: await hashFile(output), outputProbe: await probeProtected(output, env) };
    assert.equal(row.metrics.outputBytes, baseline.largeReference.outputBytes);
    assert.equal(v.outputSha256, baseline.largeReference.outputSha256, "Scaling repeat changed EVERY-byte validated current-native output");
    assert.match(v.outputProbe.format.format_name, /mp4/);
    assert.deepEqual(v.outputProbe.streams.map(s => s.codec_name), ["hevc", "aac"]);
    for (const [index, fields] of [[0, ["profile", "width", "height", "pix_fmt", "sample_aspect_ratio", "color_space", "color_range", "color_primaries", "color_transfer", "extradata_size"]],
      [1, ["profile", "sample_rate", "channels", "channel_layout", "extradata_size"]]])
      for (const field of fields) assert.equal(v.outputProbe.streams[index][field], baseline.probe.streams[index][field]);
    v.serializedTimeline = await readMkvMp4TimelineBoxes(output, { scalingPrefix: true });
    assert.deepEqual(v.serializedTimeline.tracks.map(t => t.kind), ["vide", "soun"]);
    assert.ok(v.serializedTimeline.tracks.every(t => t.editListPresent && t.firstFragmentDecodeTimeTicks === "0"));
    assert.equal(v.serializedTimeline.tracks[1].edits[0].mediaTimeTicks, "1024");
    v.independentValidation = { ...baseline.largeReference,
      method: "every current source/output byte and SAME native build bound to fresh complete packet/clock/codec/video/PCM proof; no fresh native decode" };
    v.fullDecode = false; v.fullDecodedContentInheritedThroughWholeOutputIdentity = true;
    v.candidateGate = { passed: true }; return;
  }
  const v = row.validation = { outputSha256: await hashFile(output), outputProbe: await probe(output, env),
    sourcePacketHashes: baseline.packetHashes, outputPacketHashes: await packets(output, env) };
  assert.equal(v.outputPacketHashes, v.sourcePacketHashes, "Complete encoded streams changed");
  v.completeEncodedStreamHashesEqual = true;
  assert.deepEqual(v.outputProbe.streams.map(s => s.codec_name), ["hevc", "aac"]);
  for (const [index, fields] of [[0, ["profile", "width", "height", "pix_fmt", "sample_aspect_ratio", "color_space", "color_range", "color_primaries", "color_transfer", "extradata_size"]],
    [1, ["profile", "sample_rate", "channels", "channel_layout", "extradata_size"]]])
    for (const field of fields) assert.equal(v.outputProbe.streams[index][field], baseline.probe.streams[index][field], `Stream ${index} ${field} changed`);
  v.serializedTimeline = await readMkvMp4TimelineBoxes(output, { scalingPrefix: true });
  if (hevcKnownDts) {
    assert.deepEqual(v.serializedTimeline.tracks.map(t => t.kind), ["vide", "soun"]);
    assert.ok(v.serializedTimeline.tracks.every(t => t.editListPresent && t.firstFragmentDecodeTimeTicks === "0" && t.durationTicks === "0"));
    assert.equal(v.serializedTimeline.movie.durationTicks, "0");
    const audioTrack = v.serializedTimeline.tracks[1]; assert.equal(audioTrack.timeScale, 48000);
    assert.deepEqual(audioTrack.edits, [{ segmentDurationTicks: "0", mediaTimeTicks: "1024", mediaRateInteger: 1, mediaRateFraction: 0 }]);
  }
  v.video = await (hevcKnownDts ? compareMkvGapAwareVideoPackets : compareMkvVideoPackets)(probeMkvVideoPackets(fixture, 0, { cwd: root, env }),
    probeMkvVideoPackets(output, 0, { cwd: root, env }), { sourceIndex: 0, outputIndex: 0, sourceReorderDepth: baseline.probe.streams[0].has_b_frames });
  assert.equal(v.video.packets, largeScaling ? scalingCase.expectedVideoPackets : baseline.expectedVideoPackets ?? 576);
  v.aac = await compareMkvSustainedAac(probeMkvSustainedAac(fixture, { cwd: root, env }), probeMkvSustainedAac(output, { cwd: root, env }));
  assert.equal(v.aac.initialSkipSamples, 1024);
  if (headerProductionStaticSuspensionAb) {
    assert.match(v.outputProbe.format.format_name, /mp4/);
    assert.equal(v.aac.packets, Number(baseline.probe.streams[1].nb_read_packets));
  }
  if (largeScaling) {
    assert.equal(v.aac.packets, Number(baseline.probe.streams[1].nb_read_packets));
    const codec = async file => JSON.parse((await runNative(ffprobe, ["-v", "error", "-show_streams", "-show_data_hash", "sha256", "-show_entries",
      "stream=index,codec_name,extradata_size,extradata_hash:stream_tags=:stream_disposition=", "-of", "json", file], env)).stdout).streams;
    v.codecConfiguration = { source: await codec(fixture), output: await codec(output) };
    assert.deepEqual(v.codecConfiguration.source, v.codecConfiguration.output, "Scaling codec initialization bytes changed");
    assert.ok(v.codecConfiguration.source.every(s => /^SHA256:[a-f0-9]{64}$/.test(s.extradata_hash)));
    const options = { cwd: root, env, expectedSeconds: v.video.outputEndUs / 1e6,
      onProgress: update => console.log(JSON.stringify(update)) };
    try {
      if (near10GbScaling) {
        const video = baseline.probe.streams[0], audio = baseline.probe.streams[1];
        assert.equal(video.width, 1280); assert.equal(video.height, 720); assert.equal(video.pix_fmt, "yuv420p");
        assert.equal(audio.profile, "LC"); assert.equal(audio.sample_rate, "48000"); assert.equal(audio.channels, 1);
        const expectedAudioSamples = near10GbExpectedPcmSamples(v.aac.packets, v.aac.initialSkipSamples, v.aac.trailingDiscardSamples);
        v.sourceCompleteDecode = await decodeNear10GbContent(fixture, { ...options, expectedAudioSamples, expectedBytes: baseline.sourceBytes, role: "source" });
        v.outputCompleteDecode = await decodeNear10GbContent(output, { ...options, expectedAudioSamples, expectedBytes: row.metrics.outputBytes, role: "browser-output" });
      } else {
      v.sourceCompleteDecode = await decodeCompleteScalingContent(fixture, { ...options, expectedBytes: baseline.sourceBytes, role: "source" });
      v.outputCompleteDecode = await decodeCompleteScalingContent(output, { ...options, expectedBytes: row.metrics.outputBytes, role: "browser-output" });
      }
    } catch (error) { v.incompleteDecode = error.mkvScalingDecodeEvidence ?? null; throw error; }
    assert.equal(v.outputCompleteDecode.decodedVideoSha256, v.sourceCompleteDecode.decodedVideoSha256, "Complete scaling video pixels changed");
    assert.equal(v.outputCompleteDecode.decodedPcmSha256, v.sourceCompleteDecode.decodedPcmSha256, "Complete scaling PCM changed");
    v.completeDecodedVideoAndPcmEqual = true; v.fullDecode = true; v.candidateGate = { passed: true }; return;
  }
  v.sourcePcm = await decodedPcm(fixture, env); v.outputPcm = await decodedPcm(output, env);
  assert.equal(v.outputPcm, v.sourcePcm);
  if (hevcKnownDts) {
    const decode = async file => (await runNative(ffmpeg, ["-v", "error", "-xerror", "-threads", "1", "-noautorotate", "-i", file,
      "-map", "0:v:0", "-map", "0:a:0", "-c:v", "rawvideo", "-pix_fmt", "yuv420p", "-fps_mode", "passthrough",
      "-c:a", "pcm_s16le", "-f", "streamhash", "-hash", "sha256", "-"], env, headerProductionStaticSuspensionAb ? 180000 : 90000)).stdout.trim();
    v.sourceDecodedHashes = baseline.decodedHashes ??= await decode(fixture);
    v.outputDecodedHashes = await decode(output);
    assert.match(v.sourceDecodedHashes, /^0,v,SHA256=[a-f0-9]{64}\r?\n1,a,SHA256=[a-f0-9]{64}$/);
    assert.equal(v.outputDecodedHashes, v.sourceDecodedHashes, "Complete decoded video or PCM changed");
    v.completeDecodedVideoAndPcmEqual = true;
  }
  await runNative(ffmpeg, ["-v", "error", "-xerror", "-threads", "1", "-i", output, "-map", "0:v:0", "-map", "0:a:0", "-f", "null", "-"], env, headerProductionStaticSuspensionAb ? 180000 : 90000);
  v.fullDecode = true; v.candidateGate = { passed: true };
}
const assets = new Set();
for (const dir of ["assets", "engines"]) for (const name of await readdir(path.join(root, "dist/client", dir), { recursive: true }))
  if (!name.includes("..")) assets.add(`/${dir}/${name.replaceAll("\\", "/")}`);
for (const name of await readdir(path.join(root, "dist/client"))) assets.add("/" + name);
const directQualificationPage = "/?test=1&directory=1&mkv-direct=1";
const legacyDirectCorePath = /^\/engines\/remux\/within-direct\.(mjs|wasm)$/;
async function directQualificationHeaders(baseURL, verifiedWorkerAsset) {
  const response = await fetch(baseURL + verifiedWorkerAsset, { method: "HEAD", redirect: "error", signal: AbortSignal.timeout(10000) });
  assert.equal(response.status, 200);
  const headers = Object.fromEntries(["cross-origin-resource-policy", "cross-origin-embedder-policy", "cross-origin-opener-policy", "content-security-policy", "x-content-type-options"].map(name => [name, response.headers.get(name)]));
  assert.equal(headers["cross-origin-resource-policy"], "same-origin");
  assert.equal(headers["cross-origin-embedder-policy"], "require-corp");
  assert.equal(headers["cross-origin-opener-policy"], "same-origin");
  assert.match(headers["content-security-policy"] ?? "", /wasm-unsafe-eval/);
  assert.equal(headers["x-content-type-options"], "nosniff");
  return { ...headers, "cache-control": "no-store" };
}
async function createDirectPayloadCancellationFixture(runtime) {
  const source = path.join(root, mkvHevcRegressionFixture.file), file = path.join(runtime.directory, "within-test-mkv-direct-cancel.mkv");
  const loops = 24;
  assert.equal(await hashFile(source), mkvHevcRegressionFixture.sha256);
  await runNative(ffmpeg, ["-v", "error", "-n", "-copyts", "-stream_loop", String(loops - 1), "-i", source,
    "-map", "0", "-c", "copy", "-avoid_negative_ts", "disabled", "-fflags", "+bitexact", file], runtime.env);
  const bytes = (await lstat(file)).size, sourceProbe = await probe(file, runtime.env);
  assert.ok(bytes >= 128 * mib && bytes < 160 * mib);
  assert.equal(Number(sourceProbe.streams[0].nb_read_packets), loops * 288);
  assert.deepEqual(sourceProbe.streams.map(stream => stream.codec_name), ["hevc", "aac"]);
  return { file, bytes, sha256: await hashFile(file), loops, videoPackets: loops * 288, nativeToolUsedOnlyForFixtureGeneration: true };
}
function observeCorrectedDirectLaunches() {
  const original = Worker.prototype.postMessage, rows = [];
  Object.defineProperty(window, "__WITHIN_DIRECT_MKV_LAUNCHES__", { value: rows });
  Worker.prototype.postMessage = function (...args) {
    const [message] = args;
    if (message?.type === "start") {
      if (rows.length >= 8) throw new Error("Unexpected extra conversion job");
      rows.push({ profileId: message.profileId, corrected: message.correctedDirectMkv === true,
        ...(message.correctedDirectMkvInputWindow === true ? { inputWindow: true } : {}),
        ...(message.correctedDirectMkvBorrowedWrites === true ? { borrowedWrites: true } : {}),
        ...(message.correctedDirectMkvPipeline === true ? { pipeline: true } : {}),
        ...(message.correctedDirectMkvTransfer === true ? { slotTransfer: true } : {}),
        mode: message.destination?.mode, realFileHandle: message.destination?.handle instanceof FileSystemFileHandle,
        hasStagingName: Object.hasOwn(message.destination ?? {}, "stagingName"), fault: message.testFault ?? null });
    }
    return Reflect.apply(original, this, args);
  };
}
const stable = async (get, rows) => {
  const selected = [], deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    await get(); const last = rows.at(-1);
    if (last && last.sequence !== selected.at(-1)?.sequence) selected.push({ ...last, elapsedMs: Date.parse(last.timestamp) });
    const value = stableWindow(selected); if (value) return value;
    await pause(750);
  }
  throw new Error("Normal-service blank/idle/cleanup stable memory is unavailable");
};
const port = async () => {
  const socket = createServer();
  return new Promise((resolve, reject) => {
    socket.once("error", reject); socket.listen(0, "127.0.0.1", () => { const selected = socket.address().port;
      socket.close(error => error ? reject(error) : resolve(selected)); });
  });
};

async function arm(mode, fixture, fixtureRuntime, baseline, protectedJobs = 1) {
  const candidate = Boolean(baseline.candidate), staged = mode === "staged" || mode === "edit-list";
  const windowed = inputWindowAb && baseline.inputWindowMode === "window";
  const borrowing = borrowedSmall || (borrowWriteAb && baseline.writeTransferMode === "borrow");
  const pipeline = pipelineSmall || !!pipelineScale || baseline.schedule === "pipeline";
  const directMode = transferWriter ? "pipeline-transfer" : pipeline ? CORRECTED_DIRECT_MKV_PIPELINE_QUERY_VALUE :
    borrowing ? CORRECTED_DIRECT_MKV_BORROW_QUERY_VALUE : windowed ? CORRECTED_DIRECT_MKV_WINDOW_QUERY_VALUE : null;
  const privatePage = directMode ? `/?test=1&directory=1&mkv-direct=${directMode}` : directQualificationPage;
  const result = { mode, status: "running", requests: 0, workerResponses: 0, directEngineRequests: { module: 0, wasm: 0 }, forbiddenRequests: [], cases: [], failures: [] };
  if (pipelineCheck) result.schedule = pipeline ? "pipeline" : "serial";
  if (headerProductionStaticSuspensionAb) {
    result.suspensionMode = baseline.jspiExperiment ? "jspi" : "asyncify";
    result.fixtureSha256 = await hashFile(fixture);
    assert.equal(result.fixtureSha256, report.fixture.sha256);
    if (inputWindowAb) result.inputWindowMode = baseline.inputWindowMode;
    if (borrowWriteAb) result.writeTransferMode = baseline.writeTransferMode;
    console.log(JSON.stringify({ status: "starting-sustained-arm", suspension: result.suspensionMode,
      inputWindowMode: result.inputWindowMode, writeTransferMode: result.writeTransferMode, arm: report.arms.length + 1 }));
  }
  if (headerProductionDirectReadAb) {
    result.byobMode = baseline.byobMode;
    result.ioProfileModule = baseline.ioProfileModule.proof;
  }
  if (repeatJobs) result.plannedProtectedJobs = protectedJobs;
  if (largeScalingRepeats) result.nativeJournalMode = "every-100ms-native-row-in-finite-repeat-archive-no-thinning";
  if (candidate) result.engineResponses = { module: 0, wasm: 0 };
  report.arms.push(result);
  const runtime = await createOwnedRuntimeScratch(headerProductionStatic ? "mkv-static-delivery-" : "mkv-direct-reuse-");
  const env = { ...runtime.env, WRANGLER_SEND_METRICS: "false", NEXT_TELEMETRY_DISABLED: "1" };
  const samples = []; let server, chrome, identity, monitor, browser, page, timer, pending, activeAt, until, rejectStop, errorSeen, retention, losslessJournal;
  let burstRoleWitness, burstRoleSession, lifetimes;
  const scalingView = largeScaling && !largeScalingRepeats && !headerProductionDirectScaling ? createScalingSampleView() : null;
  if (headerProductionDirectScaling) result.nativeJournalMode = "every-100ms-native-row-in-finite-scale-archive-no-thinning";
  let scalingValidation = false;
  let protectedStarted, protectedTerminal;
  const protectedWindows = [];
  const duringConversion = time => !largeRun || protectedWindows.some(w => time >= w.start && (w.end === undefined || time <= w.end));
  let startupCancellation;
  const stop = new Promise((_, reject) => { rejectStop = reject; }); void stop.catch(() => {});
  const fail = error => { errorSeen ??= error; rejectStop(error); };
  const guard = work => Promise.race([stop, work]);
  const drain = () => pending ??= (async () => {
    if (!monitor) return;
    const batch = await monitor.drain(); assert.equal(batch.overflow, false);
    if (losslessJournal) await losslessJournal.appendBatch({ ...batch, samples: batch.samples.map(s => ({ ...s,
      phase: activeAt === undefined ? "baseline" : duringConversion(Date.parse(s.timestamp)) ? "conversion" : scalingValidation ? "independent-validation" : "cleanup" })) });
    const view = scalingView ? scalingView.select(batch, { validation: scalingValidation, duringConversion }) : batch.samples;
    assert.ok(samples.length + view.length <= (largeScaling ? 20000 : protectedFullDecode || headerProtected ? 20000 : protectedMode ? 9000 : headerProductionStaticSuspensionAb ? 7500 : 3000), "Finite native journal"); samples.push(...view);
    // Start a diagnostic query without awaiting it. Budget failure still
    // triggers the same cancellation on the same native batch.
    try { burstRoleWitness?.observe(batch.samples, time => duringConversion(time)); }
    catch { result.burstRoleWitnessUnavailable = true; }
    if (activeAt !== undefined) for (const row of batch.samples) {
      if (Date.parse(row.timestamp) >= activeAt && (until === undefined || Date.parse(row.timestamp) <= until) && duringConversion(Date.parse(row.timestamp)) && row.privateBytes !== null &&
          (row.privateBytes - result.blank.privateBytes) / 1048576 > report.peakLimitMiB) fail(new Error("Unchanged 250 MiB whole-Chromium gate exceeded"));
    }
  })().finally(() => { pending = null; });
  try {
    result.host = await inspectStressHostMemory(); assert.equal(result.host.safeToStart, true);
    const overlay = staged || headerProductionDirect ? null : await buildMkvDirectReuseOverlay({ root, directory: runtime.directory, mode });
    if (overlay) result.overlay = overlay.proof;
    else {
      const names = [...assets].filter(name => /^\/assets\/conversion\.worker-[\w-]+\.js$/.test(name)); assert.equal(names.length, 1);
      const workerSha256 = await hashFile(path.join(root, "dist/client", names[0].slice(1)));
      if (headerProductionDirect) {
        const built = await readFile(path.join(root, "dist/client", names[0].slice(1)));
        assert.equal(sha(built), workerSha256);
        if (transferWriter) {
          const files = [...assets].filter(f => /^\/assets\/mkv-transfer\.worker-[\w-]+\.js$/.test(f));
          assert.equal(files.length, 1);
          const [asset] = files;
          assert.ok(built.includes(asset), "The converter must reference the exact nested writer");
          const file = path.join(root, "dist/client", asset.slice(1));
          result.fileWorker = { asset, sha256: await hashFile(file), bytes: (await lstat(file)).size };
          if (transferOriginal || transferScale) assert.deepEqual(result.fileWorker, baseline.productionDirectRecoveryReference.fileWorker);
        }
        if (headerProductionDirectOriginal) assert.equal(workerSha256, baseline.productionDirectRecoveryReference.workerSha256);
        if (headerProductionDirectScaling) assert.equal(workerSha256, baseline.productionDirectRecoveryReference.workerSha256);
        for (const pathname of baseline.candidate.assets.keys()) {
          assert.ok(built.includes(pathname), "Production build lacks the dedicated corrected core binding");
          assert.ok(!assets.has(pathname), "Private qualification core must not ship in the public build");
        }
      } else assert.equal(workerSha256, baseline.productionWorkerSha256 ?? baseline.retained.arms[0].overlay.releaseWorkerSha256);
      result.releaseWorker = { asset: names[0], sha256: workerSha256, overrides: false, requests: 0 };
    }
    result.browser = await inspectQualificationBrowser(); assertQualificationBrowserPinsEqual(result.browser, baseline.browser);
    const packageLayout = headerProductionStatic ? await stagePrivateMkvStaticPackage({ root, directory: runtime.directory, jspiExperiment: baseline.jspiExperiment }) : null;
    server = await startOwnedProductionTestServer({ root, directory: runtime.directory, env, port: await port(), useOwnedMkvPackage: headerProductionStatic });
    result.serverLaunch = server.launchRecord;
    let directHeaders;
    if (headerStagedIntegration || headerProductionDirect) {
      if (headerStagedIntegration) assert.ok(staged && !overlay);
      else assert.ok(!staged && !overlay && candidate);
      const workerFile = path.join(root, "dist/client", result.releaseWorker.asset.slice(1));
      result.productionWorkerBinding = await verifyProductionWorkerBinding({ baseURL: server.baseURL, asset: result.releaseWorker.asset,
        expectedBytes: (await lstat(workerFile)).size, expectedSha256: result.releaseWorker.sha256 });
      if (transferWriter) {
        const { asset, sha256, bytes } = result.fileWorker;
        result.fileWorkerBinding = await verifyMkvTransferBinding({ baseURL: server.baseURL, asset,
          expectedBytes: bytes, expectedSha256: sha256 });
      }
      if (headerProductionDirect) {
        result.productionPageBinding = { ...await verifyServedMkvConverterPage(root, server.baseURL), browserResponses: 0 };
        if (baseline.productionDirectRecoveryReference) assertMkvRecoveryPage(result.productionPageBinding, baseline.productionDirectRecoveryReference);
      }
      if (headerProductionStatic) {
        assert.deepEqual(packageLayout.qualifiedBuild, { head: baseline.candidate.proof.head, runId: baseline.candidate.proof.runId });
        if (baseline.jspiExperiment) assert.deepEqual(packageLayout.experimentalBuild, baseline.jspiExperiment.proof.job);
        result.staticPackage = { snapshot: packageLayout.snapshot, assets: await verifyPrivateMkvStaticAssets(server.baseURL, packageLayout),
          browserResponseBodiesOverridden: 0, ...(baseline.jspiExperiment ? { experimentalBuild: packageLayout.experimentalBuild } : {}) };
      } else if (headerProductionDirect) directHeaders = await directQualificationHeaders(server.baseURL, result.releaseWorker.asset);
    }
    const profile = path.join(runtime.directory, "profile");
    result.launch = ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "about:blank"];
    if (alternativeBrowser) await writeFile(path.join(runtime.directory, "browser-launch-intent.json"),
      JSON.stringify({ executable: result.browser.launcher.path, args: result.launch, browserId: alternativeBrowser }), { flag: "wx" });
    chrome = spawn(result.browser.launcher.path, result.launch, { cwd: root, env, windowsHide: true, stdio: "ignore" });
    chrome.on("error", fail);
    identity = await queryReliableProcessIdentity(chrome.pid); assert.ok(identity); result.identity = identity;
    if (alternativeBrowser) await writeFile(path.join(runtime.directory, "browser-launch-birth.json"), JSON.stringify(identity), { flag: "wx" });
    monitor = transferWriter ? await startCensusMonitor(chrome.pid, runtime)
      : await startClassifiedChromiumMemoryMonitor(chrome.pid, runtime.directory, 100);
    if (scalingView) losslessJournal = await createLosslessNativeMemoryJournal(chrome.pid, path.join(runtime.directory, "scaling-native.ndjson"));
    let debugPort;
    for (let attempt = 0; attempt < 45 && !debugPort; attempt++) {
      try { debugPort = /^(\d+)\r?\n/.exec(await readFile(path.join(profile, "DevToolsActivePort"), "utf8"))?.[1]; }
      catch (error) { if (error.code !== "ENOENT") throw error; }
      if (!debugPort) await pause(250);
    }
    assert.ok(debugPort); browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`);
    const context = browser.contexts()[0];
    if (alternativeBrowser) {
      assert.equal(browser.contexts().length, 1);
      page = selectTimedTextBlankPage(context.pages());
    } else {
      page = context.pages()[0]; await page.goto("about:blank");
    }
    result.blank = await stable(drain, samples);
    if (transferLifetime) {
      const debugPath = (await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).trim().split(/\r?\n/)[1];
      assert.match(debugPath, /^\/devtools\/browser\/[a-f0-9-]+$/);
      lifetimes = await observeMkvWorkerLifetimes({ browser, page, origin: server.baseURL,
        socketUrl: `ws://127.0.0.1:${debugPort}${debugPath}` });
      result.workerLifetimes = lifetimes.record;
    }
    if (headerProductionStaticRepeats) {
      try {
        burstRoleSession = await browser.newBrowserCDPSession();
        const blankRow = samples.findLast(s => s.timestamp === result.blank.lastTimestamp && s.privateBytes !== null && Array.isArray(s.processes));
        burstRoleWitness = createChromiumBurstRoleWitness({ rootPid: identity.pid, blankRow, query: () => burstRoleSession.send("SystemInfo.getProcessInfo") });
      } catch {
        result.burstRoleWitnessUnavailable = true;
      }
    }
    if (transferWriter) {
      const events = result.fileWorkerEvents = { created: 0, closed: 0 };
      page.on("worker", worker => {
        if (worker.url() !== server.baseURL + result.fileWorker.asset) return;
        events.created++;
        worker.once("close", () => events.closed++);
      });
    }
    if (inspectStaticMedia || pipelineCheck) {
      const inspectors = [...assets].filter(name => /^\/assets\/media-source-inspection\.worker-[\w-]+\.js$/.test(name));
      assert.equal(inspectors.length, 1, "Expected one compiled media inspection worker");
      const [asset] = inspectors;
      const inspection = result.mediaInspection = { asset, sha256: await hashFile(path.join(root, "dist/client", asset.slice(1))), created: 0, closed: 0 };
      page.on("worker", worker => {
        if (worker.url() !== server.baseURL + asset) return;
        inspection.created++;
        worker.once("close", () => inspection.closed++);
      });
    }
    if (traceInputLifecycle || traceSuspensionCleanup) {
      const trace = result.inputLifecycleTrace = { workers: [], phaseEvidenceIsNotAcceptance: true };
      page.on("worker", worker => {
        if (worker.url() !== server.baseURL + result.releaseWorker.asset) return;
        if (trace.workers.length >= 16) { fail(new Error("Too many observed conversion worker lifetimes")); return; }
        const row = { appearedAt: Date.now(), closedAt: null };
        trace.workers.push(row);
        worker.once("close", () => { row.closedAt = Date.now(); });
      });
    }
    await context.addInitScript(`window.__WITHIN_AUDIO_VALIDATION_CHUNK__=(${encodeBoundedValidationChunk.toString()});`);
    if (headerProductionDirect) await context.addInitScript(observeCorrectedDirectLaunches);
    if (headerProductionStaticListenerCensus) {
      result.listenerRegistrationCensus = {};
      await context.addInitScript(installPageListenerCensus);
    }
    const captureListenerCalls = async phase => {
      if (!headerProductionStaticListenerCensus) return;
      result.listenerRegistrationCensus[phase] = await guard(page.evaluate(() => {
        const state = window.__WITHIN_TEST__?.getState();
        return { at: Date.now(), jobState: state?.jobState ?? null, outputBytes: state?.metrics?.outputBytes ?? null,
          calls: window.__WITHIN_PAGE_LISTENER_CENSUS__() };
      }));
    };
    if (headerProductionDirect) context.on("response", response => {
      const url = response.url(), pathname = new URL(url).pathname;
      if (result.productionPageBinding && url === `${server.baseURL}/${result.productionPageBinding.relative}`) {
        if (response.status() === 200 && !response.fromServiceWorker()) result.productionPageBinding.browserResponses++;
        else if (response.status() !== 304 || response.fromServiceWorker()) fail(new Error("Converter page bundle was not delivered by the production server"));
      }
      if (!headerProductionStatic) return;
      if (url !== server.baseURL + pathname || !baseline.candidate.assets.has(pathname)) return;
      try {
        const role = pathname.endsWith(".wasm") ? "wasm" : "module", headers = response.headers();
        assert.equal(response.status(), 200); assert.equal(response.fromServiceWorker(), false);
        assert.equal(headers["cross-origin-resource-policy"], "same-origin");
        assert.equal(headers["cross-origin-embedder-policy"], "require-corp");
        assert.match(headers["content-type"], role === "wasm" ? /^application\/wasm(?:;|$)/ : /^(?:text|application)\/javascript(?:;|$)/);
        result.engineResponses[role]++;
      } catch (error) { fail(error); }
    });
    await context.route("**/*", async route => {
      const request = route.request(), method = request.method(), url = request.url();
      let frameUrl = null; try { frameUrl = request.frame()?.url() ?? null; } catch { /* worker-owned */ }
      const kind = classifyPrivateRequest({ method, url, frameUrl, serviceWorkerUrl: request.serviceWorker?.()?.url() ?? null,
        postData: ["GET", "HEAD"].includes(method) ? request.postData() : "blocked-non-read" }, server.baseURL);
      const faultUrl = server.baseURL + "/?test=1&directory=1&fault=write";
      const pathname = new URL(url).pathname;
      const privateCore = headerProductionDirect && kind === "app-static" && candidate &&
        baseline.candidate.assets.has(pathname) && url === server.baseURL + pathname && method === "GET";
      const directPage = headerProductionDirect && (url === server.baseURL + privatePage || url === server.baseURL + privatePage + "&fault=write");
      if (++result.requests > 256 || !(kind === "browser-local" || kind === "app-static" &&
          (url === faultUrl || privateCore || directPage || isCompatibilityStaticPath(url, server.baseURL, assets))) ||
          (headerProductionDirect && kind === "app-static" && legacyDirectCorePath.test(pathname))) {
        if (result.forbiddenRequests.length < 16) result.forbiddenRequests.push({ method, kind, urlSha256: sha(url) });
        fail(new Error("Request outside exact built-asset/privacy policy")); await route.abort();
      } else if (privateCore) {
        try {
          const role = pathname.endsWith(".wasm") ? "wasm" : "module";
          assert.ok(++result.directEngineRequests[role] <= 16);
          if (headerProductionStatic) { await route.continue(); return; }
          const tool = baseline.candidate.assets.get(pathname);
          const body = headerProductionDirectIoProfile && role === "module" ? baseline.ioProfileModule.body : tool.body;
          await route.fulfill({ status: 200, headers: directHeaders, body, contentType: tool.type });
          result.engineResponses[role]++;
        } catch (error) { fail(error); await route.abort().catch(() => {}); }
      } else if (!headerProductionStatic && candidate && kind === "app-static" && baseline.candidate.assets.has(pathname)) {
        try {
          const pathname = new URL(url).pathname, tool = baseline.candidate.assets.get(pathname);
          const role = pathname.endsWith(".wasm") ? "wasm" : "module";
          assert.equal(method, "GET"); assert.equal(url, server.baseURL + pathname);
          assert.ok(++result.directEngineRequests[role] <= 16);
          const response = await route.fetch({ maxRedirects: 0 });
          try {
            assert.equal(response.status(), 200);
            const headers = response.headers();
            assert.equal(headers["cross-origin-resource-policy"], "same-origin");
            assert.equal(headers["cross-origin-embedder-policy"], "require-corp");
            for (const header of ["content-encoding", "content-length", "etag", "last-modified"]) delete headers[header];
            headers["cache-control"] = "no-store";
            if (role === "wasm" && startupCancellation) {
              const gate = startupCancellation;
              assert.equal(gate.hits++, 0, "Cancel control holds exactly one authenticated Wasm response");
              gate.arrive();
              await gate.resume;
            }
            await route.fulfill({ response, headers, body: tool.body, contentType: tool.type });
            result.engineResponses[role]++;
          } finally { await response.dispose(); }
        } catch (error) { fail(error); await route.abort().catch(() => {}); }
      } else if (overlay && url === server.baseURL + overlay.requestedAsset) {
        try {
          assert.equal(method, "GET"); assert.ok(result.workerResponses < 16);
          const response = await route.fetch({ maxRedirects: 0 });
          try {
            assert.equal(response.status(), 200); const headers = response.headers();
            assert.equal(headers["cross-origin-embedder-policy"], "require-corp");
            assert.equal(headers["cross-origin-resource-policy"], "same-origin");
            assert.equal(headers["cross-origin-opener-policy"], "same-origin");
            assert.match(headers["content-security-policy"], /wasm-unsafe-eval/);
            delete headers["content-encoding"]; delete headers["content-length"]; delete headers.etag;
            headers["cache-control"] = "no-store";
            await route.fulfill({ response, headers, path: overlay.file, contentType: "text/javascript" }); result.workerResponses++;
          } finally { await response.dispose(); }
        } catch (error) { fail(error); await route.abort().catch(() => {}); }
      } else {
        if (result.releaseWorker && url === server.baseURL + result.releaseWorker.asset) result.releaseWorker.requests++;
        if (url === server.baseURL + "/engines/remux/within-direct.mjs") result.directEngineRequests.module++;
        if (url === server.baseURL + "/engines/remux/within-direct.wasm") result.directEngineRequests.wasm++;
        await route.continue();
      }
    });
    const open = async (fault = false) => {
      await guard(page.goto(server.baseURL + (headerProductionDirect ? privatePage : "/?test=1&directory=1") + (fault ? "&fault=write" : "")));
      await guard(page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready", undefined, { timeout: 20000 }));
      assert.ok(await page.evaluate(() => crossOriginIsolated));
      if (jspiArtifact) assert.ok(await page.evaluate(() => typeof WebAssembly.Suspending === "function" && typeof WebAssembly.promising === "function"), "Default browser runtime lacks JSPI; do not change flags");
    };
    const entries = () => page.evaluate(async protectedMode => {
      const directory = await navigator.storage.getDirectory(), found = [];
      for await (const [name, handle] of directory.entries()) {
        if (name.startsWith("within-") || (protectedMode && name === "test.mp4")) { if (found.length >= 16 || handle.kind !== "file") throw new Error("Unexpected OPFS entries");
          found.push({ name, bytes: (await handle.getFile()).size }); }
      }
      return found;
    }, protectedMode);
    const remove = name => page.evaluate(async name => (await navigator.storage.getDirectory()).removeEntry(name), name);
    await open(); result.loaded = await stable(drain, samples);
    if (lifetimes) {
      await lifetimes.capture("loaded");
      assert.equal(lifetimes.record.phases[0].readers.length, 1);
    }
    if (headerProtectedRetention || headerProductionStaticRetention) {
      const debugPath = (await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).trim().split(/\r?\n/)[1];
      assert.match(debugPath, /^\/devtools\/browser\/[a-f0-9-]+$/);
      retention = await createMkvRetentionDiagnostic({ root, reportBase: path.join(root, "outputs/reports",
        `${stamp}-${headerProductionStaticRetention ? "mkv-static-renderer" : "mkv-retention"}`),
        socketUrl: `ws://127.0.0.1:${debugPort}${debugPath}`, origin: server.baseURL, browser, page,
        getProcesses: async () => { await drain(); const row = samples.findLast(s => s.privateBytes !== null && Array.isArray(s.processes)); assert.ok(row); return row.processes; } });
      assert.equal((await retention.capture("loaded-before-media", true)).error, null);
      await captureListenerCalls("loaded");
    }
    activeAt = Date.now();
    timer = setInterval(() => void drain().catch(fail), 500);
    async function job(fault = false, cancel = false) {
      assert.ok(!largeRun || (!fault && !cancel), "Large acceptance jobs do not use the small adverse cases");
      if (headerProductionStaticSuspensionAb) assert.ok(!fault && !cancel && result.cases.length === 0,
        "Each matched suspension arm allows exactly one success-path job");
      const selected = headerProductionDirectSmall && cancel ? baseline.cancellationFixture.file : fixture;
      if ((pipelineScale || transferLifetime) && result.cases.length) await page.getByTestId("file-input").evaluate(input => { input.value = ""; });
      const row = { fault, selection: await guard(protectedMode ? selectExactLocalOriginal(page, selected) : selectOwnedLocalBrowserFile(page, selected, fixtureRuntime.directory)) };
      if (lifetimes) {
        row.pageStart = await page.evaluate(() => performance.timeOrigin);
        if (result.cases.length) {
          assert.equal(row.pageStart, result.cases[0].pageStart);
          await guard(page.waitForFunction(() => window.__WITHIN_TEST__?.getState().jobState === "idle"));
          assert.equal(await page.evaluate(() => window.__WITHIN_TEST__.getState().workerStatus), "standby");
        }
      }
      if (inspectStaticMedia || pipelineCheck) {
        await guard(page.getByTestId("media-inspection-status").getByText(/These stream facts came from bounded local header reads/).waitFor({ state: "attached", timeout: 10000 }));
        row.mediaInspectionRendered = true;
      }
      if (protectedMode) report.originalMediaSelected = row.selection.completeOriginalSelected;
      if (cancel) row.cancel = sustained || headerProductionDirectSmall ? "after-positive-destination-writes" : "during-authenticated-wasm-load-before-native-packets";
      result.cases.push(row);
      if (retention) assert.equal((await retention.capture(`job-${result.cases.length}-before`)).error, null);
      await guard(page.locator('[data-testid="format-select"]').selectOption(profileId));
      await captureListenerCalls("beforeStart");
      if (traceInputLifecycle || headerProductionStaticSuspensionAb) row.inputLifecycleWindow = { clickStartedAt: Date.now(), terminalObservedAt: null, outputRemovedAt: null };
      if (cancel && (sustained || headerProductionDirectSmall)) {
        await guard(page.locator('[data-testid="convert-button"]').click());
        const minimumBytes = headerProductionDirectSmall ? 65536 : 2 * mib;
        const maximumBytes = headerProductionDirectSmall ? Math.floor(baseline.cancellationFixture.bytes * 0.8) : baseline.reference.outputBytes;
        const observed = await guard(page.waitForFunction(({ staged, maximumBytes, minimumBytes }) => {
          const state = window.__WITHIN_TEST__?.getState(), outputBytes = state?.metrics?.outputBytes ?? 0;
          if (["complete", "error", "cancelled"].includes(state?.jobState)) return { missed: true, state: state.jobState, outputBytes, phase: state.phase };
          if (state?.jobState !== "running" || outputBytes < minimumBytes || outputBytes >= maximumBytes || !state.metrics.maxWriteChunkBytes ||
              (staged && state.phase !== "Copying staged MP4 to selected destination")) return false;
          const button = [...document.querySelectorAll("button")].find(b => b.textContent.trim() === "Cancel safely" && !b.disabled);
          if (!button) return false;
          button.click();
          return { outputBytes, phase: state.phase };
        }, { staged, maximumBytes, minimumBytes }, { timeout: 20000 }));
        row.cancellationBefore = await observed.jsonValue(); await observed.dispose();
        assert.ok(!row.cancellationBefore.missed, "Conversion finished before the harness observed cancellable payload");
        assert.ok(row.cancellationBefore.outputBytes >= minimumBytes && row.cancellationBefore.outputBytes < maximumBytes);
      } else if (cancel) {
        assert.ok(exactAacCandidate && candidate && !fault && !startupCancellation);
        const arrival = Promise.withResolvers(), resume = Promise.withResolvers();
        startupCancellation = { hits: 0, arrive: arrival.resolve, resume: resume.promise, release: resume.resolve };
        const timeout = new AbortController();
        try {
          await guard(page.locator('[data-testid="convert-button"]').click());
          await guard(Promise.race([arrival.promise, pause(12000, null, { signal: timeout.signal }).then(() => { throw new Error("Candidate Wasm request not observed during cancellation control"); })]));
          const state = await page.evaluate(() => window.__WITHIN_TEST__.getState());
          assert.equal(state.jobState, "running");
          assert.equal(state.metrics?.outputBytes ?? 0, 0);
          row.cancellationBefore = { jobState: state.jobState, outputBytes: 0, wasmResponseHeld: true };
          await guard(page.getByRole("button", { name: "Cancel safely", exact: true }).click({ timeout: 10000 }));
        } finally {
          timeout.abort(); resume.resolve(); startupCancellation = null;
        }
      } else {
        if (largeRun || transferLifetime) {
          protectedStarted = Date.now(); protectedTerminal = undefined;
          row.conversionWindow = { start: protectedStarted };
          protectedWindows.push(row.conversionWindow);
        }
        await guard(page.locator('[data-testid="convert-button"]').click());
      }
      if (lifetimes) {
        const trigger = await guard(page.waitForFunction(() => {
          const state = window.__WITHIN_TEST__?.getState();
          return (state?.jobState === "running" && state.metrics?.outputBytes > 0) ||
            ["complete", "error", "cancelled"].includes(state?.jobState) ? state.jobState : false;
        }, undefined, { timeout: 10000 }));
        try { row.writerObservedState = await trigger.jsonValue(); }
        finally { await trigger.dispose(); }
        if (row.writerObservedState === "running") await lifetimes.capture(result.cases.length + "-writing");
      }
      if (headerProductionStaticRetention) {
        const observed = await guard(page.waitForFunction(() => {
          const s = window.__WITHIN_TEST__?.getState(), outputBytes = s?.metrics?.outputBytes ?? 0;
          if (s?.jobState === "running" && outputBytes >= 1073741824) return { state: s.jobState, outputBytes };
          if (["complete", "error", "cancelled"].includes(s?.jobState)) return { state: s.jobState, outputBytes };
          return false;
        }, undefined, { timeout: 90000 }));
        row.rendererCheckpointTrigger = await observed.jsonValue(); await observed.dispose();
        if (row.rendererCheckpointTrigger.state === "running") {
          await captureListenerCalls("activeAfter1GiB");
          const checkpoint = await guard(retention.capture("active-after-1gib", true));
          row.rendererCheckpointActive = checkpoint.error === null && checkpoint.state?.jobState === "running";
        }
      }
      await guard(page.waitForFunction(() => ["complete", "error", "cancelled"].includes(window.__WITHIN_TEST__?.getState().jobState), undefined, { timeout: largeRun || headerProductionStaticSuspensionAb ? 180000 : 45000 }));
      if (largeRun || transferLifetime) { protectedTerminal = Date.now(); row.conversionWindow.end = protectedTerminal; }
      if (lifetimes) await lifetimes.capture(result.cases.length + "-terminal");
      if (traceInputLifecycle || headerProductionStaticSuspensionAb) row.inputLifecycleWindow.terminalObservedAt = Date.now();
      const state = await page.evaluate(() => window.__WITHIN_TEST__.getState()); row.state = state.jobState; row.metrics = state.metrics;
      if (transferWriter && row.state === "complete") {
        row.terminalWorker = state.workerStatus;
        assert.equal(row.terminalWorker, "standby");
        assert.equal(await page.getByText("Conversion worker starts on demand", { exact: true }).count(), 1);
      }
      if (traceInputLifecycle || headerProductionStaticSuspensionAb) {
        const life = row.metrics?.mkvInputLifecycle;
        assert.ok(life && life.opened > 0 && life.released === life.opened && life.releaseFailures === 0, "Every opened worker BYOB reader must release");
        const times = [row.inputLifecycleWindow.clickStartedAt, life.nativeReadyAt, life.nativeSettledAt, life.inputFinalizedAt, row.inputLifecycleWindow.terminalObservedAt];
        assert.ok(times.every((t, index) => Number.isSafeInteger(t) && (!index || t >= times[index - 1])), "Worker lifecycle clocks must be ordered");
      }
      if (headerProductionDirect) {
        const observed = await page.evaluate(() => window.__WITHIN_DIRECT_MKV_LAUNCHES__);
        assert.equal(observed.length, repeatJobs || transferLifetime ? result.cases.length : 1, "Exactly one production worker launch per job in this page");
        row.destination = observed.at(-1);
        assert.deepEqual(row.destination, { profileId, corrected: true, mode: "handle", realFileHandle: true, hasStagingName: false,
          fault: fault ? "write" : null, ...(windowed ? { inputWindow: true } : {}), ...(borrowing ? { borrowedWrites: true } : {}),
          ...(pipeline ? { pipeline: true } : {}), ...(transferWriter ? { slotTransfer: true } : {}) });
        if (transferWriter) {
          const t = row.metrics?.mkvOutputTransfer;
          assert.ok(t?.slotWorker?.stopped && t.slotWorker.sent > 0);
          assert.equal(t.slotWorker.sent, t.slotWorker.returned);
          assert.equal(t.slotWorker.slotBytes, 1048576);
          assert.equal(t.slotWorker.sent, t.pipeline.submitted);
          assert.ok(t.packing?.callbacks > 0, "All transfer cases must exercise the packed slot");
          assert.equal(t.packing.full + t.packing.tails, t.slotWorker.sent);
          const reads = t.minimumReads;
          assert.ok(reads && reads.calls > 0 && reads.bytes === row.metrics.mediaReadBytes);
          assert.ok(reads.maxBytes <= 262144 && reads.maxBytes === row.metrics.maxReadChunkBytes);
          assert.equal(reads.allocations, 1);
          assert.equal(reads.short, 0, "Minimum-size reads must reach the requested extent");
          if (row.state === "complete") {
            assert.equal(t.packing.discardedBytes, 0);
            assert.ok(t.packing.callbacks > t.slotWorker.sent, "Expected fewer handoffs than native callbacks");
          }
          assert.equal(row.metrics.activeWorkerCount, 2);
        }
        if (pipelineCheck) {
          const transfer = row.metrics?.mkvOutputTransfer;
          assert.equal(transfer?.strategy, "copy");
          assert.equal(transfer.borrowedBytes, 0);
          assert.equal(Boolean(transfer.pipeline), pipeline);
          assert.deepEqual([row.metrics.pendingOperations, row.metrics.queuedBytes], [0, 0]);
          if (pipeline && row.state === "complete") {
            const p = transfer.pipeline;
            assert.ok(p.readsDuringWrite > 0 && p.submitted > 1);
            assert.equal(p.completed, p.submitted);
            assert.equal(p.completedBytes, transfer.copiedBytes);
            assert.ok(p.completedBytes >= row.metrics.outputBytes);
          }
          if (pipeline && fault) assert.equal(transfer.pipeline.completed, 0);
        }
        if (borrowedSmall || borrowWriteAb) {
          const transfer = row.metrics?.mkvOutputTransfer;
          assert.equal(transfer?.strategy, borrowing ? "borrow" : "copy");
          assert.equal(transfer[borrowing ? "copiedBytes" : "borrowedBytes"], 0);
          if (!fault) assert.ok(transfer[borrowing ? "borrowedBytes" : "copiedBytes"] >= row.metrics.outputBytes && row.metrics.outputBytes > 0);
        }
        if (inputWindowAb) {
          const input = row.metrics?.mkvInputWindow;
          if (windowed) {
            assert.equal(input?.limitBytes, MKV_INPUT_STREAM_BYTES);
            assert.equal(input.maximumBlobSpanBytes, MKV_INPUT_STREAM_BYTES);
            assert.ok(input.boundaryReopens > 0 && input.maximumReadBytes > 0 && input.maximumReadBytes <= 262144);
          } else assert.equal(input, undefined, "Control must keep the previous tail-to-EOF reader");
        }
        assert.equal(state.opfsName, null);
        for (const field of ["scratchBytes", "peakScratchBytes", "maxScratchReadChunkBytes", "maxScratchWriteChunkBytes"]) assert.equal(row.metrics?.[field] ?? 0, 0, field);
      }
      if (headerProductionDirectIoProfile && row.state === "complete") {
        try {
          row.ioProfileRaw = extractMkvIoProfile(state.warnings);
          row.ioProfile = readMkvIoProfile(state.warnings, row.metrics, baseline.sourceBytes);
        } catch (error) { row.ioProfileFailure = String(error).slice(0, 512); }
      }
      if (retention) assert.equal((await retention.capture(`job-${result.cases.length}-terminal`)).error, null);
      row.error = typeof state.error === "string" ? state.error.slice(0, 2048) : null;
      row.phase = typeof state.phase === "string" ? state.phase.slice(0, 256) : null;
      if (terminalDiagnostic) {
        assert.equal(row.state, "error"); assert.ok(row.error); assert.equal(row.metrics.outputBytes, 0);
        row.diagnosticTerminalCaptured = true;
        throw new Error(`Diagnostic-only engine refusal, not acceptance: ${row.error}`);
      }
      const leftovers = await entries(); assert.ok(leftovers.every(item => !item.name.startsWith("within-stage-")));
      if (fault || cancel) {
        if (fault) { assert.equal(row.state, "error"); assert.match(state.error, /destination rejected a bounded write/); }
        else {
          assert.equal(row.state, "cancelled"); assert.equal(state.opfsName, null);
          assert.equal(row.metrics?.queuedBytes ?? 0, 0); assert.equal(row.metrics?.pendingOperations ?? 0, 0);
        }
        assert.ok(leftovers.every(item => item.name.startsWith("within-test-") && item.bytes === 0));
        row.onlyEmptyPlaceholders = true;
        for (const item of leftovers) await remove(item.name);
      } else {
        assert.equal(row.state, "complete"); assert.equal(state.opfsName, null);
        assert.deepEqual(state.batchOutputNames, [protectedMode ? "test.mp4" : `${syntheticName}.mp4`]); const name = state.batchOutputNames[0];
        if (near10GbScaling) assertNear10GbExtent(row.metrics.outputBytes);
        else if (largeScaling) assertLargeScalingExtent(row.metrics.outputBytes);
        else if (protectedMode) assert.ok(row.metrics.outputBytes >= mkvProtectedCopy.minOutputBytes && row.metrics.outputBytes <= mkvProtectedCopy.maxOutputBytes);
        else if (sustained || headerProductionStaticSuspensionAb) assert.ok(row.metrics.outputBytes >= minSustainedBytes && row.metrics.outputBytes <= maxSustainedBytes);
        else assert.ok(row.metrics.outputBytes > (complexTimeline ? 400000 : 2 * mib) && row.metrics.outputBytes <= (scalingLoopControl ? 16 : 8) * mib);
        const bind = headerProductionStaticSuspensionAb ? bindSustainedMkvOutputValidationBacking : scalingLoopControl ? bindScalingMkvOutputValidationBacking : protectedMode ? bindProtectedMkvOutputValidationBacking : sustained ? bindLargeAudioOutputValidationBacking : bindOpfsOutputValidationBacking;
        const binding = await bind(page, profile, name, row.metrics.outputBytes); row.binding = binding.proof;
        if (scalingLoopControl) {
          scalingValidation = largeScaling;
          try {
            if (headerProductionStaticSuspensionAb && baseline.sustainedReference) {
              const outputSha256 = await hashFile(binding.file);
              assert.deepEqual({ outputSha256, outputBytes: row.metrics.outputBytes }, baseline.sustainedReference);
              row.validation = { outputSha256, independentValidation: "Complete file hash equals the independently packet/clock/structure/decode-validated output from this session series", candidateGate: { passed: true } };
            } else await validateLoopSourceOutput(fixture, binding.file, baseline, env, row);
          }
          finally { scalingValidation = false; }
          if (largeScaling) row.validation.startupDisclosure = assertStartupDtsDisclosure(state.warnings, true);
          await assertOpfsOutputValidationBackingUnchanged(binding); await remove(name);
          assert.equal(row.metrics.peakScratchBytes ?? 0, headerStagedIntegration ? row.metrics.outputBytes : 0);
          if (headerStagedIntegration) {
            assert.ok(row.metrics.maxScratchReadChunkBytes > 0 && row.metrics.maxScratchReadChunkBytes <= 524288);
            assert.ok(row.metrics.maxScratchWriteChunkBytes > 0 && row.metrics.maxScratchWriteChunkBytes <= 524288);
            assert.equal(row.validation.outputSha256, baseline.productionStagedReference.outputSha256, "Unmodified staged writer changed EVERY-byte-qualified current-core output");
            assert.equal(row.metrics.outputBytes, baseline.productionStagedReference.outputBytes);
            row.validation.sameExactCoreDirectOutputIdentity = baseline.productionStagedReference;
          }
          if (headerProductionDirectSmall) {
            assert.equal(row.validation.outputSha256, baseline.reference.outputSha256);
            assert.equal(row.metrics.outputBytes, baseline.reference.outputBytes);
          }
        } else if (protectedMode) {
          await validateProtectedOutput(fixture, binding.file, row.metrics.outputBytes, baseline, state.warnings, env, row);
          await assertOpfsOutputValidationBackingUnchanged(binding); await remove(name);
          assert.equal(row.metrics.peakScratchBytes ?? 0, headerStagedOriginalRepeats ? row.metrics.outputBytes : 0);
          if (headerStagedOriginalRepeats) {
            assert.ok(row.metrics.maxScratchReadChunkBytes > 0 && row.metrics.maxScratchReadChunkBytes <= 524288);
            assert.ok(row.metrics.maxScratchWriteChunkBytes > 0 && row.metrics.maxScratchWriteChunkBytes <= 524288);
            assert.equal(row.validation.fullVideoDecode, false);
            row.validation.fullVideoDecodeInheritedThroughWholeOutputIdentity = true;
            row.validation.productionStagedRecoveryReference = baseline.productionStagedRecoveryReference;
          }
          if (headerProductionDirectOriginal) {
            assert.equal(row.validation.fullVideoDecode, false);
            assert.equal(row.validation.fullVideoDecodeInheritedThroughWholeOutputIdentity, true);
            row.validation.productionDirectRecoveryReference = baseline.productionDirectRecoveryReference;
          }
        } else if (complexTimeline) {
          const validation = row.validation = { outputSha256: await hashFile(binding.file) };
          if (startupSimpleControl) {
            assert.equal(validation.outputSha256, baseline.complexReference.outputSha256);
            assert.equal(row.metrics.outputBytes, baseline.complexReference.outputBytes);
            validation.sameInputPriorOutput = baseline.complexReference;
          }
          validation.outputProbe = await probeProtected(binding.file, env);
          validation.warnings = state.warnings;
          validation.structure = (startupCandidate ? assertComplexMkvMetadata : assertComplexMkvStructure)(baseline.probe, validation.outputProbe, state.warnings);
          const outputComplexPackets = await complexPackets(binding.file, env);
          validation.packets = compareComplexMkvPackets(baseline.complexPackets, outputComplexPackets);
          if (startupCandidate) {
            assert.equal(validation.packets.clocks[0].comparableDts, 70);
            assert.equal(validation.packets.clocks[0].sourceFirstDtsUs, null);
            const offset = positiveStartCandidate ? 5000000 : 0, initialDts = [-167000 + offset, -84000 + offset];
            assert.equal(validation.packets.clocks[0].outputFirstDtsUs, initialDts[0]);
            assert.deepEqual(outputComplexPackets.filter(p => p.stream_index === 0).slice(0, 2).map(p => Math.round(Number(p.dts_time) * 1e6)), initialDts);
            const disclosure = assertStartupDtsDisclosure(state.warnings, hevcHeaderParser);
            validation.startupDts = { generatedOnlyForUnavailablePrefix: true, sourceMissing: 2, knownSourceDtsCompared: 70,
              expectedInitialDtsUs: initialDts, nominalFrameRateUsed: false, disclosure };
          }
          validation.sourceDecodedHashes = baseline.complexDecodedHashes;
          validation.outputDecodedHashes = await complexDecodedHashes(binding.file, env);
          assert.equal(validation.outputDecodedHashes, validation.sourceDecodedHashes, "Complete decoded VFR video or either AAC track changed");
          validation.fullDecode = true;
          validation.serializedTimeline = await readMkvMp4TimelineBoxes(binding.file);
          assert.deepEqual(validation.serializedTimeline.tracks.map(t => t.kind), ["vide", "soun", "soun"]);
          assert.ok(validation.serializedTimeline.tracks.every(t => t.editListPresent));
          for (const track of validation.serializedTimeline.tracks.slice(1)) {
            if (positiveStartCandidate) {
              assert.equal(track.edits.length, 2); assert.equal(track.edits[0].mediaTimeTicks, "-1");
              assert.equal(Number(track.edits[0].segmentDurationTicks) / validation.serializedTimeline.movie.timeScale, 5);
              assert.equal(track.edits[1].mediaTimeTicks, "1024");
              assert.ok(track.edits.every(e => e.mediaRateInteger === 1 && e.mediaRateFraction === 0));
            } else assert.equal(track.edits[0].mediaTimeTicks, "1024");
          }
          if (startupHeaderDiagnostic) {
            const clocks = packets => [0, 1, 2].map(index => {
              const track = packets.filter(p => p.stream_index === index);
              return { index, first: track.slice(0, 5), last: track.slice(-5),
                minimumPts: Math.min(...track.map(p => Number(p.pts_time))), maximumPts: Math.max(...track.map(p => Number(p.pts_time))),
                minimumKnownDts: Math.min(...track.filter(p => p.dts_time !== undefined).map(p => Number(p.dts_time))),
                maximumKnownDts: Math.max(...track.filter(p => p.dts_time !== undefined).map(p => Number(p.dts_time))) };
            });
            validation.headerDiagnostic = { source: clocks(baseline.complexPackets), output: clocks(outputComplexPackets),
              rawDurationDeltaSeconds: Math.abs(Number(baseline.probe.format.duration) - Number(validation.outputProbe.format.duration)),
              originalHeaderToleranceSeconds: 0.05, allPriorIndependentChecksPassed: true };
            // Deliberately retain the same failure, not a diagnostic "pass".
            assertComplexMkvStructure(baseline.probe, validation.outputProbe, state.warnings);
            throw new Error("Diagnostic-only output, not acceptance");
          }
          if (startupCandidate) validation.presentationTimeline = validateComplexFragmentedTimeline({
            sourceProbe: baseline.probe, outputProbe: validation.outputProbe,
            sourcePackets: baseline.complexPackets, outputPackets: outputComplexPackets,
            sourceDecodedHashes: baseline.complexDecodedHashes, outputDecodedHashes: validation.outputDecodedHashes,
            serializedTimeline: validation.serializedTimeline, requirePositiveStart: positiveStartCandidate });
          validation.candidateGate = { passed: true };
          await assertOpfsOutputValidationBackingUnchanged(binding); await remove(name);
          assert.equal(row.metrics.peakScratchBytes ?? 0, 0);
        } else if (sustained) {
          await validateSustainedOutput(fixture, binding.file, row.metrics.outputBytes, baseline, env, row);
          await assertOpfsOutputValidationBackingUnchanged(binding); await remove(name);
          assert.equal(row.metrics.peakScratchBytes ?? 0, staged ? row.metrics.outputBytes : 0);
        } else {
        const output = await probe(binding.file, env), inStreams = baseline.probe.streams, outStreams = output.streams;
        row.validation = { outputSha256: await hashFile(binding.file), packetHashes: await packets(binding.file, env),
          clocks: compareSmallMkvPacketClocks(baseline.clocks, await packetClocks(binding.file, env)),
          streams: outStreams.map(s => ({ codec: s.codec_name, packetCount: Number(s.nb_read_packets), nominalFrameRate: s.r_frame_rate, averageFrameRate: s.avg_frame_rate })),
          sourceVideoAverageRate: inStreams[0].avg_frame_rate, durationDeltaSeconds: Math.abs(Number(output.format.duration) - Number(baseline.probe.format.duration)),
          sourceHeader: { startSeconds: Number(baseline.probe.format.start_time), durationSeconds: Number(baseline.probe.format.duration) },
          outputHeader: { startSeconds: Number(output.format.start_time), durationSeconds: Number(output.format.duration) } };
        if (staged || candidate) row.validation.serializedTimeline = await readMkvMp4TimelineBoxes(binding.file);
        if (candidate) {
          const outputPcm = await decodedPcm(binding.file, env), outputPackets = await aacPackets(binding.file, env);
          row.validation.aac = { sourcePcm: baseline.aac.pcm, outputPcm, completeDecodedPcmEqual: baseline.aac.pcm === outputPcm,
            outputPacketCount: outputPackets.length, outputEdges: [outputPackets[0], outputPackets.at(-1)] };
          try {
            row.validation.aac.packetTimingAndTrim = validateCopiedAudioTiming(baseline.aac.packets, outputPackets, [1], [1])[0];
          } catch (error) { row.validation.aac.packetTimingOrTrimFailure = String(error.message).slice(0, 512); }
        }
        await runNative(ffmpeg, ["-v", "error", "-xerror", "-threads", "1", "-i", binding.file,
          "-map", "0:v:0", "-map", "0:a:0", "-f", "null", "-"], env);
        row.validation.fullDecode = true;
        await assertOpfsOutputValidationBackingUnchanged(binding); await remove(name);
        assert.deepEqual(outStreams.map(s => s.codec_name), ["hevc", "aac"]);
        for (const [index, fields] of [[0, ["width", "height", "r_frame_rate", "pix_fmt"]], [1, ["sample_rate", "channels"]]]) {
          for (const field of fields) assert.equal(outStreams[index][field], inStreams[index][field]);
          assert.equal(outStreams[index].nb_read_packets, inStreams[index].nb_read_packets);
        }
        assert.equal(outStreams[0].r_frame_rate, "24/1");
        assert.match(output.format.format_name, /mp4/);
        assert.equal(row.validation.packetHashes, baseline.packetHashes);
        if (probeHevcControl) {
          assert.equal(row.validation.outputSha256, baseline.hevcReference.outputSha256, "Changed core altered previously validated HEVC output bytes");
          assert.equal(row.metrics.outputBytes, baseline.hevcReference.outputBytes);
          row.validation.hevcReference = baseline.hevcReference;
        }
        const durationPassed = row.validation.durationDeltaSeconds < 0.05;
        const packetClocksPassed = row.validation.clocks.every(track => track.maximumPtsErrorUs <= 1000 && track.outputDtsMonotonic);
        row.validation.timingGate = { durationPassed, packetClocksPassed, passed: durationPassed && packetClocksPassed,
          maxDurationDeltaSecondsExclusive: 0.05, maxPacketPtsDeltaUs: 1000 };
        if (!staged) {
          assert.ok(durationPassed, "Container duration differs by at least 50 ms");
          assert.ok(packetClocksPassed, "Packet clock exceeds one source tick or output DTS is not monotonic");
        } else {
          row.validation.byteIdenticalToRetainedDirect = baseline.retained.arms.every(a => a.cases[0].validation.outputSha256 === row.validation.outputSha256);
          assert.equal(row.metrics.peakScratchBytes, row.metrics.outputBytes, "The staged path must actually stage the full small output");
        }
        if (candidate) row.validation.candidateGate = { passed: row.validation.timingGate.passed &&
          row.validation.aac.completeDecodedPcmEqual && Boolean(row.validation.aac.packetTimingAndTrim) &&
          row.validation.serializedTimeline.tracks.every(track => track.editListPresent) };
        if (compareDestinations) {
          assert.equal(row.validation.outputSha256, baseline.reference.outputSha256, "Destination must not change MP4 bytes");
          assert.equal(row.metrics.outputBytes, baseline.reference.outputBytes);
          assert.equal(row.metrics.peakScratchBytes ?? 0, staged ? row.metrics.outputBytes : 0);
        }
        }
        assert.equal(row.metrics.activeWorkerCount, transferWriter ? 2 : 1);
        // The native bridge counts shared Wasm only when declared by the
        // authenticated package. The 4-byte cancellation flag is unchanged.
        assert.ok(row.metrics.peakWasmMemoryBytes >= 24 * 1048576 && row.metrics.peakWasmMemoryBytes <= 64 * 1048576);
        assert.equal(row.metrics.sharedArrayBufferBytes, (unsharedJspi ? 0 : row.metrics.peakWasmMemoryBytes) + 4);
        assert.equal(row.metrics.scratchBytes ?? 0, 0); assert.ok(row.metrics.maxReadChunkBytes <= 262144);
        assert.ok(row.metrics.maxWriteChunkBytes <= 1048576 && row.metrics.peakQueuedBytes <= 1048576);
        assert.equal(row.metrics.peakPendingOperations, 1); assert.equal(row.metrics.pendingOperations, 0);
      }
      assert.deepEqual(await entries(), []); row.outputRemoved = true;
      if (traceInputLifecycle || headerProductionStaticSuspensionAb) row.inputLifecycleWindow.outputRemovedAt = Date.now();
      if (repeatJobs || transferLifetime) {
        await drain();
        row.memory = summarizeProtectedWindow(samples, row.conversionWindow, result.blank.privateBytes);
        if (transferOriginal || transferScale) assert.equal(row.memory.unavailableSamples, 0);
        row.cleanupStable = await guard(stable(drain, samples));
        if (lifetimes) {
          await lifetimes.capture(result.cases.length + "-cleanup");
          const check = lifetimes.record.phases.at(-1);
          assert.deepEqual(check.readers, []);
          // Active realm sampling includes the still-open converter page.
          // No worker (even one without a measured heap) may remain.
          assert.deepEqual(check.realms.map(r => [r.type, r.role, r.worker]), [["page", "page", null]]);
          for (const list of [lifetimes.record.targets, lifetimes.record.playwright]) {
            assert.equal(list.length, result.cases.length * 3);
            assert.ok(list.every(t => t.closed >= t.born && t.closed <= check.startedAt));
          }
        }
        row.cleanupAboveIdleMiB = (row.cleanupStable.privateBytes - result.loaded.privateBytes) / mib;
        assert.ok(row.cleanupAboveIdleMiB <= 96, "Protected repeat cleanup exceeded unchanged 96 MiB gate");
        if (headerProductionDirectOriginal || headerProductionStaticRepeats) console.log(JSON.stringify({ status: "direct-job-validated-output-removed", session: report.arms.length,
          job: result.cases.length, outputBytes: row.metrics.outputBytes, conversionMs: row.metrics.elapsedMs,
          incrementalPrivateMiB: row.memory.incrementalPrivateMiB, cleanupAboveIdleMiB: row.cleanupAboveIdleMiB }));
        if (retention) assert.equal((await retention.capture(`job-${result.cases.length}-cleanup`, [1, 3, 6].includes(result.cases.length))).error, null);
      }
      if (sustained && !fault && !cancel && !baseline.reference) baseline.reference = { outputSha256: row.validation.outputSha256, outputBytes: row.metrics.outputBytes };
    }
    await job();
    if (transferLifetime) {
      await job();
      await job();
    } else if (repeatJobs) {
      for (let index = 1; index < protectedJobs; index++) await job();
    } else if (sustained) {
      await open(); await job(false, true);
      await open(true); await job(true);
      await open(); await job();
      await open(); await job();
    } else if (headerProductionDirectSmall) {
      await open(); await job(false, true);
      await open(); await job();
      await open(true); await job(true);
      await open(); await job();
    } else if (compareDestinations) {
      if (result.cases[0].validation.candidateGate.passed) { await open(true); await job(true); await open(); await job(); }
    } else if (!largeRun && !headerProductionStaticSuspensionAb && (mode === "reuse" || (candidate && result.cases[0].validation.candidateGate.passed))) {
      if (exactAacCandidate) { await open(); await job(false, true); }
      await open(true); await job(true); await open(); await job();
    }
    result.cleanupStable = transferLifetime ? result.cases.at(-1).cleanupStable : await guard(stable(drain, samples));
    until = Date.now(); await drain();
    if (headerProductionStaticSuspensionAb) {
      // Keep the broader stop/cleanup gate AND compare only the same click
      // to terminal window, excluding the first run's longer native validation.
      const [row] = result.cases, window = row.inputLifecycleWindow;
      row.conversionMemory = summarizeProtectedWindow(samples, { start: window.clickStartedAt, end: window.terminalObservedAt }, result.blank.privateBytes);
    }
    if (traceSuspensionCleanup) {
      assert.equal(result.cases[0].outputRemoved, true);
      assert.equal(result.cases[0].validation.candidateGate.passed, true);
      assert.equal(result.productionPageBinding.sha256, baseline.cleanupReference.pageSha256);
      assert.equal(result.releaseWorker.sha256, baseline.cleanupReference.workerSha256);
      assert.equal(result.mediaInspection.sha256, baseline.cleanupReference.inspectorSha256);
      const initial = result.cleanupStable;
      const readInputState = () => page.getByTestId("file-input").evaluate(input => input.files.length);
      const ready = () => page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready",
        undefined, { timeout: 10000 });
      await guard(ready());
      assert.equal(await guard(readInputState()), 1);
      const workers = result.inputLifecycleTrace.workers;
      assert.equal(workers.length, 2, "One original conversion worker and one idle replacement");
      assert.ok(workers[0].closedAt >= workers[0].appearedAt && workers[1].closedAt === null);
      result.cleanupTrace = await guard(captureMkvCleanupPhases({
        initial, cutoff: until, loaded: result.loaded,
        measure: () => stable(drain, samples),
        clearInput: async () => {
          await page.getByRole("button", { name: "Remove", exact: true }).click({ timeout: 10000 });
          await page.waitForFunction(() => {
            const state = window.__WITHIN_TEST__?.getState();
            return state?.jobState === "idle" && state.batchTotal === 0 && state.metrics === null;
          }, undefined, { timeout: 10000 });
          assert.equal(await readInputState(), 0);
        },
        navigateAway: async () => {
          await page.goto("about:blank", { timeout: 10000 });
          assert.equal(await page.evaluate(() => window.__WITHIN_TEST__ === undefined), true);
        },
      }));
    }
    if (headerProductionStaticRetention) {
      assert.equal((await retention.capture("stable-cleanup", true)).error, null);
      await captureListenerCalls("stableCleanup");
      assert.equal(result.cases[0].rendererCheckpointActive, true, "No active allocator witness; diagnostic incomplete");
      if (headerProductionStaticListenerCensus) assert.equal(result.listenerRegistrationCensus.activeAfter1GiB?.jobState, "running", "No active listener census; diagnostic incomplete");
    }
    if (headerProductionDirectIoProfile) assert.ok(result.cases[0].ioProfile, "Diagnostic did not produce valid timing; content and cleanup checks ran separately");
    if (pipelineCheck) {
      // Inspect the real terminal display only after the normal memory windows.
      result.progressDisplay = await page.getByTestId("conversion-progress").getByRole("progressbar").evaluate(bar => {
        const fill = bar.firstElementChild;
        const sheet = [...document.styleSheets].find(s => s.href && new URL(s.href).pathname.startsWith("/assets/"));
        return {
          sheet: sheet ? new URL(sheet.href).pathname : null,
          percent: bar.getAttribute("aria-valuenow"), fill: fill.style.transform,
          transition: getComputedStyle(fill).transitionProperty,
          fullWidth: bar.clientWidth > 0 && fill.offsetWidth === bar.clientWidth,
          isolation: getComputedStyle(bar.parentElement.querySelector(".live-metrics div")).contain.split(" ").sort(),
        };
      }, undefined, { timeout: 5000 });
      assertPipelineProgress(result, report.sourcePins);
    }
    if (transferWriter) {
      assert.deepEqual(result.fileWorkerEvents, { created: result.cases.length, closed: result.cases.length });
    }
    if (inspectStaticMedia || pipelineCheck) {
      assert.equal(result.mediaInspection.created, result.cases.length, "One dedicated media inspector per selection");
      assert.equal(result.mediaInspection.closed, result.mediaInspection.created, "All source inspectors must retire while the page is live");
    }
    assert.equal(errorSeen, undefined); assert.deepEqual(result.forbiddenRequests, []);
    if (staged) { assert.equal(result.workerResponses, 0); assert.ok(result.releaseWorker.requests > 0); }
    else if (headerProductionDirect) {
      assert.equal(result.workerResponses, 0); assert.ok(result.releaseWorker.requests > 0);
      assert.ok(result.productionPageBinding.browserResponses > 0);
    }
    else assert.ok(result.workerResponses > 0);
    assert.ok(result.directEngineRequests.module > 0 && result.directEngineRequests.wasm > 0);
    if (candidate) {
      assert.deepEqual(result.engineResponses, result.directEngineRequests);
      if (headerProductionDirectOriginal) assert.deepEqual(result.engineResponses, { module: protectedJobs, wasm: protectedJobs });
      if (headerProductionDirectScaling || inspectStaticMedia) {
        const runs = transferLifetime ? 3 : headerProductionStaticSmall ? 5 : headerProductionStaticRepeats ? protectedJobs : 1;
        assert.deepEqual(result.engineResponses, { module: runs, wasm: runs });
      }
      assert.equal(result.cases.length, transferLifetime ? 3 : repeatJobs ? protectedJobs : largeRun || headerProductionStaticSuspensionAb ? 1 : sustained || headerProductionDirect ? 5 : exactAacCandidate && !compareDestinations ? 4 : 3, "Candidate failed initial timing/trim/PCM/edit-list gate; do not replay");
      const successes = result.cases.filter(row => !row.fault && !row.cancel);
      assert.ok(successes.every(row => row.validation.candidateGate.passed));
      if (exactAacCandidate && !largeRun && !headerProductionStaticSuspensionAb) assert.equal(successes[0].validation.outputSha256, successes[1].validation.outputSha256, "Recovery changed a deterministic output");
      result.status = scalingLoopControl ? "passed-loop-source-fidelity-control" : fixedHevcBaseline ? "passed-fixed-input-hevc-baseline" : probeHevcControl ? "passed-probe-decoder-hevc-regression" : complexTimeline ? "passed-complex-exact-aac-direct-reuse" : protectedFullDecode ? "passed-protected-complete-video-decode" : protectedRepeats ? "passed-protected-repeat-session" : protectedMode ? "passed-first-protected-exact-aac-direct-reuse" : sustained ? "passed-sustained-exact-aac-destination-arm" : compareDestinations ? "passed-small-exact-aac-destination-arm" : "passed-unpublished-small-staged-clock-control";
    } else result.status = staged ? "completed-staged-timeline-diagnostic-not-acceptance" : "passed-private-small-direct-control";
  } catch (error) {
    result.status = "failed-not-acceptance"; result.failures.push(String(error.stack ?? error).slice(0, 2048));
    if (/250 MiB whole-Chromium gate exceeded/.test(String(error)) && identity && page && !page.isClosed()) {
      const diagnostic = result.budgetFailureRoleDiagnostic = { acceptanceMetric: false, memoryFormulaChanged: false,
        maximumCensusQueries: 1, maximumMatchedChildren: 4, roles: [], error: null };
      try {
        diagnostic.stateBeforeQuiescence = await page.evaluate(() => {
          const s = window.__WITHIN_TEST__?.getState(); return s && { state: s.jobState, phase: s.phase, metrics: s.metrics };
        });
        // Stop the owned production job first, but leave its Chrome root alive
        // for ONE role census. The ORIGINAL native peak remains untouched.
        diagnostic.quiescence = await cancelBrowserConversionBeforeCleanup(page);
        const peak = samples.filter(s => s.privateBytes !== null && duringConversion(Date.parse(s.timestamp)))
          .reduce((best, s) => !best || s.privateBytes > best.privateBytes ? s : best, null);
        const children = chooseMkvBudgetRoleCandidates({ peak, samples, blank: result.blank, rootPid: identity.pid });
        const tree = await sampleChromiumTree(identity.pid);
        diagnostic.roles = children.map(({ nativeBirth, blankBirthBytes, growthMiB }) => ({
          nativeBirth, blankBirthBytes, growthMiB, result: matchOwnedBurstRole(identity, nativeBirth, tree),
        }));
      } catch (cause) { diagnostic.error = String(cause).slice(0, 1024); }
    }
    if (retention && /250 MiB whole-Chromium gate exceeded/.test(String(error))) {
      // A separate bounded diagnostic checkpoint; never erase/rebase the
      // original native peak, or claim this later dump is its exact allocation.
      result.retentionFailureCheckpoint = await retention.capture("budget-failure", true).catch(reason => ({ error: String(reason).slice(0, 1024) }));
    }
  }
  finally {
    startupCancellation?.release();
    if (lifetimes) await lifetimes.close().catch(fail);
    if (retention) {
      try { result.retention = await retention.close(); }
      catch (error) { result.retention = retention.report(); result.retentionCleanupError = boundedErrorDetails(error); fail(error); }
      if (headerProductionStaticRetention) result.retention.scope = "one-served-5gb-renderer-diagnostic-not-acceptance";
    }
    until ??= Date.now();
    if (headerProductionDirectOriginal || headerProductionDirectScaling) for (const window of protectedWindows) window.end ??= until;
    clearInterval(timer); await pending?.catch(fail);
    if (monitor) { await drain().catch(fail); await monitor.close().catch(fail); result.observer = monitor.ownershipSummary(); }
    if (burstRoleWitness) result.burstRoleWitness = burstRoleWitness.close();
    if (burstRoleSession) {
      result.burstRoleSessionDetached = await Promise.race([burstRoleSession.detach().then(() => true, () => false), pause(500, false)]);
    }
    if (losslessJournal) {
      try {
        let receipt;
        try { receipt = await losslessJournal.close(); }
        catch (error) { result.losslessNativeJournalFailure = boundedErrorDetails(error); receipt = await losslessJournal.failedReceipt(); fail(error); }
        const compact = await compactLosslessNativeMemoryJournal(receipt);
        const file = `output/playwright/${path.basename(prefix)}-lossless-native.ndjson.gz`;
        await copyFile(compact.file, path.join(root, file), constants.COPYFILE_EXCL);
        assert.equal(await hashFile(path.join(root, file)), compact.archiveSha256);
        result.losslessNativeArchive = { ...compact, file, sampleView: scalingView.report() };
      } catch (error) { result.losslessNativeArchiveError = boundedErrorDetails(error); fail(error); }
    }
    if (page && !page.isClosed()) {
      if (largeRun && result.status === "failed-not-acceptance") result.preCleanupJob = await page.evaluate(() => {
        const state = window.__WITHIN_TEST__?.getState();
        return state && { state: state.jobState, phase: state.phase, metrics: state.metrics };
      }).catch(() => null);
      try { result.jobCleanup = await cancelBrowserConversionBeforeCleanup(page); }
      catch (error) { fail(error); }
    }
    try {
      await finishOwnedCleanup([async () => {
        if (!identity) { assert.ok(!chrome || chrome.exitCode !== null, "Browser birth identity was unavailable"); return; }
        const cleanup = alternativeBrowser ? cleanupOwnedEdgeChromium : cleanupOwnedChromium;
        result.browserCleanup = await cleanup({ identity, observedPids: [...new Set(scalingView ? scalingView.births().map(p => p.pid) : samples.flatMap(s => (s.processes ?? []).map(p => p.pid)))],
          ...(alternativeBrowser ? {
            requestGracefulClose: browser?.isConnected() ? async () => {
              const controller = new AbortController();
              const deadline = setTimeout(() => controller.abort(new Error("Owned Browser.close exceeded 2500 ms")), 2500);
              try {
                await Promise.race([(async () => {
                  const session = await browser.newBrowserCDPSession();
                  controller.signal.throwIfAborted();
                  if (edgeQualification) result.gracefulEdgeCloseRequested = true;
                  else result.gracefulBraveCloseRequested = true;
                  await session.send("Browser.close");
                })(), new Promise((_, reject) => controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true }))]);
              } finally { clearTimeout(deadline); }
            } : undefined,
          } : {}),
          // connectOverCDP's local disconnect does not request Browser.close.
          disconnect: async () => { await browser?.close(); } });
        if (result.browserCleanup.status !== "owned-observed-pids-absent") {
          const observedPids = result.browserCleanup.observedPids;
          result.birthCleanup = reconcileChromiumBirths({ identity, observedPids, samples: scalingView ? [...samples, { processes: scalingView.births() }] : samples, current: await queryObservedPidCensus(observedPids) });
          assert.equal(result.birthCleanup.allObservedBirthsAbsent, true);
        }
      }, async () => { if (server) result.serverCleanup = await server.close(); }]);
      await runtime.close(); result.ownedRuntimeRemoved = true;
    } catch (error) { result.cleanupFailureDetails = boundedErrorDetails(error); fail(error); }
    if (activeAt !== undefined) {
      const active = samples.filter(s => Date.parse(s.timestamp) >= activeAt && Date.parse(s.timestamp) <= until && duringConversion(Date.parse(s.timestamp)));
      const valid = active.filter(s => s.privateBytes !== null && Array.isArray(s.processes));
      if (valid.length) {
        for (const s of valid) assert.equal(s.processes.reduce((sum, p) => sum + p.privateBytes, 0), s.privateBytes);
        const peak = valid.reduce((a, b) => a.privateBytes >= b.privateBytes ? a : b);
        result.memory = { peak, incrementalPrivateMiB: (peak.privateBytes - result.blank.privateBytes) / 1048576,
          validSamples: valid.length, unavailableSamples: active.length - valid.length, start: largeRun ? protectedWindows[0]?.start : activeAt, end: largeRun ? protectedTerminal ?? until : until,
          cleanupAboveIdleMiB: result.cleanupStable ? (result.cleanupStable.privateBytes - result.loaded.privateBytes) / 1048576 : null };
      }
    }
    if (transferWriter && result.memory?.unavailableSamples) fail(new Error("Incomplete packed MKV process-tree census"));
    if (result.status !== "failed-not-acceptance" && (!result.memory || result.memory.incrementalPrivateMiB > 250 ||
        result.memory.cleanupAboveIdleMiB === null || result.memory.cleanupAboveIdleMiB > 96)) fail(new Error("Unchanged native peak/cleanup gate failed"));
    if (errorSeen) { result.status = "failed-not-acceptance"; result.failures.push(String(errorSeen).slice(0, 2048)); }
    const archiveMode = headerProductionStaticSuspensionAb ? `${report.arms.indexOf(result) + 1}-${result.suspensionMode}` : headerProductionDirectReadAb ? `${mode}-${report.arms.indexOf(result) + 1}-${result.byobMode}`
      : repeatJobs ? `${mode}-session${report.arms.indexOf(result) + 1}` : mode;
    const raw = Buffer.from(JSON.stringify(samples)), packed = gzipSync(raw), file = `${experimentPrefix}-${archiveMode}-native.json.gz`;
    await writeFile(path.join(root, file), packed, { flag: "wx" }); result.archive = { file, bytes: packed.length, sha256: sha(packed), decodedSha256: sha(raw) };
  }
}

let fixtureRuntime, toolRuntime, boundEdgeBrowser, boundBraveBrowser;
try {
  if (headerProductionDirect) {
    report.hostPreflight = await inspectStressHostMemory();
    assert.equal(report.hostPreflight.safeToStart, true, "Unsafe host memory for headless browser test");
    report.diskPreflight = { availableBytes: disk.bavail * disk.bsize, requiredBytes: diskRequired };
  }
  report.originalBefore = await original(); assert.deepEqual(report.originalBefore, { bytes: 2958573265, sha256: "31f36695b5b44c62125a9e4264e84dc085accd21c02cc3487aae597f54b9db34" });
  const sourceFiles = ["scripts/qualify-mkv-direct-reuse.mjs", "scripts/lib/mkv-direct-reuse-overlay.mjs", "scripts/lib/private-mkv-write-reuse.ts", "scripts/lib/mkv-direct-packet-clocks.mjs", "scripts/lib/mkv-mp4-timeline-boxes.mjs",
    "scripts/lib/owned-production-test-server.mjs", "scripts/lib/owned-server-close.mjs", "scripts/lib/reliable-owned-identity.mjs", "scripts/lib/hidden-unit-subprocesses.mjs", "scripts/lib/bounded-error-details.mjs",
    "workers/media-remux.ts", "workers/conversion.worker.ts", "workers/random-access-destination.ts", "public/engines/remux/within-direct.mjs", "public/engines/remux/within-direct.wasm"];
  if (editListCandidate) sourceFiles.push("scripts/lib/mkv-edit-list-build-artifact.mjs", "scripts/lib/copied-audio-timing.mjs",
    "media/ffmpeg/mkv-edit-list-build-recipe.mjs", "media/ffmpeg/reproduce-nondocker.sh");
  if (exactAacCandidate) sourceFiles.push("media/ffmpeg/mkv-exact-aac-timeline-candidate.mjs", "media/ffmpeg/patches/mov-fragmented-aac-exact-priming.patch");
  if (compareDestinations) sourceFiles.push("scripts/lib/mkv-exact-aac-staged-reference.mjs", mkvStagedReference.file);
  if (sustained) sourceFiles.push(smallControl.file, "scripts/lib/mkv-streaming-video-fidelity.mjs", "scripts/lib/mkv-sustained-aac-fidelity.mjs", "scripts/lib/bounded-native-lines.mjs", "scripts/lib/opfs-output-validation-backing.mjs");
  if (protectedMode) sourceFiles.push(sustainedControl.file, "scripts/lib/mkv-protected-copy-contract.mjs", "scripts/lib/mpeg2-original-gate.mjs",
    "scripts/lib/mkv-streaming-video-fidelity.mjs", "scripts/lib/mkv-sustained-aac-fidelity.mjs", "scripts/lib/bounded-native-lines.mjs", "scripts/lib/opfs-output-validation-backing.mjs");
  if (protectedRepeats) sourceFiles.push(protectedRepeatReference.file, "scripts/lib/mkv-protected-repeat-contract.mjs");
  if (protectedFullDecode) sourceFiles.push(protectedRepeatReference.file, "scripts/lib/mkv-protected-repeat-contract.mjs", "scripts/lib/mkv-full-video-decode.mjs");
  if (complexTimeline) sourceFiles.push(selectedComplexFixture.file, "scripts/lib/mkv-complex-fidelity.mjs", "scripts/lib/mkv-protected-repeat-contract.mjs");
  if (bframeControl) sourceFiles.push(selectedComplexFixture.file + ".json", "scripts/prepare-h264-bframe-fixture.mjs");
  if (h264Vfr) sourceFiles.push("media/ffmpeg/mkv-h264-vfr-candidate.mjs");
  if (probeDecoder) sourceFiles.push("media/ffmpeg/mkv-h264-probe-decoder-candidate.mjs");
  if (startupCore) sourceFiles.push("media/ffmpeg/mkv-h264-startup-candidate.mjs", "media/ffmpeg/h264-startup-dts.h", "media/ffmpeg/h264-startup-prefix.inc");
  if (startupCandidate) sourceFiles.push("scripts/lib/mkv-complex-presentation-timeline.mjs");
  if (startupCore) sourceFiles.push("scripts/lib/mkv-startup-core-reference.mjs");
  if (scalingLoopControl) sourceFiles.push("scripts/lib/mkv-scaling-fixture.mjs", "scripts/lib/mkv-streaming-video-fidelity.mjs",
    "scripts/lib/mkv-sustained-aac-fidelity.mjs", "scripts/lib/bounded-native-lines.mjs", "scripts/lib/opfs-output-validation-backing.mjs", mkvHevcRegressionFixture.file);
  if (hevcKnownDts) sourceFiles.push("media/ffmpeg/mkv-hevc-known-dts-candidate.mjs", "scripts/lib/mkv-gap-aware-video-fidelity.mjs",
    "evidence/2026-11-15T00-31-57-030Z-mkv-startup-core-loop-source-control.json");
  if (hevcHeaderParser) sourceFiles.push("media/ffmpeg/mkv-hevc-header-parser-candidate.mjs");
  if (headerH264Regression) sourceFiles.push("scripts/lib/mkv-hevc-header-core-reference.mjs", hevcHeaderLoopReference.file);
  if (headerStagedIntegration) sourceFiles.push("scripts/lib/production-worker-binding.mjs", "scripts/lib/mkv-hevc-header-core-reference.mjs", hevcHeaderLoopReference.file);
  if (headerStagedOriginalRepeats) sourceFiles.push("scripts/lib/mkv-header-staged-reference.mjs", headerStagedReference.file);
  if (headerStagedCachedCore) sourceFiles.push("scripts/lib/mkv-header-native-cache.mjs", ...headerNativeCodeCache.map(entry => entry.file));
  if (headerProductionDirect) sourceFiles.push("app/converter/ConverterApp.tsx", "lib/mkv-corrected-direct-qualification.ts", "workers/mkv-corrected-direct-output.ts",
    "lib/opfs-activity.ts", "scripts/lib/mkv-static-package.mjs", "lib/media-source-inspection.ts", "lib/media-source-inspection-client.ts", "workers/media-source-inspection.worker.ts",
    "scripts/lib/mkv-header-native-cache.mjs", ...headerNativeCodeCache.map(entry => entry.file),
    "scripts/lib/production-worker-binding.mjs", "scripts/lib/mkv-hevc-header-core-reference.mjs", hevcHeaderLoopReference.file);
  if (traceInputLifecycle) sourceFiles.push("lib/conversion-protocol.ts", "workers/mkv-input-reader-lifecycle.ts");
  if (jspiArtifact) sourceFiles.push("scripts/lib/mkv-jspi-build-artifact.mjs", "scripts/lib/mkv-jspi-build-recipe.mjs", "scripts/build-mkv-jspi-candidate.mjs");
  if (unsharedJspi) sourceFiles.push("scripts/lib/mkv-unshared-link.mjs", "lib/native-input-memory-observation.ts",
    "media/ffmpeg/build-libraries.sh", "media/ffmpeg/build-remux.sh", "media/ffmpeg/reproduce-nondocker.sh", "media/ffmpeg/mkv-h264-probe-decoder-candidate.mjs");
  if (borrowedSmall || borrowWriteAb) sourceFiles.push("lib/conversion-protocol.ts");
  if (pipelineCheck) {
    if (transferWriter) sourceFiles.push("lib/staged-worker-coordinator.ts");
    const styles = [...assets].filter(name => /^\/assets\/[\w-]+\.css$/.test(name));
    if (transferWriter) sourceFiles.push("workers/mkv-transfer.worker.ts", "workers/mkv-minimum-read.ts", "scripts/lib/mkv-transfer-original.mjs",
      "scripts/lib/windows-census-monitor.mjs", "scripts/lib/windows-memory-census-source.mjs", "scripts/lib/windows-memory-census.cs",
      "scripts/lib/windows-tree-monitor.cs", "scripts/lib/windows-process-birth-proof.cs", "scripts/lib/windows-tree-monitor-birth-aware.ps1",
      "scripts/lib/birth-aware-memory-observer-source.mjs", "scripts/lib/persistent-chromium-memory.mjs");
    if (transferScale) sourceFiles.push(transferGate.file, "scripts/lib/mkv-protected-copy-contract.mjs",
      "scripts/lib/mpeg2-original-gate.mjs", "scripts/lib/mkv-protected-repeat-contract.mjs");
    if (transferLifetime) sourceFiles.push("scripts/lib/mkv-worker-lifetimes.mjs", "scripts/lib/cdp-realm-memory.mjs");
    assert.equal(styles.length, 1);
    sourceFiles.push("app/globals.css", "dist/client" + styles[0], "lib/conversion-protocol.ts", "workers/mkv-output-pipeline.ts",
      "scripts/lib/mkv-current-production-recovery.mjs", "scripts/lib/mkv-pipeline-original.mjs");
    sourceFiles.push("scripts/lib/mkv-pipeline-5gb.mjs");
    if (pipelineNear) sourceFiles.push(pipeline5Gb.file);
    if (originalReceipt) sourceFiles.push(originalReceipt.file);
  }
  if (borrowWriteAb) sourceFiles.push("scripts/lib/mkv-suspension-cleanup.mjs", suspensionCleanupReference.file, borrowRecoveryFile);
  if (scalingLoopControl) sourceFiles.push("scripts/lib/mkv-suspension-ab.mjs");
  if (traceSuspensionCleanup || inputWindowAb) sourceFiles.push("scripts/lib/mkv-suspension-cleanup.mjs", suspensionCleanupReference.file);
  if (inputWindowAb) sourceFiles.push("lib/conversion-protocol.ts", "workers/mkv-windowed-input.ts", "workers/mkv-input-reader-lifecycle.ts");
  if (alternativeBrowser) sourceFiles.push("scripts/lib/timed-text-browser-pins.mjs", "scripts/lib/timed-text-browser-control.mjs",
    "scripts/lib/installed-chrome-pin.mjs", "scripts/lib/installed-compatibility-plan.mjs",
    "scripts/lib/graceful-owned-chromium-cleanup.mjs", "scripts/lib/owned-chromium-cleanup.mjs",
    "scripts/lib/reliable-owned-identity.mjs");
  if (headerProductionDirectOriginal || headerProductionDirectScaling) sourceFiles.push("scripts/lib/mkv-current-production-recovery.mjs", boundSmallRecovery.file);
  if (headerProductionDirectScaling && near10GbScaling) sourceFiles.push("scripts/lib/mkv-near10gb-content-reference.mjs", near10GbContentReference.file);
  if (headerProductionDirectIoProfile) sourceFiles.push("scripts/lib/mkv-direct-io-profile.mjs");
  if (headerProductionDirectIoProfile) sourceFiles.push("scripts/lib/mkv-byob-read-fill.mjs");
  if (headerProductionStatic) sourceFiles.push("scripts/verify-mkv-hevc-header-reproduction.mjs");
  if (headerProductionStaticRepeats) sourceFiles.push("scripts/lib/chromium-burst-role-witness.mjs");
  if (headerProtected) sourceFiles.push("scripts/lib/mkv-hevc-header-core-reference.mjs", hevcHeaderLoopReference.file,
    "scripts/lib/mkv-header-protected-reference.mjs", "scripts/lib/mkv-full-video-decode.mjs", protectedCompleteVideoReference.file,
    ...headerCoreH264References.map(ref => ref.file));
  if (headerProtectedRepeats) sourceFiles.push(headerProtectedReference.file);
  if (headerProtectedRetention || headerProductionStaticRetention) sourceFiles.push("scripts/lib/mkv-retention-diagnostic.mjs", "scripts/lib/cdp-realm-memory.mjs", "scripts/lib/lifecycle-allocation-attribution.mjs");
  if (headerProductionStaticListenerCensus) sourceFiles.push("scripts/lib/page-listener-census.mjs");
  if (largeScaling) sourceFiles.push("scripts/lib/mkv-large-scaling.mjs", "scripts/lib/mkv-full-video-decode.mjs", "scripts/lib/mkv-hevc-header-core-reference.mjs",
    hevcHeaderLoopReference.file, "scripts/lib/mkv-header-protected-reference.mjs", headerProtectedReference.file,
    "scripts/lib/lossless-native-memory-journal.mjs", "scripts/lib/mkv-scaling-sample-view.mjs");
  sourceFiles.push("scripts/lib/owned-burst-role.mjs", "scripts/lib/birth-type-capture.mjs",
    "scripts/lib/birth-aware-chromium-memory.mjs");
  if (largeScalingRepeats || headerProductionDirectScaling) sourceFiles.push("scripts/lib/mkv-large-scaling-reference.mjs", "scripts/lib/mkv-large-scaling-report.mjs", largeScalingReference.file);
  if (near10GbScaling) sourceFiles.push("scripts/lib/mkv-near10gb-scaling.mjs", "scripts/lib/streamed-decoded-hash.mjs",
    "scripts/lib/mkv-large-scaling-reference.mjs", "scripts/lib/mkv-large-scaling-report.mjs", largeScalingReference.file,
    "evidence/2026-11-16T00-54-05-296Z-decoded-stream-hash-benchmark.json",
    "evidence/2026-11-16T01-23-38-047Z-decoded-timestamp-control.json");
  if (startupSimpleControl) sourceFiles.push(startupComplexReference.file);
  if (startupProtected) sourceFiles.push(protectedRepeatReference.file, protectedCompleteVideoReference.file,
    "scripts/lib/mkv-protected-repeat-contract.mjs", ...startupSmallRegressions.map(ref => ref.file));
  if (positiveStartCandidate) sourceFiles.push("scripts/prepare-h264-positive-start-fixture.mjs");
  if (pinnedHevc) sourceFiles.push("scripts/lib/mkv-exact-aac-staged-reference.mjs", mkvStagedReference.file, mkvHevcRegressionFixture.file, mkvHevcRegressionFixture.file + ".json");
  if (probeHevcControl) sourceFiles.push(mkvFixedHevcReference.file);
  report.sourcePins = Object.fromEntries(await Promise.all(sourceFiles.map(async file => [file, await hashFile(path.join(root, file))])));
  report.executedHead = (await execute(process.env.WITHIN_GIT_EXECUTABLE ?? "git", ["rev-parse", "HEAD"], { cwd: root, windowsHide: true })).stdout.trim();
  let candidate;
  if (editListCandidate) {
    if (!headerProductionDirect) toolRuntime = await createOwnedRuntimeScratch("mkv-edit-list-tool-download-");
    else if (headerProductionDirectOriginal) toolRuntime = await createOwnedRuntimeScratch("mkv-protected-direct-validation-");
    candidate = headerProductionDirect ? await loadQualifiedHeaderDirectAssets(root) : headerStagedCachedCore ? await loadQualifiedHeaderNativeCache(root)
      : await loadMkvEditListBuildArtifact(process.argv[3], process.argv[4], toolRuntime, exactAacCandidate, h264Vfr, probeDecoder, startupCore, hevcKnownDts, hevcHeaderParser);
    if (headerStagedCachedCore || headerProductionDirect) {
      assert.equal(candidate.proof.runId, process.argv[3]); assert.equal(candidate.proof.head, process.argv[4]);
      report.qualifiedCodeDelivery = candidate.delivery;
    }
    report.candidateBuild = candidate.proof;
    if (startupCore && !hevcKnownDts) assertMkvStartupCore(candidate.proof);
    if (hevcKnownDts) {
      assert.equal(candidate.proof.build.source.candidateWrapperSha256, hevcKnownDtsWrapperSha256);
      assert.equal(candidate.proof.build.source.hevcKnownDtsPreserved, true);
      assert.equal(candidate.proof.build.source.hevcNominalDtsSynthesis, false);
      assert.deepEqual(candidate.proof.build.source.library.enabledDecoders, ["h264"]);
    }
    if (headerH264Regression) {
      assertHevcHeaderParserCore(candidate.proof);
      report.currentCoreLoopReference = readHevcHeaderLoopReference(await readFile(path.join(root, hevcHeaderLoopReference.file)), candidate.proof);
    }
  }
  let jspiExperiment;
  if (jspiArtifact) {
    assert.ok(!toolRuntime && candidate);
    toolRuntime = await createOwnedRuntimeScratch("mkv-jspi-artifact-");
    jspiExperiment = await loadMkvJspiBuildArtifact(jspiArtifact[2], jspiArtifact[3], toolRuntime, { unshared: unsharedJspi });
    report.experimentalSuspensionCandidate = { contentOracle: { head: candidate.proof.head, runId: candidate.proof.runId },
      actualBuild: jspiExperiment.proof, hostedArchive: jspiExperiment.archive, modifiedPublishedAssets: false };
    if (unsharedJspi) report.experimentalSuspensionCandidate.usesUnchangedOwnedWriterCopy = !borrowedSmall && !borrowWriteAb;
  }
  if (headerProductionDirectOriginal || headerProductionDirectScaling) {
    const recoveryBytes = await readFile(path.join(root, boundSmallRecovery.file));
    if (pipelineAb || pipelineScale) {
      report.productionDirectRecoveryReference = readPipelineMkvRecovery(recoveryBytes, candidate.proof, report.sourcePins,
        boundSmallRecovery, await inspectInstalledChromePin());
      if (transferScale) {
        assert.notEqual(transferGate.file, transferOriginalReceipt.file);
        report.pipelineOriginalReference = await requireTransferredOriginal(report, transferGate);
      }
      if (pipelineNear) {
        assert.equal(report.sourcePins[pipeline5Gb.file], pipeline5Gb.sha256);
        const small = JSON.parse(recoveryBytes);
        assert.equal(small.sourcePins["scripts/lib/mkv-pipeline-5gb.mjs"], report.sourcePins["scripts/lib/mkv-pipeline-5gb.mjs"]);
        report.pipelineOriginalReference = await requirePipeline5Gb(file => readFile(path.join(root, file)), report);
        report.pipeline5GbReference = pipeline5Gb;
      }
      if (originalReceipt) {
        assert.equal(report.sourcePins[originalReceipt.file], originalReceipt.sha256);
        assert.deepEqual(report.productionDirectRecoveryReference, priorPipeline);
        report.pipelineOriginalReference = originalReceipt;
      }
    } else if (edgeQualification) {
      boundEdgeBrowser = await inspectQualificationBrowser();
      report.productionDirectRecoveryReference = readCurrentEdgeMkvProductionRecovery(recoveryBytes, candidate.proof, report.sourcePins, boundEdgeBrowser);
    } else if (braveQualification) {
      boundBraveBrowser = await inspectQualificationBrowser();
      report.productionDirectRecoveryReference = readCurrentBraveMkvProductionRecovery(recoveryBytes, candidate.proof, report.sourcePins, boundBraveBrowser);
    } else {
      report.productionDirectRecoveryReference = readCurrentMkvProductionRecovery(recoveryBytes, candidate.proof, report.sourcePins);
    }
    assertMkvRecoveryPage(await readBuiltMkvConverterPage(root), report.productionDirectRecoveryReference);
    if (transferOriginal || transferScale) {
      const fileWorker = report.productionDirectRecoveryReference.fileWorker;
      assert.ok(fileWorker && assets.has(fileWorker.asset));
      assert.equal(await hashFile(path.join(root, "dist/client", fileWorker.asset.slice(1))), fileWorker.sha256);
    }
    const workers = [...assets].filter(name => /^\/assets\/conversion\.worker-[\w-]+\.js$/.test(name));
    assert.equal(workers.length, 1);
    assert.equal(await hashFile(path.join(root, "dist/client", workers[0].slice(1))),
      report.productionDirectRecoveryReference.workerSha256, "Production worker bundle does not match small recovery");
    const inspector = report.productionDirectRecoveryReference.inspector;
    assert.ok(assets.has(inspector.asset));
    assert.equal(await hashFile(path.join(root, "dist/client", inspector.asset.slice(1))),
      inspector.sha256, "Media inspection worker bundle does not match small recovery");
    if (headerProductionStaticRepeats) report.servedSmallRecoveryReference = report.productionDirectRecoveryReference;
  }
  // Do not allocate the fixture runtime (or generate 5.35 GB) until the
  // small recovery, browser identity and exact built sources all agree.
  if (!protectedMode) fixtureRuntime = await createOwnedRuntimeScratch("mkv-direct-reuse-fixture-");
  if (protectedMode) {
    if (headerProtected) {
      assertHevcHeaderParserCore(candidate.proof);
      report.currentCoreLoopReference = readHevcHeaderLoopReference(await readFile(path.join(root, hevcHeaderLoopReference.file)), candidate.proof);
      report.currentCoreH264Regressions = readHeaderCoreH264Regressions(await Promise.all(headerCoreH264References.map(ref => readFile(path.join(root, ref.file)))), candidate.proof);
    } else if (startupProtected) {
      report.currentCoreSmallRegressions = readStartupSmallRegressions(await Promise.all(startupSmallRegressions.map(ref => readFile(path.join(root, ref.file)))), candidate.proof);
    } else {
    const bytes = await readFile(path.join(root, sustainedControl.file)); assert.equal(sha(bytes), sustainedControl.sha256);
    const prior = JSON.parse(bytes);
    assert.equal(prior.status, "passed-sustained-exact-aac-destination-comparison-not-public-acceptance");
    assertSameMkvNativeBuild(prior.candidateBuild, candidate.proof);
    assert.ok(prior.arms.some(a => a.mode === "reuse" && a.status === "passed-sustained-exact-aac-destination-arm"));
    report.sustainedControl = sustainedControl;
    }
    report.hostPreflight = await inspectStressHostMemory(); assert.equal(report.hostPreflight.safeToStart, true);
    const env = toolRuntime.env, input = await probeProtected(protectedPath, env);
    assertMkvProtectedSource(input);
    let priming;
    for await (const packet of probeMkvSustainedAac(protectedPath, { cwd: root, env })) { priming = packet.skip; break; }
    assert.equal(priming, mkvProtectedCopy.primingSamples);
    report.fixture = { bytes: mkvProtectedCopy.bytes, sha256: mkvProtectedCopy.sha256, seconds: mkvProtectedCopy.seconds,
      primaryVideo: "HEVC Main 1920x804 24fps", primaryAudio: "HE-AAC 48kHz 5.1", declaredPrimingSamples: priming };
    const browser = await inspectInstalledChromePin();
    const baseline = { browser, probe: input, candidate };
    if (headerProtected && !headerProtectedRepeats) {
      baseline.priorCompleteVideo = readPriorCompleteProtectedVideo(await readFile(path.join(root, protectedCompleteVideoReference.file)));
      report.priorCompleteVideoReference = baseline.priorCompleteVideo;
    }
    if (headerProtectedRepeats) {
      baseline.protectedReference = readHeaderProtectedReference(await readFile(path.join(root, headerProtectedReference.file)), candidate.proof);
      report.protectedReference = baseline.protectedReference;
    } else if (startupProtected || protectedRepeats || protectedFullDecode) {
      baseline.protectedReference = startupProtected ? readStartupProtectedReference(
        await readFile(path.join(root, protectedRepeatReference.file)), await readFile(path.join(root, protectedCompleteVideoReference.file)), candidate.proof)
        : readProtectedRepeatReference(await readFile(path.join(root, protectedRepeatReference.file)), candidate.proof);
      report.protectedReference = baseline.protectedReference;
    }
    if (headerStagedOriginalRepeats) {
      const bytes = await readFile(path.join(root, headerStagedReference.file)), staged = JSON.parse(bytes);
      baseline.productionWorkerSha256 = staged.arms[0].releaseWorker.sha256;
      baseline.productionStagedRecoveryReference = readHeaderStagedReference(bytes, candidate.proof, baseline.productionWorkerSha256);
      report.productionStagedRecoveryReference = baseline.productionStagedRecoveryReference;
    }
    if (headerProductionDirectOriginal) {
      baseline.productionDirectRecoveryReference = report.productionDirectRecoveryReference;
    }
    if (pipelineAb) {
      assertInstalledChromePinsEqual(browser, report.productionDirectRecoveryReference.browserPin);
      for (const [i, schedule] of pipelineOrder.entries()) {
        const count = pipelineRepeats && i === 0 ? 3 : 1;
        await arm("production-direct", protectedPath, null, { ...baseline, schedule }, count);
        const latest = report.arms.at(-1);
        assert.equal(latest.ownedRuntimeRemoved, true);
        assert.equal(latest.status, "passed-protected-repeat-session");
        assertInstalledChromePinsEqual(await inspectInstalledChromePin(), browser);
      }
    } else if (protectedRepeats) {
      for (const count of headerProtectedRetention ? [MKV_RETENTION_LIMITS.jobs] : [3, 1]) {
        if (headerProductionDirectOriginal) await arm("production-direct", protectedPath, null, baseline, count);
        else await arm(headerStagedOriginalRepeats ? "edit-list" : "reuse", protectedPath, null, baseline, count);
        assert.equal(report.arms.at(-1).ownedRuntimeRemoved, true, "Previous browser must be cleaned before another session");
        assert.equal(report.arms.at(-1).status, "passed-protected-repeat-session");
      }
    } else await arm("reuse", protectedPath, null, baseline);
    assertInstalledChromePinsEqual(await inspectInstalledChromePin(), browser);
    if (pipelineAb) {
      assert.deepEqual(report.arms.map(a => a.schedule), pipelineOrder);
      assert.deepEqual(report.arms.map(a => a.cases.length), pipelineRepeats ? [3, 1] : [1, 1, 1, 1]);
      const times = report.arms.flatMap(a => a.cases.map(c => c.metrics.elapsedMs));
      assert.ok(times.every(ms => Number.isFinite(ms) && ms > 0));
      report.elapsedMs = times;
      if (!pipelineRepeats) report.pairedReductionsPercent = [100 * (1 - times[1] / times[0]), 100 * (1 - times[2] / times[3])];
      report.status = pipelineRepeats ? "passed-pipeline-original-repeats-not-public-acceptance" : "completed-pipeline-original-ab-not-public-acceptance";
    } else if (protectedRepeats) {
      assert.deepEqual(report.arms.map(a => a.cases.length), headerProtectedRetention ? [MKV_RETENTION_LIMITS.jobs] : [3, 1]);
      report.status = headerProductionDirectOriginal ? "passed-unmodified-production-direct-original-repeats-not-public-acceptance" : headerStagedOriginalRepeats ? "passed-unmodified-production-staged-original-repeats-not-public-acceptance" : headerProtectedRetention ? "completed-header-core-protected-retention-diagnostic-not-acceptance" : headerProtectedRepeats ? "passed-header-core-protected-repeats-not-public-acceptance" : startupProtected ? "passed-startup-core-protected-repeats-not-public-acceptance" : "passed-protected-repeats-not-public-acceptance";
    } else if (protectedFullDecode) {
      assert.equal(report.arms[0].status, "passed-protected-complete-video-decode");
      assert.equal(report.arms[0].cases[0].validation.fullVideoDecode, true);
      report.status = "passed-protected-complete-video-decode-not-public-acceptance";
    } else {
      assert.equal(report.arms[0].status, "passed-first-protected-exact-aac-direct-reuse");
      report.status = headerProtected ? "passed-header-core-protected-not-public-acceptance" : startupProtected ? "passed-startup-core-protected-not-public-acceptance" : "passed-first-protected-exact-aac-direct-reuse-not-public-acceptance";
    }
  } else if (largeScaling) {
    assertHevcHeaderParserCore(candidate.proof);
    report.currentCoreLoopReference = readHevcHeaderLoopReference(await readFile(path.join(root, hevcHeaderLoopReference.file)), candidate.proof);
    report.currentCoreProtectedReference = readHeaderProtectedReference(await readFile(path.join(root, headerProtectedReference.file)), candidate.proof);
    report.hostPreflight = await inspectStressHostMemory(); assert.equal(report.hostPreflight.safeToStart, true);
    const created = await (near10GbScaling ? createNear10GbScalingSource(fixtureRuntime) : createLargeMkvScalingSource(fixtureRuntime));
    report.fixture = { ...created, sha256: await hashFile(created.file) };
    const reference = largeScalingRepeats || near10GbScaling || headerProductionDirectScaling
      ? readLargeScalingReference(await readFile(path.join(root, largeScalingReference.file)), candidate.proof) : null;
    if (near10GbScaling) report.prior5GBScalingReference = reference;
    if (largeScalingRepeats && !near10GbScaling) {
      assert.equal(created.bytes, reference.sourceBytes); assert.equal(report.fixture.sha256, reference.sourceSha256);
      report.largeScalingReference = reference;
    }
    let directContent, directRecovery, ioProfileModule;
    if (headerProductionDirectScaling) {
      directContent = near10GbScaling ? readNear10GbContentReference(await readFile(path.join(root, near10GbContentReference.file)), candidate.proof) : reference;
      assert.equal(created.bytes, directContent.sourceBytes);
      assert.equal(report.fixture.sha256, directContent.sourceSha256, "Regenerated source must match every byte of the prior complete independent validation");
      report.productionDirectScaleContentReference = directContent;
      directRecovery = report.productionDirectRecoveryReference;
      if (headerProductionDirectNear10GbIoProfile) {
        const tools = candidate.proof.build.artifacts;
        const loader = [...candidate.assets.values()].find(asset => asset.type === "text/javascript");
        ioProfileModule = buildMkvIoProfileModule(loader.body, tools["within-direct.mjs"].sha256);
        report.ioProfileModule = { ...ioProfileModule.proof, unchangedWasmSha256: tools["within-direct.wasm"].sha256 };
      }
      console.log(JSON.stringify({ status: "production-direct-scale-source-hash-verified", bytes: created.bytes, expectedOutputBytes: directContent.outputBytes }));
    }
    const baseline = { browser: boundEdgeBrowser ?? boundBraveBrowser ?? await inspectQualificationBrowser(), probe: await probe(created.file, fixtureRuntime.env),
      packetHashes: largeScalingRepeats || headerProductionDirectScaling ? null : await packets(created.file, fixtureRuntime.env), sourceBytes: created.bytes,
      candidate, largeReference: directContent ?? reference, productionDirectRecoveryReference: directRecovery, ioProfileModule };
    if (pipelineScale) assertInstalledChromePinsEqual(baseline.browser, directRecovery.browserPin);
    assert.equal(Number(baseline.probe.streams[0].nb_read_packets), scalingCase.expectedVideoPackets);
    if (near10GbScaling) assert.equal(Number(baseline.probe.streams[1].nb_read_packets), MKV_SCALE_NEAR10GB.expectedAudioPackets);
    report.fixture.sourceProbe = baseline.probe; report.fixture.sourcePacketHashes = baseline.packetHashes;
    if (headerProductionDirectReadAb) {
      const tools = candidate.proof.build.artifacts;
      const loader = [...candidate.assets.values()].find(asset => asset.type === "text/javascript");
      const loaders = Object.fromEntries(["control", "fill"].map(mode => [mode, buildMkvIoProfileModule(loader.body, tools["within-direct.mjs"].sha256, mode)]));
      assert.notEqual(loaders.control.proof.instrumentedModuleSha256, loaders.fill.proof.instrumentedModuleSha256);
      report.readAb = { order: mkvReadAbOrder, unchangedWasmSha256: tools["within-direct.wasm"].sha256, freshBrowserPerArm: true, cacheFlushed: false };
      for (const byobMode of mkvReadAbOrder) {
        await arm("production-direct", created.file, fixtureRuntime, { ...baseline, byobMode, ioProfileModule: loaders[byobMode] });
        const latest = report.arms.at(-1);
        assert.equal(latest.ownedRuntimeRemoved, true, "Do not start another arm with unresolved scratch ownership");
        console.log(JSON.stringify({ status: latest.status, byobMode, elapsedMs: latest.cases[0]?.ioProfile?.elapsedMs,
          nativeReadCalls: latest.cases[0]?.ioProfile?.read.calls, peakMiB: latest.memory?.incrementalPrivateMiB, failures: latest.failures }));
      }
      report.readAb.result = summarizeMkvReadAb(report.arms);
    } else for (const count of largeScalingRepeats ? [3, 1] : [1]) {
      if (headerProductionDirectScaling) await arm("production-direct", created.file, fixtureRuntime, baseline, count);
      else await arm("reuse", created.file, fixtureRuntime, baseline, count);
      assert.equal(report.arms.at(-1).ownedRuntimeRemoved, true);
      assert.equal(report.arms.at(-1).status, "passed-loop-source-fidelity-control");
    }
    assert.equal(await hashFile(created.file), report.fixture.sha256);
    assertQualificationBrowserPinsEqual(await inspectQualificationBrowser(), baseline.browser);
    if (largeScalingRepeats) assert.deepEqual(report.arms.map(a => a.cases.length), [3, 1]);
    if (pipelineNear) {
      report.status = "passed-pipeline-near10gb-repeats-not-public-acceptance";
    } else if (headerProductionDirectReadAb) {
      assert.equal(report.readAb.result.comparable, true, "A/B incomplete; not optimization evidence");
      report.status = "completed-production-direct-5gb-read-ab-not-acceptance";
    } else report.status = headerProductionStaticRetention ? "completed-production-static-5gb-renderer-diagnostic-not-acceptance" : headerProductionStaticRepeats ? "passed-production-static-5gb-repeats-not-public-acceptance" : headerProductionDirectIoProfile ? "completed-production-direct-near10gb-io-attribution-not-acceptance" : headerProductionDirectScaling ? "passed-unmodified-production-direct-scaling-not-repeats-or-public-acceptance" : near10GbScaling ? "passed-first-real-near10gb-scaling-not-repeats-or-public-acceptance" : largeScalingRepeats ? "passed-real-5gb-scaling-repeats-not-public-acceptance" : "passed-first-real-5gb-scaling-not-repeats-or-public-acceptance";
  } else if (headerProductionStaticSuspensionAb) {
    assert.ok(jspiExperiment);
    assertHevcHeaderParserCore(candidate.proof);
    const created = await createSustainedMkvSuspensionLoop(fixtureRuntime);
    const baseline = { browser: await inspectQualificationBrowser(), probe: await probe(created.file, fixtureRuntime.env),
      packetHashes: await packets(created.file, fixtureRuntime.env), expectedVideoPackets: created.expectedVideoPackets, candidate };
    assert.equal(Number(baseline.probe.streams[0].nb_read_packets), created.expectedVideoPackets);
    const { file, ...fixture } = created;
    report.fixture = { ...fixture, sha256: await hashFile(file), sourceProbe: baseline.probe, sourcePacketHashes: baseline.packetHashes };
    if (borrowWriteAb) {
      assert.equal(report.sourcePins[borrowRecoveryFile], borrowWriteAb[2], "Bound the preceding borrowed-writer adverse recovery");
      const receiptFile = path.join(root, borrowRecoveryFile), info = await lstat(receiptFile);
      assert.ok(info.isFile() && !info.isSymbolicLink() && info.size < mib);
      const receipt = await readFile(receiptFile);
      assert.equal(sha(receipt), borrowWriteAb[2]);
      const recovery = JSON.parse(receipt), [small] = recovery.arms;
      assert.equal(recovery.status, "passed-private-brave-unshared-jspi-borrow-small");
      assert.deepEqual(recovery.experimentalSuspensionCandidate.actualBuild, jspiExperiment.proof);
      for (const name of ["app/converter/ConverterApp.tsx", "workers/media-remux.ts", "workers/conversion.worker.ts",
        "workers/mkv-corrected-direct-output.ts", "lib/conversion-protocol.ts"])
        assert.equal(recovery.sourcePins[name], report.sourcePins[name], name);
      assertQualificationBrowserPinsEqual(small.browser, baseline.browser);
      assert.deepEqual(small.cases.map(c => c.state), ["complete", "cancelled", "complete", "error", "complete"]);
      assert.ok(small.ownedRuntimeRemoved && small.memory.incrementalPrivateMiB <= 250 && small.memory.cleanupAboveIdleMiB <= 96);
      const previous = await readFile(path.join(root, suspensionCleanupReference.file));
      const prior = readMkvSuspensionCleanupReference(previous, { fixture: report.fixture,
        job: JSON.parse(previous).experimentalSuspensionCandidate.actualBuild.job, artifacts: jspiExperiment.proof.control.sharedJspiArtifacts });
      baseline.sustainedReference = prior.output;
      baseline.jspiExperiment = jspiExperiment;
      report.borrowWriteAb = { order: mkvBorrowWriteAbOrder, smallRecovery: { file: borrowRecoveryFile, sha256: borrowWriteAb[2] },
        outputOracle: { file: prior.file, sha256: prior.sha256, ...prior.output }, freshBrowserSessions: true,
        samePhysicalInputAcrossArms: true, nativePickerExercised: false, osCachesDropped: false };
      for (const [index, strategy] of mkvBorrowWriteAbOrder.entries()) {
        baseline.writeTransferMode = strategy;
        await arm("production-direct", file, fixtureRuntime, baseline);
        assert.equal(report.arms.at(-1).ownedRuntimeRemoved, true);
        if (index >= 1 && report.arms.some(a => a.status !== "passed-loop-source-fidelity-control")) break;
      }
      assert.equal(await hashFile(file), report.fixture.sha256);
      assertQualificationBrowserPinsEqual(await inspectQualificationBrowser(), baseline.browser);
      report.borrowWriteAb.result = summarizeMkvBorrowWriteAb(report.arms, report.fixture, prior.output);
      assert.equal(report.borrowWriteAb.result.comparable, true, "Borrowed-write series incomplete; not speed, memory-delta or scale evidence");
      report.status = "completed-private-brave-unshared-borrow-write-ab-not-scale-or-public-acceptance";
    } else if (traceSuspensionCleanup) {
      baseline.cleanupReference = readMkvSuspensionCleanupReference(await readFile(path.join(root, suspensionCleanupReference.file)), {
        fixture: report.fixture, job: jspiExperiment.proof.job, artifacts: jspiExperiment.proof.candidate });
      baseline.sustainedReference = baseline.cleanupReference.output;
      baseline.jspiExperiment = jspiExperiment;
      report.cleanupReference = baseline.cleanupReference;
      await arm("production-direct", file, fixtureRuntime, baseline);
      const [current] = report.arms;
      assert.equal(current.ownedRuntimeRemoved, true);
      assert.ok(current.cleanupTrace, "The diagnostic did not reach the normal cleanup observation");
      assert.deepEqual(current.forbiddenRequests, []);
      if (current.status !== "passed-loop-source-fidelity-control") assert.deepEqual(current.failures,
        ["Error: Unchanged native peak/cleanup gate failed"], "Only the measured memory failure can coexist with a completed diagnostic");
      assert.equal(await hashFile(file), report.fixture.sha256);
      assertQualificationBrowserPinsEqual(await inspectQualificationBrowser(), baseline.browser);
      report.status = "completed-private-brave-cleanup-diagnostic-not-acceptance";
    } else if (inputWindowAb) {
      const prior = readMkvSuspensionCleanupReference(await readFile(path.join(root, suspensionCleanupReference.file)), {
        fixture: report.fixture, job: jspiExperiment.proof.job, artifacts: jspiExperiment.proof.candidate });
      baseline.sustainedReference = prior.output;
      baseline.jspiExperiment = jspiExperiment;
      report.inputWindowAb = { order: mkvInputWindowAbOrder, limitBytes: MKV_INPUT_STREAM_BYTES,
        outputOracle: { file: prior.file, sha256: prior.sha256, ...prior.output }, freshBrowserSessions: true,
        nativePickerExercised: false, osCachesDropped: false };
      for (const [index, strategy] of mkvInputWindowAbOrder.entries()) {
        baseline.inputWindowMode = strategy;
        await arm("production-direct", file, fixtureRuntime, baseline);
        assert.equal(report.arms.at(-1).ownedRuntimeRemoved, true);
        if (index >= 1 && report.arms.some(a => a.status !== "passed-loop-source-fidelity-control")) break;
      }
      assert.equal(await hashFile(file), report.fixture.sha256);
      assertQualificationBrowserPinsEqual(await inspectQualificationBrowser(), baseline.browser);
      report.inputWindowAb.result = summarizeMkvInputWindowAb(report.arms, report.fixture, prior.output);
      assert.equal(report.inputWindowAb.result.comparable, true, "Input-window series incomplete; not speed, memory-delta or scale evidence");
      report.status = "completed-private-brave-input-window-ab-not-scale-or-public-acceptance";
    } else {
    report.suspensionAb = { order: mkvSuspensionAbOrder, extent: mkvSuspensionAbExtent, freshBrowserSessions: true,
      samePhysicalInputAcrossArms: true, destinationContract: "one fresh browser-owned real destination handle on the repository test volume per arm",
      nativePickerExercised: false, osCachesDropped: false };
    for (const [index, suspension] of mkvSuspensionAbOrder.entries()) {
      baseline.jspiExperiment = suspension === "jspi" ? jspiExperiment : undefined;
      await arm("production-direct", file, fixtureRuntime, baseline);
      const current = report.arms.at(-1);
      assert.equal(current.ownedRuntimeRemoved, true);
      if (current.status === "passed-loop-source-fidelity-control" && !baseline.sustainedReference) {
        const [job] = current.cases;
        baseline.sustainedReference = { outputSha256: job.validation.outputSha256, outputBytes: job.metrics.outputBytes };
      }
      // Try each distinct engine once even if one fails. Never repeat a
      // failed first pair or go on if a second-pair gate fails.
      if (index >= 1 && report.arms.some(a => a.status !== "passed-loop-source-fidelity-control")) break;
    }
    assert.equal(await hashFile(file), report.fixture.sha256);
    assertQualificationBrowserPinsEqual(await inspectQualificationBrowser(), baseline.browser);
    report.suspensionAb.result = summarizeMkvSuspensionAb(report.arms, report.fixture);
    assert.equal(report.suspensionAb.result.comparable, true, "Matched series incomplete; not speed, memory-delta or scale evidence");
    report.status = "completed-private-brave-suspension-ab-not-scale-or-public-acceptance";
    }
  } else if (scalingLoopControl) {
    const created = await createSmallMkvScalingLoop(fixtureRuntime);
    const baseline = { browser: await inspectQualificationBrowser(), probe: await probe(created.file, fixtureRuntime.env),
      packetHashes: await packets(created.file, fixtureRuntime.env), candidate };
    assert.equal(Number(baseline.probe.streams[0].nb_read_packets), created.expectedVideoPackets);
    report.fixture = { ...created, sha256: await hashFile(created.file), sourceProbe: baseline.probe, sourcePacketHashes: baseline.packetHashes };
    if (hevcKnownDts) {
      const failureFile = "evidence/2026-11-15T00-31-57-030Z-mkv-startup-core-loop-source-control.json";
      const failure = await readFile(path.join(root, failureFile));
      assert.equal(sha(failure), "9e80b288d17288be539864a6493368668b0c18ee9c3f32acce245f580167a5b3");
      const prior = JSON.parse(failure);
      assert.equal(prior.status, "failed-not-acceptance");
      assert.equal(created.bytes, prior.fixture.bytes); assert.equal(report.fixture.sha256, prior.fixture.sha256);
      assert.equal(baseline.packetHashes, prior.fixture.sourcePacketHashes);
      report.unchangedFailedInputReference = { file: failureFile, sha256: sha(failure), sameEntireInputSha256: true };
    }
    if (headerStagedIntegration) {
      const referenceBytes = await readFile(path.join(root, hevcHeaderLoopReference.file));
      readHevcHeaderLoopReference(referenceBytes, candidate.proof);
      const prior = JSON.parse(referenceBytes), [priorArm] = prior.arms, [priorCase] = priorArm.cases;
      assert.equal(created.bytes, prior.fixture.bytes); assert.equal(report.fixture.sha256, prior.fixture.sha256);
      baseline.productionWorkerSha256 = priorArm.overlay.releaseWorkerSha256;
      baseline.productionStagedReference = { ...hevcHeaderLoopReference, outputBytes: priorCase.metrics.outputBytes,
        outputSha256: priorCase.validation.outputSha256, exactCurrentCoreAndEveryOutputByte: true, freshSmallContentDecodeStillRequired: true };
      report.currentCoreLoopReference = baseline.productionStagedReference;
    }
    if (headerProductionDirect) {
      assertHevcHeaderParserCore(candidate.proof);
      const referenceBytes = await readFile(path.join(root, hevcHeaderLoopReference.file));
      readHevcHeaderLoopReference(referenceBytes, candidate.proof);
      const prior = JSON.parse(referenceBytes), [priorCase] = prior.arms[0].cases;
      assert.equal(created.bytes, prior.fixture.bytes); assert.equal(report.fixture.sha256, prior.fixture.sha256);
      baseline.reference = { ...hevcHeaderLoopReference, outputBytes: priorCase.metrics.outputBytes, outputSha256: priorCase.validation.outputSha256 };
      report.currentCoreLoopReference = baseline.reference;
      if (!transferLifetime) {
        baseline.cancellationFixture = await createDirectPayloadCancellationFixture(fixtureRuntime);
        report.cancellationFixture = baseline.cancellationFixture;
      }
      if (jspiArtifact) { assert.ok(jspiExperiment); baseline.jspiExperiment = jspiExperiment; }
    }
    if (headerProductionDirect) await arm("production-direct", created.file, fixtureRuntime, baseline);
    else await arm(headerStagedIntegration ? "edit-list" : "reuse", created.file, fixtureRuntime, baseline);
    assert.equal(report.arms[0].status, "passed-loop-source-fidelity-control");
    assert.equal(await hashFile(created.file), report.fixture.sha256);
    assertQualificationBrowserPinsEqual(await inspectQualificationBrowser(), baseline.browser);
    report.status = transferLifetime ? "completed-small-worker-diagnostic-not-acceptance" :
      borrowedSmall ? "passed-private-brave-unshared-jspi-borrow-small" :
      unsharedJspi ? "passed-private-brave-unshared-jspi-small-unchanged-writer" : jspiArtifact ? "passed-private-brave-jspi-small-not-scale-or-public-acceptance" : traceInputLifecycle ? "passed-brave-input-lifecycle-diagnostic-not-scale-acceptance" : headerProductionStaticSmall ? "passed-production-static-small-not-public-or-scale-acceptance" : headerProductionDirect ? "passed-unmodified-production-direct-small-not-public-or-scale-acceptance" : headerStagedIntegration ? "passed-unmodified-production-staged-header-core-not-public-or-scale-acceptance" : "passed-loop-source-fidelity-control-not-large-file-or-public-acceptance";
  } else if (complexTimeline) {
    const fixture = path.join(fixtureRuntime.directory, `${syntheticName}.mkv`), originalFixture = path.join(root, selectedComplexFixture.file);
    assert.equal((await stat(originalFixture)).size, selectedComplexFixture.bytes);
    assert.equal(await hashFile(originalFixture), selectedComplexFixture.sha256);
    await copyFile(originalFixture, fixture);
    report.fixture = { ...selectedComplexFixture, copiedOnlyIntoOwnedScratch: true };
    const prior = JSON.parse(await readFile(path.join(root, protectedRepeatReference.file)));
    if (h264Vfr) {
      assert.equal(candidate.proof.build.source.candidateWrapperSha256, hevcHeaderParser ? hevcKnownDtsWrapperSha256 : startupCore ? h264StartupWrapperSha256 : probeDecoder ? h264ProbeWrapperSha256 : h264VfrWrapperSha256);
      assert.equal(candidate.proof.build.source.parentWrapperSha256, hevcHeaderParser ? h264StartupWrapperSha256 : startupCore ? h264ProbeWrapperSha256 : probeDecoder ? h264VfrWrapperSha256 : prior.candidateBuild.build.source.candidateWrapperSha256);
      assert.deepEqual(candidate.proof.build.wasmMemory, prior.candidateBuild.build.wasmMemory);
      assert.deepEqual(candidate.proof.build.source.mov, prior.candidateBuild.build.source.mov);
    } else assertSameMkvNativeBuild(prior.candidateBuild, candidate.proof);
    const baseline = { browser: await inspectInstalledChromePin(), probe: await probeProtected(fixture, fixtureRuntime.env), candidate,
      complexPackets: await complexPackets(fixture, fixtureRuntime.env), complexDecodedHashes: await complexDecodedHashes(fixture, fixtureRuntime.env) };
    report.fixture.sourceProbe = baseline.probe;
    report.fixture.decodedHashes = baseline.complexDecodedHashes;
    if (startupSimpleControl) {
      assert.equal(baseline.probe.streams[0].has_b_frames, 0);
      baseline.complexReference = readStartupComplexReference(await readFile(path.join(root, startupComplexReference.file)), report.fixture);
      report.complexReference = baseline.complexReference;
    }
    if (bframeControl) report.fixture.bframeSource = assertBFrameMkvSource(baseline.probe, baseline.complexPackets);
    await arm("reuse", fixture, fixtureRuntime, baseline);
    assert.equal(report.arms[0].status, "passed-complex-exact-aac-direct-reuse");
    assert.equal(await hashFile(fixture), selectedComplexFixture.sha256);
    assertInstalledChromePinsEqual(await inspectInstalledChromePin(), baseline.browser);
    report.status = positiveStartCandidate ? "passed-h264-positive-start-direct-reuse-not-public-acceptance" : bframeControl ? "passed-h264-bframes-direct-reuse-not-public-acceptance" : "passed-complex-exact-aac-direct-reuse-not-public-acceptance";
  } else {
  const fixture = path.join(fixtureRuntime.directory, `${syntheticName}.mkv`);
  if (sustained) {
    const bytes = await readFile(path.join(root, smallControl.file)); assert.equal(sha(bytes), smallControl.sha256);
    const small = JSON.parse(bytes);
    assert.equal(small.status, "passed-small-exact-aac-destination-control-not-speed-or-public-acceptance");
    assert.deepEqual(small.candidateBuild, candidate.proof);
    report.smallControl = smallControl;
  }
  if (pinnedHevc) {
    const reusable = path.join(root, mkvHevcRegressionFixture.file);
    assert.equal((await lstat(reusable)).size, mkvHevcRegressionFixture.bytes);
    assert.equal(await hashFile(reusable), mkvHevcRegressionFixture.sha256);
    await copyFile(reusable, fixture);
  } else await runNative(ffmpeg, ["-v", "error", "-n", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=24",
    "-f", "lavfi", "-i", "sine=frequency=553:sample_rate=48000", "-t", sustained ? "170" : "12", "-c:v", "libx265", "-preset", "ultrafast",
    "-x265-params", sustained ? "pools=2:frame-threads=1:log-level=error:keyint=48" : "pools=1:frame-threads=1:log-level=error:keyint=48",
    "-b:v", sustained ? "9000k" : "3600k", ...(sustained ? ["-maxrate", "9000k", "-bufsize", "18000k", "-fs", String(maxSustainedBytes)] : []),
    "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", fixture], fixtureRuntime.env, sustained ? 240000 : 90000);
  const bytes = (await stat(fixture)).size;
  report.generatedFixtureBytes = bytes;
  assert.ok(sustained ? bytes >= minSustainedBytes && bytes <= maxSustainedBytes : bytes > 2 * mib && bytes < 8 * mib, `Unexpected fixture size: ${bytes}`);
  const inputProbe = await probe(fixture, fixtureRuntime.env), packetHashes = await packets(fixture, fixtureRuntime.env);
  assert.deepEqual(inputProbe.streams.map(s => s.codec_name), ["hevc", "aac"]);
  assert.match(packetHashes, /^0,v,SHA256=[a-f0-9]{64}\r?\n1,a,SHA256=[a-f0-9]{64}$/i);
  report.fixture = { bytes, sha256: await hashFile(fixture), packetHashes };
  const baseline = { browser: await inspectInstalledChromePin(), probe: inputProbe, packetHashes,
    ...(sustained ? { sourcePcm: await decodedPcm(fixture, fixtureRuntime.env) } : { clocks: await packetClocks(fixture, fixtureRuntime.env) }) };
  if (stagedDiagnostic || editListCandidate) {
    const file = "evidence/2026-11-08T00-23-59-928Z-mkv-direct-reuse.json", retained = await readFile(path.join(root, file));
    const digest = sha(retained); assert.equal(digest, "1106498457688f125da4e7bce849af797293c63820a87bdc18025da0449553ac");
    baseline.retained = JSON.parse(retained); report.retainedDirectControl = { file, sha256: digest };
    if (!sustained) {
      assert.equal(packetHashes, baseline.retained.fixture.packetHashes);
      if (!pinnedHevc) assert.equal(bytes, baseline.retained.fixture.bytes);
    }
    for (const file of ["public/engines/remux/within-direct.mjs", "public/engines/remux/within-direct.wasm"])
      assert.equal(report.sourcePins[file], baseline.retained.sourcePins[file]);
    if (sustained) {
      assert.equal(inputProbe.format.format_name, "matroska,webm");
      assert.ok(Math.abs(Number(inputProbe.format.duration) - 170) < 0.05);
      assert.equal(Number(inputProbe.streams[0].nb_read_packets), 4080);
      report.fixture.durationSeconds = Number(inputProbe.format.duration);
      report.fixture.decodedPcm = baseline.sourcePcm;
      baseline.candidate = candidate;
      for (const mode of ["edit-list", "fresh", "reuse"]) {
        await arm(mode, fixture, fixtureRuntime, baseline);
        const outcome = report.arms.at(-1);
        assert.equal(outcome.ownedRuntimeRemoved, true, "Previous browser ownership must be resolved before a new arm");
        if (mode === "edit-list") assert.equal(outcome.status, "passed-sustained-exact-aac-destination-arm");
      }
      report.sustainedReference = baseline.reference;
    } else if (editListCandidate) {
      baseline.candidate = candidate;
      baseline.aac = { pcm: await decodedPcm(fixture, fixtureRuntime.env), packets: await aacPackets(fixture, fixtureRuntime.env) };
      report.fixture.aac = { pcm: baseline.aac.pcm, packets: baseline.aac.packets.length, edges: [baseline.aac.packets[0], baseline.aac.packets.at(-1)] };
      if (pinnedHevc) {
        const contentReference = readMkvHevcRegressionReference(await readFile(path.join(root, mkvStagedReference.file)), report.fixture);
        report.hevcContentReference = contentReference;
        if (probeHevcControl) {
          baseline.hevcReference = readMkvFixedHevcReference(await readFile(path.join(root, mkvFixedHevcReference.file)), report.fixture);
          report.hevcReference = baseline.hevcReference;
        }
      }
      if (exactAacCandidate) {
        const file = "evidence/2026-11-08T00-57-09-678Z-mkv-edit-list-candidate.json";
        const prior = await readFile(path.join(root, file)), sha256 = sha(prior);
        assert.equal(sha256, "a3517df868618a75f1e2c6576361eb2e189bcac42659acb809b66f8d1d926e7b");
        const predecessor = JSON.parse(prior);
        assert.deepEqual(report.fixture.aac, predecessor.fixture.aac, "Same source PCM and declared priming are required");
        assert.equal(report.fixture.packetHashes, predecessor.fixture.packetHashes);
        report.retainedTrimFailure = { file, sha256 };
      }
      if (compareDestinations) {
        baseline.reference = readMkvExactAacStagedReference(await readFile(path.join(root, mkvStagedReference.file)), candidate.proof, report.fixture);
        report.stagedReference = baseline.reference;
        for (const mode of ["edit-list", "fresh", "reuse"]) {
          await arm(mode, fixture, fixtureRuntime, baseline);
          const outcome = report.arms.at(-1);
          assert.equal(outcome.ownedRuntimeRemoved, true, "Previous browser ownership must be resolved before a new arm");
          if (mode === "edit-list") assert.equal(outcome.status, "passed-small-exact-aac-destination-arm");
        }
      } else await arm(pinnedHevc ? "reuse" : "edit-list", fixture, fixtureRuntime, baseline);
    } else await arm("staged", fixture, fixtureRuntime, baseline);
  } else for (const mode of ["fresh", "reuse"]) await arm(mode, fixture, fixtureRuntime, baseline);
  assert.equal(await hashFile(fixture), report.fixture.sha256);
  assertInstalledChromePinsEqual(await inspectInstalledChromePin(), baseline.browser);
  if (compareDestinations) {
    assert.deepEqual(report.arms.map(a => a.mode), ["edit-list", "fresh", "reuse"]);
    assert.ok(report.arms.every(a => a.status === (sustained ? "passed-sustained-exact-aac-destination-arm" : "passed-small-exact-aac-destination-arm")));
    const [, fresh, reuse] = report.arms;
    for (const key of ["commonPrivateWorkerSha256", "commonPrivateWriterSha256", "releaseWorkerSha256"]) assert.equal(fresh.overlay[key], reuse.overlay[key]);
    assert.notEqual(fresh.overlay.mediaArmSha256, reuse.overlay.mediaArmSha256);
    report.status = sustained ? "passed-sustained-exact-aac-destination-comparison-not-public-acceptance" : "passed-small-exact-aac-destination-control-not-speed-or-public-acceptance";
  } else if (fixedHevcBaseline) {
    assert.equal(report.arms[0].status, "passed-fixed-input-hevc-baseline");
    report.status = "passed-fixed-input-hevc-baseline-not-public-acceptance";
  } else if (probeHevcControl) {
    assert.equal(report.arms[0].status, "passed-probe-decoder-hevc-regression");
    report.status = "passed-probe-decoder-hevc-regression-not-public-acceptance";
  } else if (editListCandidate) {
    assert.equal(report.arms[0].status, "passed-unpublished-small-staged-clock-control");
    report.status = "passed-unpublished-small-staged-clock-control-not-public-acceptance";
  } else if (stagedDiagnostic) {
    assert.equal(report.arms[0].status, "completed-staged-timeline-diagnostic-not-acceptance");
    report.status = "completed-public-staged-clock-diagnostic-not-acceptance";
  } else {
    assert.ok(report.arms.every(a => a.status === "passed-private-small-direct-control"));
    const [fresh, reuse] = report.arms;
    for (const key of ["commonPrivateWorkerSha256", "commonPrivateWriterSha256", "releaseWorkerSha256"]) assert.equal(fresh.overlay[key], reuse.overlay[key]);
    assert.equal(new Set(report.arms.flatMap(a => a.cases.flatMap(c => c.validation?.outputSha256 ?? []))).size, 1);
    report.status = "passed-small-real-direct-buffer-ab-not-speed-or-public-acceptance";
  }
  }
} catch (error) { report.status = "failed-not-acceptance"; report.failures.push(String(error.stack ?? error).slice(0, 2048)); }
finally {
  await finishOwnedCleanup([
    async () => { if (toolRuntime) { await toolRuntime.close(); report.toolDownloadRemoved = true; } },
    async () => { if (fixtureRuntime) {
      assert.ok(report.arms.every(arm => arm.ownedRuntimeRemoved), "Never remove a fixture while browser ownership is unresolved");
      await fixtureRuntime.close(); report.fixtureRuntimeRemoved = true;
    } },
    async () => { if (!headerProductionDirect || report.originalBefore) { report.originalAfter = await original(); assert.deepEqual(report.originalAfter, report.originalBefore); } },
    async () => { for (const [file, pin] of Object.entries(report.sourcePins ?? {})) assert.equal(await hashFile(path.join(root, file)), pin); },
  ]).catch(error => { report.status = "failed-not-acceptance"; report.cleanupFailureDetails = boundedErrorDetails(error); report.failures.push(...error.errors.map(item => String(item).slice(0, 1024))); });
  const file = `${experimentPrefix}.json`; await writeFile(path.join(root, file), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ file, status: report.status, arms: report.arms.map(a => ({ mode: a.mode, status: a.status, failures: a.failures })), failures: report.failures }));
  if (report.status.startsWith("failed")) process.exitCode = 1;
}
