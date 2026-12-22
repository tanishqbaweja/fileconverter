// Headless public selector, full-original MOV, or elementary media UI checks.
import "./lib/hidden-unit-subprocesses.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, lstat, mkdir, readFile, readdir, statfs, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { createServer } from "node:net";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { chromium } from "playwright";
import { conversionProfiles, isPublishedProfile } from "../lib/capability-registry.ts";
import { createOwnedRuntimeScratch, finishOwnedCleanup } from "./lib/owned-runtime-scratch.mjs";
import { startOwnedProductionTestServer } from "./lib/owned-production-test-server.mjs";
import { inspectInstalledChromePin } from "./lib/installed-chrome-pin.mjs";
import { inspectStressHostMemory } from "./lib/host-memory-preflight.mjs";
import { queryReliableProcessIdentity } from "./lib/reliable-owned-identity.mjs";
import { startClassifiedChromiumMemoryMonitor } from "./lib/birth-type-capture.mjs";
import { prepareCensusMonitor, startCensusMonitor } from "./lib/windows-census-monitor.mjs";
import { stageTransportCensus } from "./lib/stage-transport-census.mjs";
import { createChromiumBurstRoleWitness } from "./lib/chromium-burst-role-witness.mjs";
import { checkedOriginal, checkProtectedMov, settleTree } from "./lib/protected-mkv-mov.mjs";
import { checkElementaryVideo, prepareElementaryVideo } from "./lib/check-elementary-video.mjs";
import { checkMobileVideo, prepareMobileVideo } from "./lib/check-mobile-video.mjs";
import { checkMp4Ivf, prepareMp4Ivf } from "./lib/check-mp4-ivf.mjs";
import { avcWebmQuery, stageAvcWebm, verifyAvcWebm } from "./lib/stage-avc-webm.mjs";
import { checkMediaBatch, prepareMediaBatch } from "./lib/check-media-batch.mjs";
import { preparePicker, verifyPicker, checkMkvPicker } from "./lib/check-mkv-picker.mjs";
import { checkMediaChapters, prepareMediaChapters } from "./lib/check-media-chapters.mjs";
import { checkControlledEgress } from "./lib/controlled-worker-egress.mjs";
import { checkAacChoice, prepareAacChoice } from "./lib/check-mkv-aac-choice.mjs";
import { stageAacCopy, verifyAacCopy } from "./lib/stage-mkv-aac.mjs";
import { checkWebmScale, prepareWebmScale } from "./lib/check-webm-scale.mjs";
import { checkAvc, stageAvc, verifyAvc } from "./lib/check-avc-frame-feed.mjs";
import { checkIsoAac, prepareIsoAac, prepareScaleAac } from "./lib/check-mkv-iso-aac.mjs";
import { prepareOfflineClock } from "./lib/iso-clock-offline.mjs";
import { hevcMovQuery, isoQuery, stageIsoClock, verifyIsoClock } from "./lib/stage-mkv-iso-clock.mjs";
import { hevcMp4Query as originalHevcQuery, packedHevcQuery, stageHevcMp4, verifyHevcMp4 } from "./lib/stage-hevc-mp4.mjs";
import { prepareHevcMp4Control, checkHevcMp4Control, checkHevcMp4Original } from "./lib/check-hevc-mp4.mjs";
import { checkOriginalHevcMov } from "./lib/check-original-hevc-mov.mjs";
import { checkHevcMovRepeats } from "./lib/check-hevc-mov-repeats.mjs";
import { checkOriginalM4a } from "./lib/check-original-m4a.mjs";
import { checkOriginalTransportStream, describeTransportPayloads } from "./lib/check-original-mpeg-ts.mjs";
import { checkOriginalSubrip, checkPublicSubrip } from "./lib/check-original-subrip.mjs";
import { stageVideoFlac, verifyVideoFlac, prepareVideoFlac, checkVideoFlac } from "./lib/check-video-flac.mjs";
import { checkOriginalVideoFlac, requireVideoFlacRecovery } from "./lib/check-video-flac-original.mjs";
import { checkMpeg4, stageMpeg4, verifyMpeg4, specialistQuery } from "./lib/check-mkv-mpeg4-aac.mjs";
import { checkOriginalMpeg4, originalJournal, requireMpeg4Recovery } from "./lib/check-mkv-mpeg4-original.mjs";
import { selectExactLocalOriginal } from "./lib/mpeg2-original-gate.mjs";
import { encodeBoundedValidationChunk } from "./lib/bounded-validation-chunk.mjs";
import { queryObservedPidCensus } from "./lib/owned-chromium-cleanup.mjs";
import { cleanupOwnedEdgeChromium as cleanupWithGrace, gracefulCdpExit } from "./lib/graceful-owned-chromium-cleanup.mjs";
import { reconcileChromiumBirths } from "./lib/reconcile-chromium-births.mjs";
import { selectOwnedLocalBrowserFile } from "./lib/select-owned-local-browser-file.mjs";
import { classifyPrivateRequest } from "./lib/private-browser-request.mjs";
import { isCompatibilityStaticPath } from "./lib/installed-compatibility-plan.mjs";
const root = path.resolve(import.meta.dirname, ".."), stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const runMov = process.argv[2] === "--original-mov";
const subrip = /^--subrip-(original|fresh|recovery|picker)$/.exec(process.argv[2] ?? "")?.[1];
const avcRejectOnly = process.argv[2] === "--avc-clock-write-recovery";
const avcRecovery = avcRejectOnly || process.argv[2] === "--avc-clock-recovery";
const avcStress = avcRecovery || process.argv[2] === "--avc-clock-stress";
const avcCopy = avcStress || process.argv[2] === "--avc-clock";
const avcWebm = /^--avc-webm-(default|caps|matrix|offline|limit|vp[89]-(?:stress|recovery))$/.exec(process.argv[2] ?? "")?.[1];
const avcWebmRecovery = avcWebm?.endsWith("-recovery");
const elementary = !!avcWebm || avcCopy || process.argv[2] === "--elementary-video";
const m4a = process.argv[2] === "--m4a-batch";
const trialReference = /^--mkv-aac-(?:clean|recovery)=(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z):([a-f0-9]{64})$/.exec(process.argv[2] ?? "");
const trialOriginal = !!trialReference || process.argv[2] === "--mkv-aac-original";
const fresh = trialReference ?? /^--m4a-clean=(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z):([a-f0-9]{64})$/.exec(process.argv[2] ?? "");
const rawReference = /^--mkv-raw-(stress|recovery)=(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z):([a-f0-9]{64})$/.exec(process.argv[2] ?? "");
const raw = rawReference?.[1] ?? (process.argv[2] === "--mkv-raw-clean" ? "clean" : null);
const recovery = raw === "recovery" || process.argv[2] === "--m4a-recovery" || !!trialReference?.[0].startsWith("--mkv-aac-recovery=");
const fullM4a = !!raw || trialOriginal || !!fresh || recovery || process.argv[2] === "--m4a-original";
const transportRecovery = process.argv[2] === "--mpeg-ts-recovery";
const nativeArm = /^--mpeg-ts-native-(packet|buffered)$/.exec(process.argv[2] ?? "")?.[1];
const censusTrial = !!nativeArm || process.argv[2] === "--mpeg-ts-census";
const transportRepeats = (censusTrial && !nativeArm) || process.argv[2] === "--mpeg-ts-repeats";
const transport = !!nativeArm || transportRepeats || transportRecovery || process.argv[2] === "--mpeg-ts-original";
if (transport && !censusTrial && (conversionProfiles.find(p => p.id === "mkv-to-mpeg-ts" && isPublishedProfile(p))?.maxTestedBytes ?? 0) < 2958573265)
  throw new Error("The protected MKV exceeds the enforced MPEG-TS input limit. Replay scripts/report-mkv-transport.mjs --check instead.");
const aacOffline = process.argv[2] === "--mkv-aac-offline";
const aacChoice = aacOffline || process.argv[2] === "--mkv-aac-choice";
const aacTrial = aacChoice || trialOriginal || !!raw;
const fullCopy = fullM4a || transport || aacChoice;
const mediaBatch = m4a || process.argv[2] === "--media-batch";
const mpeg4Recovery = /^--mpeg4-aac-recovery-(bframesrd)=(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z):([a-f0-9]{64})$/.exec(process.argv[2] ?? "");
const longVideo = process.argv[2] === "--mpeg4-aac-original";
const decisions = longVideo ? "bframesrd" : mpeg4Recovery?.[1] ?? /^--mpeg4-aac-(bframesrd)$/.exec(process.argv[2] ?? "")?.[1];
const mpeg4 = !!decisions;
const mp4FlacOnly = process.argv[2] === "--video-flac-mp4";
const flacRecovery = process.argv[2] === "--video-flac-recovery";
const originalFlac = process.argv[2] === "--video-flac-original";
const hevcSeries = /^--hevc-mov-(repeats|recovery)$/.exec(process.argv[2] ?? "")?.[1];
const hevcMov = !!hevcSeries || process.argv[2] === "--hevc-mov";
const hevcMp4Original = process.argv[2] === "--hevc-mp4-original";
const packedHevc = /^--hevc-mp4-packed-(dual|repeats|recovery|5gb|5gb-series)$/.exec(process.argv[2] ?? "")?.[1];
const hevcScaleSeries = packedHevc === "5gb-series";
const hevcScale = packedHevc === "5gb";
const hevcMp4Query = packedHevc ? packedHevcQuery : originalHevcQuery;
const hevcMp4Series = /^--hevc-mp4-(?:packed-)?(repeats|recovery)$/.exec(process.argv[2] ?? "")?.[1];
const hevcMp4 = !!packedHevc || !!hevcMp4Series || hevcMp4Original || process.argv[2] === "--hevc-mp4-dual";
const journaled = hevcScale || hevcMp4Original || longVideo || originalFlac || (hevcMov && !hevcSeries);
const videoFlac = originalFlac || flacRecovery || mp4FlacOnly || process.argv[2] === "--video-flac";
const releaseScale = process.argv[2] === "--avc-mp4-release-scale";
const avcProbe = releaseScale ? "release5gb" : /^--avc-mp4-probe-(control|candidate|5gb|picker|slot5gb|slot5gb-recovery|slot10gb|wide-control|wide-series|wide-recovery|wide-picker|wide-release)$/.exec(process.argv[2] ?? "")?.[1];
const widePicker = avcProbe==="wide-picker";
const wideRelease = avcProbe==="wide-release";
const shippedWide = widePicker || wideRelease;
if (["wide-control","wide-series","wide-recovery","picker","control","candidate","5gb"].includes(avcProbe))
  throw new Error("Archived AVC qualification. Replay scripts/report-avc-wide.mjs --check; use wide-picker for the public implementation.");
const avcWritePair = process.argv[2] === "--avc-mp4-write-ab";
const slotRecovery = releaseScale || avcProbe === "slot5gb-recovery";
const nearTen = avcProbe === "slot10gb";
const slotScale = nearTen || slotRecovery || avcProbe === "slot5gb";
const avcScale = slotScale || wideRelease;
const chapterStress = process.argv[2] === "--avc-chapters-stress";
const chapterRecovery = /^--avc-chapters-recovery=(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z):([a-f0-9]{64})$/.exec(process.argv[2] ?? "");
const chapterScale = process.argv[2] === "--avc-chapters-scale";
const chapterSeries = chapterScale || chapterStress || !!chapterRecovery;
const avcChapters = chapterSeries || process.argv[2] === "--avc-chapters";
const chapterQuery = isoQuery + "&mkv-direct=avc-chapters";
const chapterAssets = avcChapters ? await import("./lib/stage-avc-chapters.mjs") : null;
const avcMp4 = avcChapters || avcWritePair || !!avcProbe || /^--avc-mp4-(?:quality|stress|recovery=\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z:[a-f0-9]{64})$/.test(process.argv[2] ?? "");
const isoVariable = process.argv[2] === "--avc-chapters" || process.argv[2] === "--iso-clock-vfr" || process.argv[2] === "--avc-mp4-quality";
const isoOffline = process.argv[2] === "--iso-clock-offline";
const isoReference = chapterRecovery || /^--(?:iso-clock|avc-mp4)-recovery=(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z):([a-f0-9]{64})$/.exec(process.argv[2] ?? "");
const isoStress = chapterScale ? "scale" : chapterStress ? "stress" : avcWritePair ? "write-ab" : isoReference ? "recovery" : /^--(?:iso-clock|avc-mp4)-(stress|fresh)$/.exec(process.argv[2] ?? "")?.[1];
const isoClock = !!avcProbe || isoOffline || !!isoStress || isoVariable || process.argv[2] === "--iso-clock";
const avcHigh = process.argv[2] === "--software-avc-high-quality-4m";
const avc = avcHigh ? "quality" : /^--software-avc-(quality|realtime)(?:-4m)?$/.exec(process.argv[2] ?? "")?.[1];
const pickerDual = process.argv[2] === "--mp4-picker-dual";
const pickedScale = process.argv[2] === "--mp4-hevc-picked-5gb";
const pickedHevc = pickedScale || process.argv[2] === "--mp4-hevc-picked";
const pickedGate = pickedHevc ? await import("./lib/check-hevc-picked-file.mjs") : null;
let pickedPrior;
const pickerPrivacy = pickerDual || process.argv[2] === "--mp4-picker-privacy";
const mkvPicker = pickedHevc || pickerPrivacy || process.argv[2] === "--mp4-picker";
const vp9Mp4 = process.argv[2] === "--webm-vp9-mp4";
const vp9Gate = vp9Mp4 ? await import("./lib/check-webm-vp9-mp4.mjs") : null;
const vp9Build = vp9Mp4 ? await import("./lib/stage-webm-vp9-mp4.mjs") : null;
const privateSite = avcChapters || vp9Mp4 || (slotScale && !releaseScale) || mkvPicker || mpeg4 || videoFlac || hevcMov || hevcMp4 || avc;
const isoAac = isoClock || process.argv[2] === "--iso-aac";
const webmScale = /^--webm-scale-(control|5gb)$/.exec(process.argv[2] ?? "")?.[1];
if (webmScale && (conversionProfiles.find(p => p.id === "mkv-to-webm-av1" && isPublishedProfile(p))?.maxTestedBytes ?? 0)
    < (webmScale === "5gb" ? 5376999627 : 265064448))
  throw new Error("Both large MKV to WebM fixtures exceed the enforced copy limit. Replay scripts/report-webm-scale.mjs --check. Do not repeat revision 6772dccd.");
const egress = process.argv[2] === "--media-egress";
const mp4Ivf = /^--mp4-ivf-(control|repeat|recovery|av1|av1-recovery|picker)$/.exec(process.argv[2] ?? "")?.[1];
const mobile = mp4Ivf === "av1-recovery" ? "recovery" : mp4Ivf || /^--3gp-m4v-(control|repeat|recovery)$/.exec(process.argv[2] ?? "")?.[1];
const extraction = mp4Ivf === "av1-recovery" ? "mp4-ivf-av1" : mp4Ivf ? "mp4-ivf" : "3gp-m4v";
const chapters = egress || process.argv[2] === "--media-chapters";
const videoCheck = vp9Mp4 || !!mobile || mkvPicker || chapters || avc || hevcMov || hevcMp4 || isoAac || videoFlac || elementary || mediaBatch || mpeg4 || !!subrip || !!webmScale;
const suffix = avcChapters ? "-avc-chapters" : vp9Mp4 ? "-webm-vp9-mp4" : pickedHevc ? "-mp4-hevc-picked-" + (pickedScale ? "5gb" : "original") :
  avcMp4 ? "-mkv-avc-mp4" : pickerDual ? "-mp4-picker-dual" : mobile ? "-" + extraction + "-" + mobile : pickerPrivacy ? "-mp4-picker-privacy" : mkvPicker ? "-mkv-mp4-picker" : raw ? "-mkv-raw-" + raw : trialOriginal ? "-mkv-aac-" + (recovery ? "recovery" : fresh ? "clean" : "original") :
  aacOffline ? "-mkv-aac-offline" : aacChoice ? "-mkv-aac-choice" : egress ? "-media-egress" : chapters ? "-media-chapters" : avcWebm ? "-avc-webm-" + avcWebm : avc ? "-software-avc" : webmScale ? "-webm-scale-" + webmScale :
  isoAac ? "-mkv-iso-aac" : originalFlac ? "-video-flac-original" : videoFlac ? "-video-flac" : subrip ? "-mkv-subrip-" + subrip : fullM4a ? (fresh ? "-m4a-clean" : recovery ? "-m4a-recovery" : "-m4a-original") :
  packedHevc ? "-mkv-hevc-mp4-packed-" + packedHevc :
  hevcMp4 ? "-mkv-hevc-mp4-" + (hevcMp4Series || (hevcMp4Original ? "original" : "dual")) :
  hevcMov ? "-mkv-hevc-mov" + (hevcSeries ? "-" + hevcSeries : "") : longVideo ? "-mkv-mpeg4-original" : mpeg4 ? "-mkv-mpeg4-aac-" + (mpeg4Recovery ? "recovery-" : "") + decisions :
  nativeArm ? "-mpeg-ts-native-" + nativeArm : censusTrial ? "-mpeg-ts-census" : transportRepeats ? "-mpeg-ts-repeats" : transportRecovery ? "-mpeg-ts-recovery" : transport ? "-mpeg-ts-original" :
  m4a ? "-m4a-batch" : mediaBatch ? "-media-batch" : elementary ? "-elementary-video" : runMov ? "-mkv-original-mov" : "-mkv-publication-ui";
const original = path.join(root, "test.mkv");
const report = { schemaVersion: 1, startedAt: new Date().toISOString(), scope: "Unmodified production public/private selector and catalogue only; no conversion or memory acceptance",
  headless: true, windowsHide: true, conversions: 0, publicEngineReplacement: false, wholeGoalComplete: false, failures: [], requests: 0, forbiddenRequests: [], sourcePins: {} };
let runtime, server, child, browser, identity, monitor, preparedCensus;
let emptyChapterStartup=false;
const samples = [];
let draining, journal, roleSession, roleWitness, slotMonitor;
let uiDrainTimer, uiDrainError;
async function drain() {
  if (!monitor) return;
  draining ??= monitor.drain().then(async batch => {
    // Observe new large children across every phase, including validation
    // and cleanup. This does not wait for CDP, alter rows or gate a job.
    try { roleWitness?.observe(batch.samples, () => true); }
    catch { report.burstRoleWitnessUnavailable = true; }
    if (journal) {
      await journal.consume(batch);
      samples.push(...batch.samples);
      if (samples.length > 256) samples.splice(0, samples.length - 256);
      return;
    }
    assert.ok(samples.length + batch.samples.length <= (avcScale || chapterScale || hevcScaleSeries || pickedScale ? 30000 : 10000));
    samples.push(...batch.samples);
  }).finally(() => { draining = null; });
  return draining;
}
async function port() {
  const probe = createServer(); await new Promise((resolve, reject) => { probe.once("error", reject); probe.listen(0, "127.0.0.1", resolve); });
  const number = probe.address().port; await new Promise(resolve => probe.close(resolve)); return number;
}
try {
  assert.equal(process.platform, "win32"); assert.equal(process.argv.length, runMov || videoCheck || fullCopy ? 3 : 2);
  if (transport) report.scope = "One public HEVC/AAC MKV to MPEG-TS copy. Headless directory adapter, not repeat, release or playback-equivalence acceptance.";
  if (transportRepeats) report.scope = "Same-session HEVC/AAC MKV to MPEG-TS copies. Headless directory adapter. Not playback-equivalence or release acceptance.";
  if (censusTrial) report.scope = "Private pre-limit production build repeat. Same source and writer, 50 ms Windows census. Not public release or playback-equivalence acceptance.";
  if (nativeArm) report.scope = "Private 24 MiB HEVC/AAC MPEG-TS " + nativeArm + " arm. Full original, unchanged direct writer, 50 ms Windows census; not public acceptance.";
  if (fullM4a) report.scope = "Full original MKV AAC extraction. One independent complete PCM and packet comparison; subsequent jobs require full-file identity. Not video output.";
  if (recovery) report.scope = "Cancel after real output, recover, reject a write and recover on the full original. Content proof via identical output bytes.";
  if (mediaBatch) report.scope = "Public batch selection and blocked/successful production directory conversions; not stress or native picker acceptance.";
  if (m4a) {
    report.profileId = "mkv-to-m4a";
    report.scope = "MKV AAC to M4A: independent compressed and decoded audio, first-packet trim and serialized edit check for both batch outputs. No release or stress claim.";
  }
  if (elementary) report.scope = "Published elementary video profiles: production preview, direct save, FFprobe and complete decode. Not stress or promotion evidence.";
  if (avcWebm) {
    report.avcWebm = avcWebm;
    report.scope = "Packaged H.264 decoder to VP8/VP9 WebM; headless picker. " + avcWebm;
  }
  if (avcStress) {
    report.avcStress = true;
    report.scope = "Raw H.264 to MP4: three same-session direct saves at the published byte limit. No MKV or transcode acceptance.";
    if (avcRecovery) {
      report.avcRecovery = true;
      report.scope = "Raw H.264 to MP4: fresh session, cancel, save, write rejection, save at the same published limit.";
      if (avcRejectOnly) {
        report.avcRejectOnly = true;
        report.scope = "Raw H.264 to MP4: write rejection and recovery save at the published limit only.";
      }
    }
  }
  if (videoFlac) report.scope = "Private video packet copy plus AAC to 16-bit FLAC in streaming MKV. Not publication or scale acceptance. " +
    (originalFlac ? "One full original, HE-AAC 5.1, HEVC, SubRip and PNG." :
      flacRecovery ? "Interrupt the protected input twice; only the HEVC fixture can finish." :
      mp4FlacOnly ? "MP4 only." : "Two MKV fixtures and one MP4.");
  if (mpeg4) report.scope = "Private H.264/HEVC MKV to MPEG-4 Part 2 MP4 with AAC packet copy. Two deterministic fixtures, not full-source or publication acceptance.";
  if (mpeg4Recovery) report.scope = "Private encoder recovery only. Interrupt the original after output, inject write rejection, validate HEVC fixture after each. No full original save claim.";
  if (longVideo) report.scope = "One private full-original HEVC to MPEG-4 Part 2 encode with AAC copy. Not repeat, release or native picker acceptance.";
  if (runMov) report.scope = "Full test.mkv to QuickTime MOV stream copy. Production app with headless picker adapter; not MP4, repeat or publication acceptance.";
  if (hevcMov) report.scope = "Private HEVC/AAC copy to MOV on full test.mkv. Single headless production job, not a release.";
  if (hevcSeries) report.scope = "Private full HEVC MOV saves against a separately decoded file, not a release: " + hevcSeries;
  if (subrip) report.scope = "Headless full MKV subtitle extraction to SRT; not video output or a release claim. " + subrip;
  if (chapterScale) report.scope = "Private 1,103-second 255-chapter H.264 and AAC MP4 trial. No public change.";
  const disk = await statfs(root);
  report.availableBytes = disk.bavail * disk.bsize;
  assert.ok(report.availableBytes >= (journaled || hevcScaleSeries || hevcMp4Series || hevcSeries || mkvPicker || avcScale ? 24 : transport ? 12 : isoStress || runMov || fullM4a || mpeg4Recovery || flacRecovery ? 8 : 1) * 1024 ** 3);
  if (!videoCheck || (mkvPicker && !pickerPrivacy) || mpeg4Recovery || journaled || hevcScaleSeries || hevcMp4Series || hevcSeries || subrip || flacRecovery) report.originalBefore = await checkedOriginal(original);
  report.host = await inspectStressHostMemory(); assert.equal(report.host.safeToStart, true);
  for (const file of ["scripts/check-mkv-publication-hold.mjs", "app/converter/ConverterApp.tsx", "lib/capability-registry.ts", "lib/published-catalogue.ts", "evidence/public-profile-evidence.json",
    "lib/media-conversion-plan.ts", "scripts/lib/protected-mkv-mov.mjs", "scripts/lib/opfs-output-validation-backing.mjs", "workers/conversion.worker.ts", "workers/media-remux.ts"])
    report.sourcePins[file] = sha(await readFile(path.join(root, file)));
  report.browser = await inspectInstalledChromePin(); runtime = await createOwnedRuntimeScratch(privateSite || censusTrial || aacTrial ? "mkv-static-delivery-" : "mkv-publication-check-");
  report.runtime = runtime.directory;
  const fixture = path.join(runtime.directory, "selection-only.mkv");
  if (mkvPicker) {
    report.scope = "Private MKV MP4 direct selected file; unmodified picker flow with a headless OS dialog adapter, not native dialog or release acceptance.";
    for (const file of ["scripts/lib/check-mkv-picker.mjs", "vite.config.ts", "lib/mkv-picker-qualification.ts",
      "scripts/lib/mkv-static-package.mjs", "scripts/lib/mkv-worker-lifetimes.mjs", "workers/mkv-transfer.worker.ts",
      "scripts/lib/windows-census-monitor.mjs", "workers/mkv-output-pipeline.ts", "workers/mkv-minimum-read.ts",
      "workers/mkv-corrected-direct-output.ts", "lib/mkv-corrected-direct-qualification.ts", "lib/opfs-activity.ts"])
      report.sourcePins[file] = sha(await readFile(path.join(root, file)));
    if (pickerPrivacy) report.scope += " Synthetic-only network test with the production service worker controlling the page.";
    if (pickerDual) {
      report.scope += " HEVC and two different AAC tracks, independent packet, clock and full decode checks.";
      for (const file of ["scripts/lib/mkv-dual-track.mjs", "scripts/lib/mkv-mp4-timeline-boxes.mjs", "lib/m4v-configuration.ts"])
        report.sourcePins[file] = sha(await readFile(path.join(root, file)));
    }
    if (pickedGate) {
      for (const file of ["scripts/lib/check-hevc-picked-file.mjs","build/static-worker-assets.ts",
        "lib/mkv-iso-clock-qualification.ts","lib/staged-worker-coordinator.ts","public/sw.js","scripts/lib/iso-clock-offline.mjs",
        "scripts/lib/stage-hevc-mp4.mjs","scripts/lib/hevc-mp4-cache.mjs","scripts/lib/mkv-static-package.mjs",
        "scripts/lib/hevc-mp4-original-evidence.mjs","scripts/lib/check-hevc-mp4.mjs","scripts/lib/mkv-large-scaling.mjs",
        "scripts/lib/check-hevc-mp4-scale-series.mjs","scripts/lib/hevc-mp4-scale-evidence.mjs",
        "scripts/lib/mkv-mp4-timeline-boxes.mjs","scripts/lib/mkv-avc-scale.mjs","workers/random-access-destination.ts",
        "scripts/lib/cdp-realm-memory.mjs","scripts/lib/reliable-readonly-preflight.mjs","workers/mkv-input-reader-lifecycle.ts"])
        report.sourcePins[file] = sha(await readFile(path.join(root,file)));
      pickedPrior = await pickedGate.prepareHevcPicker(root,runtime,report,pickedScale);
    } else await preparePicker(root, runtime, report, { syntheticOnly: pickerPrivacy, dual: pickerDual });
  } else if (mobile) {
    report.scope = "3GP to MPEG-4 Part 2 elementary stream, headless directory adapter: " + mobile;
    for (const file of ["scripts/lib/check-mobile-video.mjs", "lib/media-source-inspection.ts", "lib/m4v-configuration.ts", "scripts/lib/windows-census-monitor.mjs"])
      report.sourcePins[file] = sha(await readFile(path.join(root, file)));
    if (mp4Ivf) {
      report.scope = "MP4 to video-only IVF packet extraction using the production browser and headless directory adapter: " + mobile;
      for (const file of ["scripts/lib/check-mp4-ivf.mjs","lib/mp4-ivf.ts","public/engines/remux/within-remux.wasm","public/engines/remux/within-remux.mjs"])
        report.sourcePins[file] = sha(await readFile(path.join(root,file)));
      await prepareMp4Ivf(runtime,report,mp4Ivf==="av1-recovery" ? "av1" : mobile);
    } else await prepareMobileVideo(runtime, report, mobile);
  } else if (aacTrial) {
    for (const name of ["stage-mkv-aac.mjs", "mkv-aac-native.mjs", "windows-census-monitor.mjs", "windows-memory-census-source.mjs",
      "windows-memory-census.cs", "windows-tree-monitor.cs", "windows-process-birth-proof.cs", "windows-tree-monitor-birth-aware.ps1",
      "persistent-chromium-memory.mjs", "birth-aware-memory-observer-source.mjs", "mkv-protected-repeat-contract.mjs"])
      report.sourcePins["scripts/lib/" + name] = sha(await readFile(path.join(root, "scripts/lib", name)));
    report.sourcePins["lib/mkv-aac-timing.ts"] = sha(await readFile(path.join(root, "lib/mkv-aac-timing.ts")));
    report.staged = await stageAacCopy(root, runtime, trialOriginal);
    if (raw) report.scope = "Full original to ADTS AAC, browser stream copy. Raw AAC cannot signal 5058 samples of startup trim. " + raw;
    if (trialOriginal) report.scope = "General engine control. Full MKV to M4A, structure and full byte identity with independently decoded original extraction. " +
      (recovery ? "Cancellation and write rejection, each followed by a save." : fresh ? "Fresh session." : "Three saves.");
  }
  if (aacChoice) {
    report.scope = "Original MKV inspection only. Two-track generated MKV to raw AAC and M4A, production headless directory adapter. Not a scale claim.";
    for (const file of ["scripts/lib/check-mkv-aac-choice.mjs", "lib/media-source-inspection.ts", "lib/mkv-aac-timing.ts",
      "scripts/lib/stage-mkv-aac.mjs", "scripts/lib/mkv-aac-native.mjs", "lib/staged-worker-coordinator.ts", "lib/conversion-protocol.ts",
      "lib/m4a-aac-edits.ts", "lib/fragmented-iso-output.ts", "scripts/lib/mkv-mp4-timeline-boxes.mjs",
      "public/engines/remux/within-remux.mjs", "public/engines/remux/within-remux.wasm"])
      report.sourcePins[file] = sha(await readFile(path.join(root, file)));
    report.input = await prepareAacChoice(runtime);
    if (aacOffline) for (const file of ["public/sw.js", "scripts/lib/iso-clock-offline.mjs", "scripts/lib/select-owned-local-browser-file.mjs"])
      report.sourcePins[file] = sha(await readFile(path.join(root, file)));
  } else if (chapters) {
    report.scope = "Public chapter preview and headless MP4 to MKV and MPEG-TS copy, generated media only. Not native picker or scale acceptance.";
    if (egress) {
      report.scope += " Separate controlled-worker probes send synthetic controls only to two counting loopback listeners.";
      for (const file of ["scripts/lib/controlled-worker-egress.mjs", "build/static-worker-assets.ts", "vite.config.ts", "dist/client/sw.js"])
        report.sourcePins[file] = sha(await readFile(path.join(root, file)));
    }
    for (const file of ["scripts/lib/check-media-chapters.mjs", "lib/media-source-inspection.ts", "public/sw.js",
      "workers/media-source-inspection.worker.ts", "lib/media-source-inspection-client.ts", "media/ffmpeg/within_remux.c",
      "public/engines/remux/within-remux.mjs", "public/engines/remux/within-remux.wasm"])
      report.sourcePins[file] = sha(await readFile(path.join(root, file)));
    report.inputs = await prepareMediaChapters(runtime);
  } else if (vp9Gate) {
    report.scope="Private VP9 packet copy and Opus to signed 16-bit ALAC in seekable MP4. Control only. No release approval.";
    for(const file of ["lib/webm-vp9-mp4.ts","scripts/lib/check-webm-vp9-mp4.mjs","scripts/lib/stage-webm-vp9-mp4.mjs",
      "scripts/lib/webm-vp9-mp4-build.mjs","media/ffmpeg/webm-vp9-mp4.inc","media/ffmpeg/within_remux.c",
      "lib/media-source-inspection.ts","workers/random-access-destination.ts","scripts/lib/windows-census-monitor.mjs",
      "scripts/lib/mkv-mp4-timeline-boxes.mjs","scripts/lib/video-flac-build.mjs"])
      report.sourcePins[file]=sha(await readFile(path.join(root,file)));
    report.staged=await vp9Build.stageVp9(root,runtime);
    report.fixture=await vp9Gate.prepareVp9(root,runtime);
  } else if (avc) {
    report.avcMode = avc;
    report.avcProfile = avcHigh ? "high" : "baseline";
    report.avcBitrate = process.argv[2].endsWith("-4m") ? 4000000 : 2000000;
    report.scope = "Software-preferred WebCodecs H.264 encoder alone. 72 generated I420 frames. No MKV decode, audio, container or release acceptance.";
    for (const file of ["scripts/lib/check-avc-frame-feed.mjs", "scripts/lib/avc-frame-feed.worker.mjs",
      "lib/elementary-video-inspection.ts", "workers/avc-encoder-clock.ts",
      "workers/webcodecs-avc-bridge.mjs", "workers/random-access-destination.ts", "lib/media-conversion-options.ts"])
      report.sourcePins[file] = sha(await readFile(path.join(root, file)));
    report.staged = await stageAvc(root, runtime);
  } else if (webmScale) {
    report.scope = "Explicit VP8/Opus MKV to WebM; single direct browser diagnostic, not HEVC or a release limit.";
    for (const file of ["scripts/lib/check-webm-scale.mjs", "scripts/lib/bounded-native-lines.mjs",
      "scripts/lib/select-owned-local-browser-file.mjs", "lib/media-source-inspection.ts",
      "public/engines/remux/within-remux.mjs", "public/engines/remux/within-remux.wasm",
      "workers/random-access-destination.ts", "lib/staged-worker-coordinator.ts"])
      report.sourcePins[file] = sha(await readFile(path.join(root, file)));
    report.fixture = await prepareWebmScale(runtime, webmScale);
    report.preLaunch = await inspectStressHostMemory();
    assert.ok(report.preLaunch.safeToStart);
  } else if (subrip) {
    for (const file of ["scripts/lib/check-original-subrip.mjs", "scripts/lib/bounded-native-lines.mjs",
      "workers/mkv-subrip.ts", "workers/mkv-input-reader-lifecycle.ts", "lib/timed-text-qualification.ts",
      "lib/browser-capabilities.ts", "lib/media-source-inspection.ts", "workers/random-access-destination.ts"])
      report.sourcePins[file] = sha(await readFile(path.join(root, file)));
  } else if (hevcMp4) {
    if (packedHevc) report.packedHevc = packedHevc;
    report.scope = hevcMp4Series ? "Private HEVC MP4 saves against a full decode: " + hevcMp4Series :
      hevcMp4Original ? "Single private full-original HEVC and AAC copy to MP4. Not repeat or release acceptance." :
      "Private HEVC MP4. Synthetic dual AAC control only; not public or large-file acceptance.";
    for (const file of ["scripts/lib/check-hevc-mp4.mjs","scripts/lib/mkv-dual-track.mjs","scripts/lib/stage-hevc-mp4.mjs",
      "scripts/lib/hevc-mp4-cache.mjs","evidence/2026-12-21-hevc-mp4-core.json",
      "scripts/lib/mkv-avc-mp4-build.mjs","scripts/lib/mkv-iso-clock-build.mjs","scripts/lib/mkv-mp4-timeline-boxes.mjs",
      "scripts/lib/mkv-worker-lifetimes.mjs","scripts/lib/windows-census-monitor.mjs","scripts/lib/cdp-realm-memory.mjs",
      "lib/mkv-iso-clock-qualification.ts","lib/media-source-inspection.ts","lib/conversion-protocol.ts",
      "workers/mkv-corrected-direct-output.ts","workers/mkv-minimum-read.ts","workers/mkv-output-pipeline.ts",
      "workers/random-access-destination.ts","workers/mkv-input-reader-lifecycle.ts"])
      report.sourcePins[file] = sha(await readFile(path.join(root,file)));
    report.staged = await stageHevcMp4(root, runtime);
    if (hevcScale || hevcScaleSeries || hevcMp4Original || hevcMp4Series) {
      if (hevcMp4Series) for (const name of ["hevc-mp4-original-evidence", "hevc-mov-original-evidence", "check-hevc-mov-repeats"]) {
        const file = "scripts/lib/" + name + ".mjs";
        report.sourcePins[file] = sha(await readFile(path.join(root, file)));
      }
      for (const name of ["hevc-mp4-control-evidence", "check-mkv-mpeg4-original", "check-original-hevc-mov",
        "lossless-native-memory-journal", "native-memory-peaks", "persistent-chromium-memory", "bounded-native-lines",
        "mpeg2-original-gate", "mkv-protected-copy-contract", "mkv-gap-aware-video-fidelity", "mkv-streaming-video-fidelity",
        "mkv-sustained-aac-fidelity", "mkv-full-video-decode", "mkv-header-protected-reference", "mkv-startup-core-reference",
        "cancel-browser-conversion-before-cleanup", "replay-original-video-journal"]) {
        const file = "scripts/lib/" + name + ".mjs";
        report.sourcePins[file] = sha(await readFile(path.join(root, file)));
      }
      const { requireHevcControl, requirePackedHevcControl } = await import("./lib/hevc-mp4-control-evidence.mjs");
      report.control = await (packedHevc ? requirePackedHevcControl : requireHevcControl)(report);
      if (hevcScale || hevcScaleSeries) {
        report.scope = hevcScaleSeries ? "Three synthetic 5.35 GB packed HEVC MP4 saves plus cancellation and rejected write after 4 GiB. Private only." :
          "First synthetic 5.35 GB private HEVC to MP4, packed local writer. Not repeat or release acceptance.";
        if (hevcScaleSeries) for (const name of ["check-hevc-mp4-scale-series","hevc-mp4-scale-evidence","check-hevc-mov-repeats"]) {
          const file = "scripts/lib/" + name + ".mjs";
          report.sourcePins[file] = sha(await readFile(path.join(root,file)));
        }
        for (const name of ["check-hevc-mp4-scale","mkv-large-scaling","mkv-large-scaling-reference","mkv-avc-scale",
          "select-owned-local-browser-file","replay-hevc-mov-series","hevc-mp4-original-evidence","streamed-decoded-hash",
          "linux-mkv-scale","mkv-hevc-header-core-reference","mkv-large-scaling-report"]) {
          const file = "scripts/lib/" + name + ".mjs";
          report.sourcePins[file] = sha(await readFile(path.join(root,file)));
        }
        const {prepareHevcScale} = await import("./lib/check-hevc-mp4-scale.mjs");
        await prepareHevcScale(runtime,report);
      }
    } else report.dual = await prepareHevcMp4Control(root, runtime);
    report.preLaunch=await inspectStressHostMemory();
    assert.ok(report.preLaunch.safeToStart);
  } else if (isoAac) {
    report.scope = "Public H.264 MKV copy to MOV and 3GP: packet clocks, AAC trim, full decode and fragment index. Not multi-GB or HEVC evidence.";
    for (const file of ["scripts/lib/check-mkv-iso-aac.mjs", "scripts/lib/mkv-mp4-timeline-boxes.mjs",
      "scripts/lib/mkv-sustained-aac-fidelity.mjs", "scripts/lib/mkv-streaming-video-fidelity.mjs",
      "lib/m4a-aac-edits.ts", "lib/media-source-inspection.ts", "workers/random-access-destination.ts",
      "public/engines/remux/within-remux.mjs", "public/engines/remux/within-remux.wasm"])
      report.sourcePins[file] = sha(await readFile(path.join(root, file)));
    if (slotScale) {
      const { checkedSeries,slotRefs } = await import("./report-mkv-avc-mp4.mjs");
      const proof = await checkedSeries(slotRefs,true,true);
      assert.ok(proof.passed && proof.source.bytes === 163327853);
      report.releaseProof = slotRefs;
      if (nearTen) {
        const { verifiedSlotRecovery } = await import("./report-mkv-avc-scale.mjs");
        report.scaleReference = await verifiedSlotRecovery();
        assert.ok(report.availableBytes >= 32 * 1024 ** 3);
      }
      if (slotRecovery) {
        for (const file of ["scripts/lib/mkv-avc-slot-recovery.mjs", "scripts/lib/reconcile-chromium-births.mjs"])
          report.sourcePins[file] = sha(await readFile(path.join(root,file)));
        const { slotContent,releaseAdmission } = await import("./lib/mkv-avc-slot-recovery.mjs");
        report.slotRecovery = slotContent;
        if (releaseScale) {
          assert.ok(!privateSite);
          const route = conversionProfiles.find(p=>p.id==="mkv-to-mp4-avc");
          assert.ok(route && isPublishedProfile(route) && route.maxTestedBytes===releaseAdmission.limit);
          assert.equal(sha(await readFile(path.join(root,releaseAdmission.picker))),releaseAdmission.pickerHash);
          report.releaseAdmission = releaseAdmission;
          const {verifiedSlotRecovery} = await import("./report-mkv-avc-scale.mjs");
          report.scaleReference = await verifiedSlotRecovery();
        }
      }
      const qualified = JSON.parse(await readFile(path.join(root,slotRefs[0][0])));
      for (const [file,digest] of Object.entries(qualified.sourcePins))
        if (/^(app|lib|workers|public)\//.test(file))
          assert.equal(sha(await readFile(path.join(root,file))),report.releaseAdmission?.changes[file] ?? digest,file);
      for (const file of ["scripts/lib/mkv-worker-lifetimes.mjs","scripts/lib/cdp-realm-memory.mjs"])
        report.sourcePins[file] = sha(await readFile(path.join(root,file)));
    }
    const wideGate = wideRelease ? await import("./lib/check-avc-wide-release.mjs") : null;
    if (wideGate) {
      assert.ok(!privateSite && !slotScale);
      for (const file of ["scripts/report-avc-wide.mjs","scripts/report-avc-wide-recovery.mjs",
        "scripts/lib/avc-wide-reference.mjs","scripts/lib/mkv-avc-slot-recovery.mjs",
        "scripts/lib/mkv-worker-lifetimes.mjs","scripts/lib/cdp-realm-memory.mjs",
        "scripts/lib/reliable-readonly-preflight.mjs","scripts/lib/installed-chrome-pin.mjs"])
        report.sourcePins[file] = sha(await readFile(path.join(root,file)));
      report.wideReference = await wideGate.releaseReference(report);
    }
    if (chapterScale) {
      assert.ok(report.availableBytes >= 24 * 1024 ** 3);
      const preparation=Date.now();
      preparedCensus=await prepareCensusMonitor(runtime);
      report.censusCompiledAt=Date.now();
      report.censusPreparationMs=report.censusCompiledAt-preparation;
      console.log(JSON.stringify({phase:"census-compiled",elapsedMs:report.censusPreparationMs}));
      for (const file of ["scripts/lib/mkv-avc-scale.mjs","scripts/lib/mkv-avc-slot-recovery.mjs","lib/mkv-avc-chapters.ts",
        "scripts/lib/failed-chapter-startup.mjs",
        "scripts/lib/mkv-protected-repeat-contract.mjs","scripts/lib/bounded-native-lines.mjs"])
        report.sourcePins[file] = sha(await readFile(path.join(root,file)));
    }
    report.inputs = chapterScale ? await prepareScaleAac(runtime,false,true,false,true,report) :
      avcProbe ? await prepareScaleAac(runtime, !avcScale, slotScale,nearTen) :
      await prepareIsoAac(root, runtime, isoVariable, !!isoStress, isoOffline, avcMp4, chapterSeries);
    if (shippedWide) {
      for (const file of ["scripts/lib/check-avc-wide-release.mjs","scripts/lib/iso-clock-offline.mjs",
        "scripts/lib/select-owned-local-browser-file.mjs","public/sw.js","public/engines/mkv-avc-mp4/wide-manifest.json"])
        report.sourcePins[file]=sha(await readFile(path.join(root,file)));
      if (widePicker) report.inputs.push(...await prepareIsoAac(root,runtime,false,false,true,true));
    }
    if (isoVariable) {
      for (const file of ["mkv-gap-aware-video-fidelity", "mkv-complex-presentation-timeline", "mkv-complex-fidelity",
        "mkv-direct-packet-clocks", "copied-audio-timing"]) {
        const pathName = "scripts/lib/" + file + ".mjs";
        report.sourcePins[pathName] = sha(await readFile(path.join(root, pathName)));
      }
      report.inspectVariableIntervals = true;
    }
    if (isoClock) {
      report.scope = "Production MKV H.264 and AAC to MOV/3GP. Final static package, headless picker adapter, not HEVC.";
      for (const file of ["scripts/lib/stage-mkv-iso-clock.mjs", "scripts/lib/mkv-iso-clock-build.mjs",
        "lib/mkv-iso-clock-qualification.ts", "lib/conversion-protocol.ts", "media/ffmpeg/within_remux.c"])
        report.sourcePins[file] = sha(await readFile(path.join(root, file)));
      if (avcMp4) {
        report.avcMp4 = true;
        for (const file of ["workers/mkv-output-pipeline.ts", "workers/mkv-corrected-direct-output.ts"])
          report.sourcePins[file] = sha(await readFile(path.join(root, file)));
        for (const file of ["scripts/lib/mkv-avc-mp4-build.mjs", "scripts/lib/stage-mkv-avc-mp4.mjs",
          "scripts/build-mkv-iso-clock.mjs", "media/ffmpeg/h264-startup-prefix.inc", "media/ffmpeg/h264-startup-dts.h",
          "scripts/lib/windows-census-monitor.mjs"])
          report.sourcePins[file] = sha(await readFile(path.join(root, file)));
        const { stageAvcMp4 } = await import("./lib/stage-mkv-avc-mp4.mjs");
        if (chapterAssets) {
          report.avcChapters = true;
          for (const file of ["scripts/lib/mkv-avc-chapters-build.mjs","scripts/lib/stage-avc-chapters.mjs",
            "scripts/lib/private-iso-build-pair.mjs","scripts/lib/avc-chapter-stress.mjs",
            "scripts/lib/mkv-worker-lifetimes.mjs","scripts/lib/cdp-realm-memory.mjs"])
            report.sourcePins[file] = sha(await readFile(path.join(root,file)));
          report.staged = await chapterAssets.stageAvcChapters(root,runtime);
          if (chapterSeries) {
            report.chapterSeries = isoStress;
            report.preLaunch = await inspectStressHostMemory();
            assert.ok(report.preLaunch.safeToStart);
          }
        } else if (avcProbe) {
          report.probeTrial = avcProbe;
          for (const file of ["scripts/lib/mkv-avc-scale.mjs", "scripts/lib/linux-mkv-scale.mjs",
            "scripts/lib/mkv-protected-repeat-contract.mjs", "scripts/lib/bounded-native-lines.mjs"])
            report.sourcePins[file] = sha(await readFile(path.join(root, file)));
          const { buildAvcTrial } = await import("./lib/mkv-avc-scale.mjs");
          report.staged = avcScale && !releaseScale && !wideRelease ? await buildAvcTrial(root, runtime, Number(report.inputs[0].facts.format.size),nearTen) :
            await stageAvcMp4(root);
          if (wideGate) await wideGate.verifyProductionInputs(report);
          if (slotRecovery) {
            const { checkSlotReference } = await import("./lib/mkv-avc-slot-recovery.mjs");
            await checkSlotReference(report);
          }
          report.preLaunch = await inspectStressHostMemory();
          assert.ok(report.preLaunch.safeToStart);
          report.isoRounds = avcScale ? 3 : 1;
        } else report.staged = await stageAvcMp4(root);
      } else report.staged = await stageIsoClock(root, runtime.directory);
      if (isoOffline) {
        report.scope = "Production H.264 + AAC MOV/3GP: online vs server-stopped offline; headless picker.";
        for (const file of ["scripts/lib/iso-clock-offline.mjs", "scripts/lib/select-owned-local-browser-file.mjs",
          "public/sw.js", "lib/browser-capabilities.ts"])
          report.sourcePins[file] = sha(await readFile(path.join(root, file)));
      }
      if (isoStress) {
        report.scope = "Production H.264 and stereo AAC synthetic 720p direct saves, not original HEVC. " + isoStress;
        report.isoRounds = isoStress === "stress" ? 3 : 1;
        report.isoRecovery = isoStress === "recovery";
        if (isoReference) report.referencePin = { file: "evidence/" + isoReference[1] + (chapterRecovery ? "-avc-chapters.json" : avcMp4 ? "-mkv-avc-mp4.json" : "-mkv-iso-aac.json"), digest: isoReference[2] };
      }
      if (avcMp4) report.scope = "Release H.264 MKV to MP4, production pipeline, direct handle and synthetic input only. No HEVC or multi-GB acceptance. " + (isoStress || "timing and content");
      if (avcChapters) report.scope = "Private H.264/AAC MP4 chapter and timing control; no public acceptance.";
      if (avcProbe) report.scope = avcScale ?
        "Private H.264 MKV + AAC to MP4, 5.39 GB synthetic input. Exact-size admission and candidate probe. Not HEVC or public qualification." :
        "H.264 high-rate startup regression. Two synthetic GOPs only, not scale or release proof: " + avcProbe;
      if (shippedWide) report.scope = "Production MKV H.264/AAC MP4 copy, per-file probe choice. Headless selected-handle adapter. " + avcProbe;
      if (slotScale) report.scope = "Shipped 2 MiB probe, 256 KiB slot, synthetic 5.42 GB H.264 + AAC. Private exact-size admission. No HEVC, high-rate or release approval.";
      if (nearTen) report.scope = "Private near-10 GB H.264/AAC synthetic. Released 256 KiB output slot. Exact-size admission; no HEVC or release approval.";
      if (releaseScale) report.scope = "Production dist H.264 and AAC MKV to MP4, public per-file limit, automatic plan. Headless directory adapter; no exact-size exception.";
      if (slotRecovery || wideRelease) report.scope += " Fresh save, cancellation and destination rejection beyond 4 GiB, each followed by a full recovery save in the same tab.";
      if (avcWritePair) {
        report.scope = "H.264 MP4 alternating one-slot vs current async copy. Same page build, input, browser session, one outstanding 256 KiB write. Not scale or release evidence.";
        report.writePair = { order: ["current","slot","slot","current","current","slot","slot","current"],
          minimumWins: 3, minimumMedianPercent: 5 };
      }
    }
  } else if (transport) {
    for (const file of ["scripts/lib/check-original-mpeg-ts.mjs", "scripts/lib/mpeg2-original-gate.mjs",
      "scripts/lib/mkv-large-scaling-repeat-report.mjs", "scripts/lib/mkv-protected-copy-contract.mjs",
      "lib/media-source-inspection.ts", "workers/random-access-destination.ts", "media/ffmpeg/within_remux.c",
      "lib/staged-worker-coordinator.ts", "public/engines/remux/within-remux.mjs", "public/engines/remux/within-remux.wasm"])
      report.sourcePins[file] = sha(await readFile(path.join(root, file)));
    if (censusTrial) {
      for (const name of ["stage-transport-census.mjs", "windows-census-monitor.mjs", "windows-memory-census-source.mjs",
        "windows-memory-census.cs", "windows-tree-monitor.cs", "windows-process-birth-proof.cs", "windows-tree-monitor-birth-aware.ps1",
        "persistent-chromium-memory.mjs", "birth-aware-memory-observer-source.mjs"])
        report.sourcePins["scripts/lib/" + name] = sha(await readFile(path.join(root, "scripts/lib", name)));
      if (nativeArm) for (const name of ["stage-transport-native.mjs", "mkv-transport-native.mjs", "mkv-iso-clock-build.mjs"])
        report.sourcePins["scripts/lib/" + name] = sha(await readFile(path.join(root, "scripts/lib", name)));
      report.privateBuild = await stageTransportCensus(root, runtime, nativeArm);
      assert.equal(report.privateBuild.sourceDigest, "c02de0ab78c1899862ab4a74191512f77528dce752892da9484bee03221533e0");
    }
    report.source = await describeTransportPayloads(runtime, original, false);
    report.preLaunch = await inspectStressHostMemory();
    assert.ok(report.preLaunch.safeToStart);
  } else if (fullM4a) {
    for (const file of ["scripts/lib/check-original-m4a.mjs", "scripts/lib/mkv-mp4-timeline-boxes.mjs",
      "scripts/lib/mkv-sustained-aac-fidelity.mjs", "lib/m4a-aac-edits.ts", "lib/media-source-inspection.ts",
      "public/engines/remux/within-remux.mjs", "public/engines/remux/within-remux.wasm",
      "lib/staged-worker-coordinator.ts", "workers/random-access-destination.ts"])
      report.sourcePins[file] = sha(await readFile(path.join(root, file)));
  } else if (videoCheck && !mobile) {
    for (const file of [mediaBatch || privateSite ? "scripts/lib/check-media-batch.mjs" : "scripts/lib/check-elementary-video.mjs",
      "scripts/lib/select-owned-local-browser-file.mjs", "lib/staged-worker-coordinator.ts", "lib/elementary-video-inspection.ts", "lib/media-source-inspection.ts",
      "lib/media-source-inspection-client.ts", "workers/media-source-inspection.worker.ts"])
      report.sourcePins[file] = sha(await readFile(path.join(root, file)));
    if (videoFlac) {
      for (const file of ["scripts/lib/check-video-flac.mjs", "scripts/lib/video-flac-build.mjs",
        "media/ffmpeg/within_video_flac.c", "lib/video-flac-qualification.ts", "lib/media-native-arguments.ts", "scripts/lib/mkv-static-package.mjs",
        "scripts/lib/mkv-streaming-video-fidelity.mjs", "scripts/lib/streaming-audio-fidelity.mjs",
        "scripts/lib/bounded-native-lines.mjs", "workers/random-access-destination.ts"])
        report.sourcePins[file] = sha(await readFile(path.join(root, file)));
      report.staged = await stageVideoFlac(root, runtime.directory);
    }
    if (mpeg4) {
      for (const file of ["scripts/lib/check-mkv-mpeg4-aac.mjs", "scripts/lib/mkv-mpeg4-aac-build.mjs",
        "lib/mkv-mpeg4-aac-qualification.ts", "scripts/lib/mkv-static-package.mjs", "scripts/lib/mkv-sustained-aac-fidelity.mjs",
        "lib/conversion-protocol.ts", "scripts/lib/mkv-mp4-timeline-boxes.mjs", "workers/random-access-destination.ts"])
        report.sourcePins[file] = sha(await readFile(path.join(root, file)));
      report.staged = await stageMpeg4(root, runtime.directory, decisions);
    }
    if (journaled || hevcSeries) {
      for (const name of ["check-mkv-mpeg4-original", "lossless-native-memory-journal", "native-memory-peaks",
        "mkv-mpeg4-aac-replay", "bounded-native-lines", "mpeg2-original-gate", "mkv-protected-copy-contract",
        "cancel-browser-conversion-before-cleanup", "persistent-chromium-memory", "birth-type-capture"]) {
        const file = "scripts/lib/" + name + ".mjs";
        report.sourcePins[file] = sha(await readFile(path.join(root, file)));
      }
      if (hevcMov) {
        for (const file of ["scripts/lib/stage-mkv-iso-clock.mjs", "scripts/lib/mkv-iso-clock-build.mjs",
          "scripts/lib/check-original-hevc-mov.mjs", "scripts/lib/mkv-mp4-timeline-boxes.mjs",
          "scripts/lib/mkv-sustained-aac-fidelity.mjs", "scripts/lib/mkv-gap-aware-video-fidelity.mjs",
          "scripts/lib/mkv-streaming-video-fidelity.mjs", "scripts/lib/mkv-full-video-decode.mjs",
          "workers/mkv-corrected-direct-output.ts", "workers/mkv-output-pipeline.ts",
          "lib/mkv-iso-clock-qualification.ts", "lib/conversion-protocol.ts", "media/ffmpeg/within_remux.c"])
          report.sourcePins[file] = sha(await readFile(path.join(root, file)));
        report.staged = await stageIsoClock(root, runtime.directory, true);
        if (hevcSeries) for (const file of ["scripts/lib/check-hevc-mov-repeats.mjs", "scripts/lib/hevc-mov-original-evidence.mjs",
          "scripts/lib/replay-original-video-journal.mjs", "scripts/lib/mkv-protected-repeat-contract.mjs"])
          report.sourcePins[file] = sha(await readFile(path.join(root, file)));
      } else if (originalFlac) {
        for (const file of ["scripts/lib/check-video-flac-original.mjs", "scripts/lib/check-original-subrip.mjs"])
          report.sourcePins[file] = sha(await readFile(path.join(root, file)));
        await requireVideoFlacRecovery(report);
      } else await requireMpeg4Recovery(report);
    } else if (videoFlac) report.inputs = await prepareVideoFlac(root, runtime, mp4FlacOnly, flacRecovery);
    else report.inputs = mediaBatch || mpeg4 ? await prepareMediaBatch(root, runtime) :
      await prepareElementaryVideo(root, runtime, avcCopy || !!avcWebm, avcStress || avcWebm === "limit" || avcWebmRecovery || avcWebm?.endsWith("-stress"));
    if (avcWebm) {
      for (const file of ["scripts/lib/avc-webm-build.mjs", "scripts/lib/stage-avc-webm.mjs",
        "scripts/lib/iso-clock-offline.mjs", "lib/avc-webm.ts", "scripts/lib/avc-fixture-clock.mjs",
        "scripts/lib/bounded-native-lines.mjs", "public/engines/avc-webm/build-manifest.json",
        "scripts/lib/check-elementary-video.mjs", "scripts/lib/avc-webm-validation.mjs",
        "lib/conversion-protocol.ts", "lib/media-native-arguments.ts", "media/ffmpeg/within_remux.c"])
        report.sourcePins[file] = sha(await readFile(path.join(root, file)));
      report.staged = await stageAvcWebm(root);
    }
    if (elementary && !avcWebm) for (const file of ["lib/avc-fragment-clock.ts", "lib/fragmented-iso-output.ts",
      "scripts/lib/avc-fixture-clock.mjs", "scripts/lib/bounded-native-lines.mjs", "public/engines/remux/within-remux.mjs", "public/engines/remux/within-remux.wasm"])
      report.sourcePins[file] = sha(await readFile(path.join(root, file)));
    if (avcStress || avcWebm) {
      report.preLaunch = await inspectStressHostMemory();
      assert.ok(report.preLaunch.safeToStart);
    }
    if (m4a) for (const file of ["scripts/lib/mkv-mp4-timeline-boxes.mjs", "lib/m4a-aac-edits.ts", "public/engines/remux/within-remux.mjs", "public/engines/remux/within-remux.wasm"])
      report.sourcePins[file] = sha(await readFile(path.join(root, file)));
  } else if (!runMov && !mobile) {
    for (const file of ["lib/mkv-hevc-limit.ts", "lib/mkv-webm-limit.ts", "lib/mkv-transport-limit.ts", "app/converter/PublishedFormatsCatalogue.tsx",
      "lib/media-source-inspection.ts", "lib/media-source-inspection-client.ts", "workers/media-source-inspection.worker.ts"])
      report.sourcePins[file] = sha(await readFile(path.join(root, file)));
    await copyFile(path.join(root, "fixtures/media/remux-source.mkv"), fixture);
    report.fixture = { bytes: (await lstat(fixture)).size, sha256: sha(await readFile(fixture)), reusableSourceModified: false };
  }
  server = await startOwnedProductionTestServer({ root, directory: runtime.directory, env: runtime.env, port: await port(), useOwnedMkvPackage: privateSite || censusTrial || aacTrial });
  report.serverLaunch = server.launchRecord;
  if (aacTrial) {
    report.served = await verifyAacCopy(server.baseURL, report.staged);
    report.engineRequests = [];
  }
  if (nativeArm) {
    const { verifyNativeTransport } = await import("./lib/stage-transport-native.mjs");
    report.served = await verifyNativeTransport(server.baseURL, report.privateBuild.native);
    report.engineRequests = [];
  }
  if (privateSite || isoClock || avcWebm) {
    report.served = shippedWide ? await (await import("./lib/check-avc-wide-release.mjs")).verifyWideRelease(server.baseURL,report.staged,widePicker) :
      chapterAssets ? await chapterAssets.verifyAvcChapters(server.baseURL,report.staged) :
      vp9Build ? await vp9Build.verifyVp9(server.baseURL,report.staged) :
      pickedGate ? await pickedGate.verifyPickedHevc(server.baseURL, report) :
      mkvPicker ? await verifyPicker(server.baseURL, report) :
      hevcMp4 ? await verifyHevcMp4(server.baseURL,report.staged) :
      await (avcWebm ? verifyAvcWebm : avc ? verifyAvc : isoClock || hevcMov ? verifyIsoClock : videoFlac ? verifyVideoFlac : verifyMpeg4)(server.baseURL, report.staged);
    report.engineRequests = [];
  }
  const profile = path.join(runtime.directory, "profile");
  report.launch = ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "about:blank"];
  child = spawn(report.browser.launcher.path, report.launch, { cwd: root, env: runtime.env, windowsHide: true, stdio: "ignore" });
  let spawnError; child.on("error", error => { spawnError = error; });
  identity = await queryReliableProcessIdentity(child.pid); assert.ok(identity); report.browserBirth = identity;
  await writeFile(path.join(runtime.directory, "browser-launch.json"), JSON.stringify({ identity, args: report.launch, windowsHide: true }) + "\n", { flag: "wx" });
  monitor = preparedCensus ? await preparedCensus.attach(child.pid) :
    vp9Mp4 || censusTrial || aacTrial || mkvPicker || mobile || avcMp4 || hevcMp4 ? await startCensusMonitor(child.pid, runtime)
    : await startClassifiedChromiumMemoryMonitor(child.pid, runtime.directory, 100);
  if (journaled) journal = await originalJournal(child.pid, runtime.directory, report);
  let debugPort;
  for (let attempt = 0; attempt < 45 && !debugPort; attempt++) {
    if (spawnError) throw spawnError;
    try { debugPort = /^(\d+)\r?\n/.exec(await readFile(path.join(profile, "DevToolsActivePort"), "utf8"))?.[1]; }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    if (!debugPort) await pause(250);
  }
  assert.ok(debugPort); browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`);
  const context = browser.contexts()[0], page = context.pages()[0], assets = new Set();
  const client = avcChapters || vp9Mp4 || censusTrial || aacTrial || mkvPicker || hevcMp4 || (slotScale && !releaseScale) ? path.join(runtime.directory, "site/client") : path.join(root, "dist/client");
  for (const dir of ["assets", "engines"]) for (const name of await readdir(path.join(client, dir), { recursive: true }))
    if (!name.includes("..")) assets.add(`/${dir}/${name.replaceAll("\\", "/")}`);
  for (const name of await readdir(client)) assets.add("/" + name);
  if (privateSite) for (const f of report.served) assets.add("/" + f.relative);
  if (mkvPicker) {
    // A controlled page can attempt a request that never reaches route().
    // Count attempts independently without copying bodies, headers or paths.
    const audit = report.pageTraffic = { reads: 0, unexpected: 0, controlledEngineResponses: 0 };
    page.on("request", req => {
      const url = new URL(req.url());
      if (!["GET", "HEAD"].includes(req.method()) || url.origin !== server.baseURL ||
          url.search || url.hash || (url.pathname !== "/" && !assets.has(url.pathname)))
        audit.unexpected++;
      else audit.reads++;
    });
    page.on("response", res => {
      if (res.fromServiceWorker() && res.status() === 200 &&
          report.served.some(a => res.url() === server.baseURL + "/" + a.relative))
        audit.controlledEngineResponses++;
    });
  }
  await context.route("**/*", async route => {
    const request = route.request(); let frameUrl = null; try { frameUrl = request.frame()?.url() ?? null; } catch {}
    const kind = classifyPrivateRequest({ method: request.method(), url: request.url(),
      postData: ["GET", "HEAD"].includes(request.method()) ? request.postData() : "blocked-non-read", frameUrl,
      serviceWorkerUrl: request.serviceWorker?.()?.url() ?? null }, server.baseURL);
    const recoveryPage = (avcRecovery || flacRecovery || recovery || transportRecovery || subrip === "recovery" || mobile === "recovery") && request.url() === server.baseURL + "/?test=1&directory=1&fault=write";
    const specialistPage = avcChapters && request.url() === server.baseURL + chapterQuery ||
      vp9Gate && request.url() === server.baseURL + vp9Gate.vp9Query ||
      avcWebm && (request.url() === server.baseURL + avcWebmQuery ||
      avcWebmRecovery && request.url() === server.baseURL + avcWebmQuery + "&fault=write") ||
      hevcMp4 && (request.url() === server.baseURL + hevcMp4Query ||
      hevcMp4Series === "recovery" && request.url() === server.baseURL + hevcMp4Query + "&fault=write") ||
      hevcMov && (request.url() === server.baseURL + hevcMovQuery ||
      hevcSeries === "recovery" && request.url() === server.baseURL + hevcMovQuery + "&fault=write") ||
      isoClock && (request.url() === server.baseURL + isoQuery ||
      avcWritePair && request.url() === server.baseURL + isoQuery + "&mkv-direct=avc-baseline" ||
      report.isoRecovery && request.url() === server.baseURL + isoQuery + "&fault=write") || mpeg4 && (request.url() === server.baseURL + specialistQuery ||
      mpeg4Recovery && request.url() === server.baseURL + specialistQuery + "&fault=write");
    if ((privateSite || isoClock || avcWebm || nativeArm || aacTrial) && report.served.some(f => request.url() === server.baseURL + "/" + f.relative))
      report.engineRequests.push(new URL(request.url()).pathname);
    if (++report.requests > 256 || !(kind === "browser-local" || kind === "app-static" && (specialistPage || recoveryPage || isCompatibilityStaticPath(request.url(), server.baseURL, assets)))) {
      if (report.forbiddenRequests.length < 16) {
        const record = { method: request.method(), urlSha256: sha(request.url()) };
        if (mkvPicker) {
          const category = value => {
            if (!value || value === "null") return "none";
            if (!URL.canParse(value)) return "unknown";
            const url = new URL(value);
            if (url.origin === server.baseURL) return "app";
            if (url.protocol === "chrome-extension:") return "extension";
            if (url.protocol === "chrome:") return "chrome";
            if (url.protocol === "about:") return "about";
            if (url.protocol === "https:" && /(^|\.)(googleapis\.com|google\.com|gvt1\.com)$/.test(url.hostname))
              return "google-host";
            return "other";
          };
          Object.assign(record, { at: Date.now(), resourceType: request.resourceType(),
            target: category(request.url()), frame: category(frameUrl),
            worker: category(request.serviceWorker?.()?.url()), origin: category(request.headers().origin),
            job: report.jobs?.length ?? 0, engineRequests: report.engineRequests.length });
        }
        report.forbiddenRequests.push(record);
      }
      await route.abort();
    } else await route.continue();
  });
  const errors = report.pageErrors = [];
  page.on("pageerror", error => { if (errors.length < 16) errors.push(String(error).slice(0,1024)); });
  await drain();
  if (runMov || videoCheck || fullCopy) {
    assert.equal(page.url(), "about:blank");
    // Allow startup processes time to finish, without changing stableWindow
    // or choosing between baselines. Stop at the first stable window.
    if (report.isoRecovery) report.blankTimeoutMs = 90000;
    report.blank = await settleTree(drain, samples, report.blankTimeoutMs);
    if (journaled || hevcScaleSeries || hevcMp4Series || hevcSeries || fullCopy || runMov || webmScale || mkvPicker || avcScale || chapterScale) {
      const script = "scripts/lib/chromium-burst-role-witness.mjs";
      report.sourcePins[script] = sha(await readFile(path.join(root, script)));
      try {
        roleSession = await browser.newBrowserCDPSession();
        const blankRow = samples.findLast(s => s.timestamp === report.blank.lastTimestamp);
        roleWitness = createChromiumBurstRoleWitness({ rootPid: identity.pid, blankRow,
          query: () => roleSession.send("SystemInfo.getProcessInfo") });
      } catch { report.burstRoleWitnessUnavailable = true; }
    }
    await context.addInitScript(`window.__WITHIN_AUDIO_VALIDATION_CHUNK__=(${encodeBoundedValidationChunk.toString()});`);
    if (slotScale || wideRelease || hevcMp4 || chapterSeries) {
      const { observeMkvWorkerLifetimes } = await import("./lib/mkv-worker-lifetimes.mjs");
      const debug = (await readFile(path.join(profile,"DevToolsActivePort"),"utf8")).trim().split(/\r?\n/)[1];
      assert.match(debug,/^\/devtools\/browser\/[a-f0-9-]+$/);
      slotMonitor = await observeMkvWorkerLifetimes({ browser,page,origin:server.baseURL,
        socketUrl:"ws://127.0.0.1:" + debugPort + debug, passive: Boolean(hevcMp4Series || hevcScaleSeries) });
      report.slotWorkers = slotMonitor.record;
    }
    const offline = aacOffline || isoOffline || widePicker || avcWebm === "offline" ? await prepareOfflineClock({ page, server, assets, report }) : null;
    if (widePicker) await (await import("./lib/check-avc-wide-release.mjs")).widePublicPicker(page,runtime,report);
    if (!mkvPicker) await page.goto(server.baseURL + (mp4Ivf === "picker" || aacChoice || chapters || mediaBatch || subrip === "picker" ? "/" :
      avcChapters ? chapterQuery : vp9Gate ? vp9Gate.vp9Query : avcWebm ? avcWebmQuery : hevcMp4 ? hevcMp4Query : hevcMov ? hevcMovQuery : isoClock ? isoQuery : mpeg4 ? specialistQuery : "/?test=1&directory=1"));
    if (mkvPicker) {
      uiDrainTimer = setInterval(() => {
        if (!draining && !uiDrainError) drain().catch(error => { uiDrainError = error; });
      }, 500);
      const check = async () => {
        await drain();
        if (uiDrainError) throw uiDrainError;
        assert.deepEqual(report.forbiddenRequests, []);
        assert.equal(report.pageTraffic.unexpected, 0);
      };
      const runPicker = pickedGate ? pickedGate.checkPickedHevc : checkMkvPicker;
      await runPicker({ runtime, page, browser, profile, report, samples, drain: check, original,
        origin: server.baseURL, debugPort, prior: pickedPrior, assets });
      assert.ok(report.pageTraffic.reads > 0 && report.pageTraffic.unexpected === 0);
      report.status = pickerPrivacy ? "passed-private-mp4-picker-privacy" : "passed-private-mkv-mp4-picked-file";
    } else if (mobile) {
      uiDrainTimer = setInterval(() => {
        if (!draining && !uiDrainError) drain().catch(error => { uiDrainError = error; });
      }, 500);
      await (mp4Ivf ? checkMp4Ivf : checkMobileVideo)({ runtime, page, profile, report, samples, drain, baseURL: server.baseURL, mobile });
      if (uiDrainError) throw uiDrainError;
      report.status = "passed-" + extraction + "-" + mobile;
    } else if (aacChoice) {
      try {
        await checkAacChoice({ runtime, page, profile, report, samples, drain, original, baseURL: server.baseURL, offline });
        if (offline) await offline.verify();
      } finally { await offline?.close(); }
      for (const asset of report.served) assert.ok(report.engineRequests.includes("/" + asset.relative));
      report.status = aacOffline ? "passed-mkv-aac-offline" : "passed-mkv-aac-choice";
    } else if (chapters) {
      await checkMediaChapters({ runtime, page, profile, report, samples, drain, server, baseURL: server.baseURL });
      if (egress) {
        await checkControlledEgress(browser, report, drain);
        assert.equal(report.egress.workerSha256, report.sourcePins["dist/client/sw.js"]);
      }
      report.status = egress ? "passed-media-egress" : "passed-media-chapters";
    } else if (subrip === "picker") {
      await checkPublicSubrip({ page, profile, report, samples, drain, original, root, stamp });
      report.status = "passed-public-mkv-subrip-adapted-picker";
    } else if (mediaBatch) {
      await checkMediaBatch({ runtime, page, profile, report, samples, drain, baseURL: server.baseURL });
      report.status = "passed-media-batch-preflight-and-save";
    } else {
      await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready");
      assert.equal(await page.evaluate(() => typeof window.__WITHIN_AUDIO_VALIDATION_CHUNK__), "function");
      assert.equal(await page.evaluate(() => crossOriginIsolated), true);
      if (vp9Gate) {
        await vp9Gate.checkVp9({page,profile,runtime,report,samples,drain});
        assert.deepEqual(report.pageErrors,[]);
        assert.deepEqual(report.engineRequests,report.served.map(s=>"/"+s.relative));
        report.status="passed-private-webm-vp9-mp4";
      } else if (avc) {
        await checkAvc({ page, profile, report, samples, drain, runtime });
        for (const asset of report.served) assert.ok(report.engineRequests.includes("/" + asset.relative));
        report.status = report.avc.result.encoded ? "passed-avc-encoder-only" : "unsupported-software-avc";
      } else if (webmScale) {
        await checkWebmScale({ page, profile, report, samples, drain, runtime });
        report.status = "passed-webm-scale-" + webmScale;
      } else if (hevcMp4) {
        if (hevcScaleSeries) {
          const {checkHevcScaleSeries} = await import("./lib/check-hevc-mp4-scale-series.mjs");
          await checkHevcScaleSeries({page,profile,runtime,report,samples,drain,baseURL:server.baseURL});
        } else if (hevcScale) {
          const {checkHevcScale} = await import("./lib/check-hevc-mp4-scale.mjs");
          await checkHevcScale({page,profile,runtime,report,samples,drain,journal,slotMonitor});
        } else if (hevcMp4Series) {
          const { checkHevcMp4Series } = await import("./lib/hevc-mp4-original-evidence.mjs");
          await checkHevcMp4Series({ page, profile, report, samples, drain, original, baseURL: server.baseURL },
            hevcMp4Series === "recovery");
        } else if (hevcMp4Original) {
          await checkHevcMp4Original({ page, profile, runtime, report, samples, drain, original, journal, slotMonitor });
        } else {
          uiDrainTimer = setInterval(() => {
            if (!draining && !uiDrainError) drain().catch(error => { uiDrainError = error; });
          }, 500);
          await checkHevcMp4Control({ page, profile, runtime, report, samples, drain, slotMonitor });
        }
        assert.deepEqual([...new Set(report.engineRequests)].sort(),report.served.map(a=>"/"+a.relative).sort());
        report.status = packedHevc ? "passed-private-hevc-mp4-packed-" + packedHevc :
        hevcMp4Series ? "passed-private-hevc-mp4-" + hevcMp4Series :
        hevcMp4Original ? "passed-single-private-hevc-mp4" : "passed-private-hevc-mp4-dual";
      } else if (hevcMov) {
        if (hevcSeries) await checkHevcMovRepeats({ page, profile, report, samples, drain, original, baseURL: server.baseURL },
          hevcSeries === "recovery");
        else await checkOriginalHevcMov({ runtime, page, profile, report, samples, drain, original, journal });
        for (const asset of report.served) assert.ok(report.engineRequests.includes("/" + asset.relative));
        report.status = hevcSeries ? "passed-private-hevc-mov-" + hevcSeries : "passed-single-private-hevc-mov";
      } else if (isoAac) {
        if (avcMp4) uiDrainTimer = setInterval(() => {
          if (!draining && !uiDrainError) drain().catch(error => { uiDrainError = error; });
        }, 500);
        try {
          await checkIsoAac({ runtime, page, profile, report, samples, drain, baseURL: server.baseURL, offline, slotMonitor });
          if (offline) await offline.verify();
        } finally { await offline?.close(); }
        if (isoClock) for (const asset of report.served) assert.ok(report.engineRequests.includes("/" + asset.relative));
        if (avcMp4) {
          assert.deepEqual(report.pageErrors, []);
          assert.deepEqual(report.forbiddenRequests, []);
          assert.deepEqual([...new Set(report.engineRequests)].sort(), report.served.map(a => "/" + a.relative).sort());
        }
        report.status = isoOffline ? "passed-release-mkv-iso-offline" : isoStress ? "passed-release-mkv-iso-" + isoStress :
          isoVariable ? "passed-release-mkv-iso-vfr-timelines" : isoClock ? "passed-release-mkv-iso-clock" : "passed-mkv-iso-aac";
      } else if (videoFlac) {
        if (originalFlac) await checkOriginalVideoFlac({ runtime, page, profile, report, samples, drain, original, journal });
        else await checkVideoFlac({ runtime, page, profile, report, samples, drain, original, baseURL: server.baseURL, recovery: flacRecovery });
        for (const asset of report.served) assert.ok(report.engineRequests.includes("/" + asset.relative));
        report.status = originalFlac ? "passed-private-video-flac-original" :
          flacRecovery ? "passed-private-video-flac-recovery" : "passed-private-video-flac-fixtures";
      } else if (mpeg4) {
        if (longVideo) await checkOriginalMpeg4({ runtime, page, profile, report, samples, drain, original, journal });
        else await checkMpeg4({ runtime, page, profile, report, samples, drain, original, baseURL: server.baseURL, recovery: mpeg4Recovery });
        for (const asset of report.served) assert.ok(report.engineRequests.includes("/" + asset.relative));
        report.status = longVideo ? "passed-single-protected-mpeg4-not-release" :
          mpeg4Recovery ? "passed-private-mkv-mpeg4-aac-recovery" : "passed-private-mkv-mpeg4-aac-fixtures";
      } else if (subrip) {
        await checkOriginalSubrip({ runtime, page, profile, report, samples, drain, original, mode: subrip, baseURL: server.baseURL });
        report.status = "passed-mkv-subrip-" + subrip;
      } else if (transport) {
        await checkOriginalTransportStream({ runtime, page, profile, report, samples, drain, original, baseURL: server.baseURL, transportRecovery, transportRepeats });
        if (nativeArm) for (const asset of report.served) assert.ok(report.engineRequests.includes("/" + asset.relative));
        report.status = transportRepeats ? "passed-original-mpeg-ts-repeats-not-acceptance" :
          transportRecovery ? "passed-original-mpeg-ts-recovery-not-acceptance" : "passed-single-original-mpeg-ts-not-acceptance";
      } else if (fullM4a) {
        await checkOriginalM4a({ root, runtime, page, profile, report, samples, drain, original, fresh, recovery, raw, rawReference, baseURL: server.baseURL });
        if (trialOriginal || raw) for (const asset of report.served) assert.ok(report.engineRequests.includes("/" + asset.relative));
        report.status = raw ? "passed-mkv-raw-" + raw : recovery ? "passed-m4a-recovery" : fresh ? "passed-m4a-original-clean" : "passed-m4a-original-three";
      } else if (elementary) {
        try {
          await checkElementaryVideo({ root, runtime, page, profile, report, samples, drain, baseURL: server.baseURL, offline });
          if (offline) await offline.verify();
        } finally { await offline?.close(); }
        report.status = avcWebm ? "passed-release-avc-webm-" + avcWebm : avcRejectOnly ? "passed-h264-clock-write-recovery" :
          avcRecovery ? "passed-h264-clock-recovery" : avcStress ? "passed-h264-clock-repeat" : "passed-elementary-video-preview-and-save";
      } else {
        await checkProtectedMov({ page, profile, original, report, samples, drain, options: { cwd: root, env: runtime.env } });
        report.status = "passed-single-original-mov-diagnostic-not-acceptance";
      }
    }
  } else {
  // A server-rendered file input may be visible before React has installed
  // its change handler. Wait for the actual capability and worker handshake.
  // A single Playwright timeout can span more than the 256-row native queue.
  uiDrainTimer = setInterval(() => {
    if (!draining && !uiDrainError) drain().catch(error => { uiDrainError = error; });
  }, 2000);
  await page.goto(server.baseURL);
  await page.locator(".readiness.ready").filter({ hasText: /^Ready$/ }).waitFor({ state: "attached" });
  report.publicWorkerReady = true;
  await page.getByTestId("file-input").waitFor();
  assert.equal(await page.evaluate(() => crossOriginIsolated), true);
  report.publicSelection = await selectOwnedLocalBrowserFile(page, fixture, runtime.directory);
  const select = page.getByTestId("format-select"); await select.waitFor();
  const held = conversionProfiles.find(p => p.id === "mkv-to-mp4");
  const notice = page.locator('[data-testid="withheld-profile-notice"][data-profile-id="mkv-to-mp4"]');
  await page.waitForFunction(() => document.querySelector('[data-testid="format-select"]')?.value === "mkv-to-mp4-avc");
  report.compatibleDefault = await select.inputValue();
  assert.equal(report.compatibleDefault, "mkv-to-mp4-avc");
  assert.equal(await notice.count(), 0);
  report.avcPlan = await page.getByTestId("media-conversion-plan").innerText();
  assert.match(report.avcPlan, /copy.*H\.264.*copy.*AAC.*21\.333 ms.*MP4 track edit list/is);
  report.isoTimingWarnings = {};
  for (const ext of ["mov", "3gp"]) {
    await select.selectOption("mkv-to-" + ext);
    const timing = page.getByTestId("media-plan-presentation-1").filter({ hasText: /Preserve the 21\.333 ms AAC startup skip/ });
    await timing.waitFor();
    report.isoTimingWarnings[ext] = await timing.innerText();
    assert.match(report.isoTimingWarnings[ext], /edit list/);
  }
  report.publicOptionIds = await select.locator("option").evaluateAll(nodes => nodes.map(n => n.value));
  assert.ok(report.publicOptionIds.includes("mkv-to-hevc"));
  assert.ok(report.publicOptionIds.includes("mkv-to-webm-av1"));
  assert.ok(report.publicOptionIds.includes("mkv-to-mpeg-ts"));
  assert.ok(!report.publicOptionIds.includes(held.id)); assert.ok(report.publicOptionIds.includes("mkv-to-mp4-mpeg4"));
  assert.equal(await page.evaluate(() => Boolean(window.__WITHIN_TEST__)), false);
  const search = page.getByRole("searchbox", { name: "Search supported formats", exact: true });
  await search.fill("mkv-to-hevc");
  const hevcCard = page.locator('#catalogue-results article[data-profile-id="mkv-to-hevc"]');
  await hevcCard.waitFor();
  report.hevcCatalogue = await hevcCard.innerText();
  assert.match(report.hevcCatalogue, /input limit/);
  await search.fill("mkv-to-webm-av1");
  const webmCard = page.locator('#catalogue-results article[data-profile-id="mkv-to-webm-av1"]');
  await webmCard.waitFor();
  report.webmCatalogue = await webmCard.innerText();
  assert.match(report.webmCatalogue, /input limit/);
  await search.fill("mkv-to-mpeg-ts");
  const transportCard = page.locator('#catalogue-results article[data-profile-id="mkv-to-mpeg-ts"]');
  report.transportCatalogue = await transportCard.innerText();
  assert.match(report.transportCatalogue, /input limit 140 MiB/);
  await search.fill("mkv-to-mp4");
  await page.waitForFunction(() => ![...document.querySelectorAll("#catalogue-results article")].some(n => n.dataset.profileId === "mkv-to-mp4"));
  assert.equal(await page.locator('#catalogue-results article[data-profile-id="mkv-to-mp4"]').count(), 0);
  const avcCard = page.locator('#catalogue-results article[data-profile-id="mkv-to-mp4-avc"]');
  report.avcCatalogue = await avcCard.innerText();
  assert.match(report.avcCatalogue, /input limit 5\.0 GiB/);
  report.publishedRoutes = conversionProfiles.filter(isPublishedProfile).length; assert.equal(report.publishedRoutes, 406);
  const screenshots = path.join(root, "output/playwright", stamp + "-mkv-publication-hold"); await mkdir(screenshots, { recursive: true });
  await avcCard.scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(screenshots, "avc-copy.png") });
  report.avcScreenshot = path.relative(root, path.join(screenshots, "avc-copy.png")); await drain();
  report.fullSelection = await selectExactLocalOriginal(page, original);
  await notice.waitFor();
  assert.equal(await notice.locator("strong").textContent(), held.publicationHold.title);
  assert.equal(await notice.locator("span").textContent(), held.publicationHold.reason);
  await notice.scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(screenshots, "public-hold.png") });
  report.screenshot = path.relative(root, path.join(screenshots, "public-hold.png")); await drain();
  await page.getByTestId("mkv-mov-unavailable").filter({ hasText: /HEVC/ }).waitFor();
  await page.getByTestId("mkv-destination-choice").filter({ hasText: /No automatic copy choice/ }).waitFor();
  report.originalOptions = await select.locator("option").evaluateAll(nodes => nodes.map(n => n.value));
  for (const id of ["mkv-to-mp4", "mkv-to-mp4-hevc", "mkv-to-mp4-avc", "mkv-to-mov", "mkv-to-hevc", "mkv-to-webm-av1", "mkv-to-mpeg-ts"]) assert.ok(!report.originalOptions.includes(id));
  report.transportRestriction = await page.getByTestId("mkv-transport-size-limit").innerText();
  assert.match(report.transportRestriction, /147,131,071 bytes.*250 MiB/);
  assert.ok(report.originalOptions.includes("mkv-to-webm"));
  report.webmRestriction = await page.getByTestId("mkv-webm-size-limit").innerText();
  assert.match(report.webmRestriction, /222,942,211 bytes.*250 MiB/);
  const details = page.getByTestId("source-inspection");
  const wasOpen = await details.evaluate(node => node.open);
  if (!wasOpen) await details.locator("summary").first().click();
  report.attachmentPreview = await page.getByTestId("media-attachment-0").innerText();
  assert.match(report.attachmentPreview, /PNG \(declared\).*25,923 bytes/);
  assert.equal(await page.getByTestId("media-attachment-1").count(), 0);
  if (!wasOpen) await details.locator("summary").first().click();
  const restriction = page.getByTestId("mkv-hevc-size-limit");
  report.hevcRestriction = await restriction.innerText();
  assert.match(report.hevcRestriction, /148,952,609 bytes.*250 MiB/);
  await restriction.scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(screenshots, "hevc-limit.png") });
  report.hevcScreenshot = path.relative(root, path.join(screenshots, "hevc-limit.png"));
  // No destination capability: size or codec preflight must fire before a writer.
  const worker = page.workers().find(w => w.url().includes("/assets/conversion.worker-"));
  assert.ok(worker);
  const refuseBeforeSave = profileId => page.evaluate(async ({ url, id }) => {
    const file = document.querySelector('input[type="file"]').files[0];
    const probe = new Worker(url, { name: "within-size-refusal" });
    let timer;
    try {
      return await new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error(id + " refusal deadline")), 15000);
        probe.onerror = () => reject(new Error(id + " preflight worker failed"));
        probe.onmessage = ({ data }) => {
          if (data.type === "ready") probe.postMessage({ type: "start", jobId: "limit", profileId: id,
            file, destination: { mode: "handle" } });
          else if (data.type === "error") resolve(data);
          else reject(new Error(id + " worker passed the input gate"));
        };
      });
    } finally { clearTimeout(timer); probe.terminate(); }
  }, { url: worker.url(), id: profileId });
  report.webmWorkerRefusal = await refuseBeforeSave("mkv-to-webm-av1");
  report.avcWorkerRefusal = await refuseBeforeSave("mkv-to-mp4-avc");
  assert.match(report.avcWorkerRefusal.message, /requires H\.264 video.*HEVC is not supported/);
  for (const key of ["inputBytes", "outputBytes", "peakWasmMemoryBytes", "peakPendingOperations"])
    assert.equal(report.avcWorkerRefusal.metrics[key], 0);
  assert.equal(report.webmWorkerRefusal.message, report.webmRestriction);
  for (const key of ["inputBytes", "outputBytes", "peakWasmMemoryBytes", "peakPendingOperations"])
    assert.equal(report.webmWorkerRefusal.metrics[key], 0);
  report.hevcWorkerRefusal = await refuseBeforeSave("mkv-to-hevc");
  assert.equal(report.hevcWorkerRefusal.message, report.hevcRestriction);
  assert.equal(report.hevcWorkerRefusal.metrics.outputBytes, 0);
  report.transportWorkerRefusal = await refuseBeforeSave("mkv-to-mpeg-ts");
  assert.equal(report.transportWorkerRefusal.message, report.transportRestriction);
  for (const key of ["inputBytes", "outputBytes", "peakWasmMemoryBytes", "peakPendingOperations"])
    assert.equal(report.transportWorkerRefusal.metrics[key], 0);
  await drain();
  report.fullDefault = await select.inputValue();
  assert.equal(report.fullDefault, "");
  assert.ok(await page.getByTestId("convert-button").isDisabled());
  await select.selectOption("mkv-to-mp4-mpeg4");
  assert.equal(await select.inputValue(), "mkv-to-mp4-mpeg4");
  report.publicWarning = await notice.innerText();
  assert.match(report.publicWarning, /2\.96 GB.*5\.35 GB recovery save reached 304\.8 MiB.*250 MiB.*without audio/);
  report.publishedAudioPlan = await page.getByTestId("media-plan-stream-1").innerText();
  assert.match(report.publishedAudioPlan, /exclude.*AAC/is);
  const picture = page.getByTestId("media-plan-attachment-0");
  report.mp4AttachmentPlan = await picture.innerText();
  assert.match(report.mp4AttachmentPlan, /exclude.*PNG.*source file only/is);
  await select.selectOption("mkv-to-flac");
  await picture.filter({ hasText: /first valid JPEG or PNG/ }).waitFor({ timeout: 10000 });
  report.flacAttachmentPlan = await picture.innerText();
  assert.match(report.flacAttachmentPlan, /native check.*PNG/is);
  await page.getByTestId("media-conversion-plan").screenshot({ path: path.join(screenshots, "attachment-plan.png") });
  report.attachmentScreenshot = path.relative(root, path.join(screenshots, "attachment-plan.png"));
  await select.selectOption("mkv-to-m4a");
  report.m4aAttachmentPlan = await picture.innerText();
  assert.match(report.m4aAttachmentPlan, /exclude.*PNG.*source file only/is);
  await page.getByText(/Startup trim is preserved when declared/).first().waitFor({ state: "attached" });
  report.audioTrimLimitationShown = true;
  await page.goto(server.baseURL + "/?test=1&directory=1");
  await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready");
  report.privateSelection = await selectOwnedLocalBrowserFile(page, fixture, runtime.directory);
  await select.locator('option[value="mkv-to-mp4"]').waitFor({ state: "attached" });
  assert.equal(await page.getByTestId("withheld-profile-notice").count(), 0);
  await selectExactLocalOriginal(page, original);
  await select.selectOption("mkv-to-mov");
  await page.getByText("MOV is unavailable for HEVC in MKV.", { exact: false }).first().waitFor({ state: "attached" });
  report.originalMovBlocked = await page.getByTestId("convert-button").isDisabled();
  assert.ok(report.originalMovBlocked);
  report.privateQualificationRetained = true;
  report.status = "passed-headless-selector-only-not-conversion-acceptance";
  }
  assert.deepEqual(errors, []); assert.deepEqual(report.forbiddenRequests, []);
} catch (error) { report.failures.push(String(error.stack ?? error)); process.exitCode = 1; }
finally {
  clearInterval(uiDrainTimer);
  try { await slotMonitor?.close(); }
  catch (error) { report.failures.push("Worker observer cleanup: " + error); process.exitCode = 1; }
  // A lost observation invalidates the evidence, never the obligation
  // to close the owned browser and reconcile its observed process births.
  try { await drain(); }
  catch (error) { report.failures.push("Final memory drain: " + error); process.exitCode = 1; }
  if (uiDrainError) { report.failures.push("UI memory drain: " + uiDrainError); process.exitCode = 1; }
  try {
    if (roleWitness) report.burstRoleWitness = roleWitness.close();
  } catch { report.burstRoleWitnessUnavailable = true; }
  finally {
    if (roleSession) await roleSession.detach().catch(() => { report.burstRoleWitnessUnavailable = true; });
  }
  try {
    if (identity) {
      const census = journal?.census() ?? samples;
      const observedPids = [...new Set([identity.pid, ...census.flatMap(s => (s.processes ?? []).map(p => p.pid))])];
      report.browserCleanup = await cleanupWithGrace({ identity, observedPids,
        requestGracefulClose: gracefulCdpExit(browser), disconnect: async () => { await browser?.close(); } });
      const current = await queryObservedPidCensus(observedPids);
      if (chapterScale && !census.length && report.failures.length && !report.blank) {
        assert.deepEqual(current,[]);
        emptyChapterStartup=true;
      } else {
        report.birthCleanup = reconcileChromiumBirths({ identity, observedPids, samples: census, current });
        assert.equal(report.birthCleanup.allObservedBirthsAbsent, true);
      }
    }
    report.memoryDiagnostic = journal ? { acceptanceMetric: false, reason: "All phases; active window under fullJob", ...journal.all() } :
      { acceptanceMetric: false, reason: videoCheck || fullCopy ? "Whole session; active conversion window reported separately" : runMov ? "Whole session; active window is reported separately under mov" : "UI-only, no conversion and no stable blank qualification", samples: samples.length,
      validSamples: samples.filter(s => Number.isFinite(s.privateBytes)).length, missingSamples: samples.filter(s => !Number.isFinite(s.privateBytes)).length,
      peakCompleteTreePrivateBytes: Math.max(...samples.filter(s => Number.isFinite(s.privateBytes)).map(s => s.privateBytes), 0) || null };
  } catch (error) { report.failures.push("Browser cleanup: " + error); process.exitCode = 1; }
  try {
    await finishOwnedCleanup([async () => (monitor ?? preparedCensus)?.close(), async () => server?.close()]);
    if ((privateSite || subrip || isoClock || avcWebm || censusTrial || aacTrial || mobile) && monitor) report.observer = monitor.ownershipSummary();
  } catch (error) { report.failures.push("Observer/server cleanup: " + error); process.exitCode = 1; }
  try {
    if (journal) await journal.save(path.join(root, "evidence", stamp + suffix + "-native.ndjson.gz"));
  } catch (error) { report.failures.push("Journal: " + error); process.exitCode = 1; }
  try {
    if (emptyChapterStartup) {
      const {verifyFailedChapterStartup}=await import("./lib/failed-chapter-startup.mjs");
      report.failedStartupCleanup=await verifyFailedChapterStartup(report,runtime);
    } else assert.ok(!child || report.birthCleanup?.allObservedBirthsAbsent, "Keep active profile for safe diagnosis");
    await runtime?.close(); report.ownedRuntimeRemoved = Boolean(runtime);
    for (const [file, hash] of Object.entries(report.sourcePins)) assert.equal(sha(await readFile(path.join(root, file))), hash, file);
  } catch (error) { report.failures.push("Owned cleanup/source pins: " + error); process.exitCode = 1; }
  try {
    if (!journaled && (runMov || videoCheck || fullCopy) && samples.length) {
      const file = "evidence/" + stamp + suffix + "-native.json.gz";
      const packed = gzipSync(JSON.stringify(samples));
      await writeFile(path.join(root, file), packed, { flag: "wx" });
      report.archive = { file, sha256: sha(packed), bytes: packed.length };
    }
    if (report.originalBefore) report.originalAfter = await checkedOriginal(original);
  } catch (error) { report.failures.push(String(error)); process.exitCode = 1; }
  if (report.failures.length) report.status = isoAac ? "failed-mkv-iso-aac" : videoFlac ? "failed-private-video-flac" : subrip ? "failed-mkv-subrip-" + subrip : mpeg4 ? "failed-private-mkv-mpeg4-aac" : fullM4a ? "failed-m4a-original" : mediaBatch ? "failed-media-batch" : elementary ? "failed-elementary-video" : runMov ? "failed-original-mov-diagnostic" : "failed-publication-ui-check";
  if (hevcMov && report.failures.length) report.status = "failed-private-hevc-mov";
  if (hevcMp4 && report.failures.length) report.status = packedHevc ? "failed-private-hevc-mp4-packed-" + packedHevc :
        hevcMp4Series ? "failed-private-hevc-mp4-" + hevcMp4Series :
        hevcMp4Original ? "failed-private-hevc-mp4-original" : "failed-private-hevc-mp4-dual";
  if (transport && report.failures.length) report.status = "failed-original-mpeg-ts";
  if (webmScale && report.failures.length) report.status = "failed-webm-scale-" + webmScale;
  if (vp9Mp4 && report.failures.length) report.status = "failed-private-webm-vp9-mp4";
  if (avc && report.failures.length) report.status = "failed-software-avc";
  if (chapters && report.failures.length) report.status = "failed-media-chapters";
  if (egress && report.failures.length) report.status = "failed-media-egress";
  if (mobile && report.failures.length) report.status = "failed-" + extraction + "-" + mobile;
  if (aacChoice && report.failures.length) report.status = "failed-mkv-aac-choice";
  if (raw && report.failures.length) report.status = "failed-mkv-raw-" + raw;
  if (avcWebm && report.failures.length) report.status = "failed-release-avc-webm";
  if (mkvPicker && report.failures.length) report.status = "failed-private-mkv-mp4-picked-file";
  if (pickerPrivacy && report.failures.length) report.status = "failed-private-mp4-picker-privacy";
  if (pickerDual) report.status = report.failures.length ? "failed-private-mp4-picker-dual" : "passed-private-mp4-picker-dual";
  if (pickedHevc) report.status = (report.failures.length ? "failed" : "passed") + "-private-mp4-hevc-picked-" +
    (pickedScale ? "5gb" : "original");
  if (avcMp4) report.status = (report.failures.length ? "failed" : "passed") + "-release-mkv-avc-mp4-" + (isoStress || "quality");
  if (avcChapters) report.status = (report.failures.length ? "failed" : "passed") + "-private-avc-chapters" + (chapterSeries ? "-" + isoStress : "");
  if (avcProbe) report.status = (report.failures.length ? "failed" : "passed") + "-mkv-avc-probe-" + avcProbe;
  if (releaseScale) report.status = (report.failures.length ? "failed" : "passed") + "-release-mkv-avc-mp4-scale";
  if (avcWritePair) report.status = (report.failures.length ? "failed" : "completed") + "-mkv-avc-slot-comparison";
  report.finishedAt = new Date().toISOString();
  const file = path.join(root, "evidence", stamp + suffix + ".json"); await writeFile(file, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ path: path.relative(root, file), status: report.status, failures: report.failures }));
}
