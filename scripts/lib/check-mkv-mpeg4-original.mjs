// One non-published, full-source HEVC -> MPEG-4 Part 2 + copied AAC job.
// Native subprocesses are independent validators only. No second media file.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, constants } from "node:fs";
import { copyFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { promisify } from "node:util";
import { createLosslessNativeMemoryJournal, compactLosslessNativeMemoryJournal } from "./lossless-native-memory-journal.mjs";
import { boundedNativeLines } from "./bounded-native-lines.mjs";
import { recoverySession } from "./mkv-mpeg4-aac-replay.mjs";
import { compareDisplayedFrames, checkDecodeOrder, checkMpeg4RateAndQuality } from "./check-mkv-mpeg4-aac.mjs";
import { compareMkvSustainedAac, probeMkvSustainedAac } from "./mkv-sustained-aac-fidelity.mjs";
import { mkvProtectedCopy, assertMkvProtectedSource } from "./mkv-protected-copy-contract.mjs";
import { readMkvMp4TimelineBoxes } from "./mkv-mp4-timeline-boxes.mjs";
import { bindProtectedMkvOutputValidationBacking, assertOpfsOutputValidationBackingUnchanged } from "./opfs-output-validation-backing.mjs";
import { selectExactLocalOriginal } from "./mpeg2-original-gate.mjs";
import { selectOwnedLocalBrowserFile } from "./select-owned-local-browser-file.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./cancel-browser-conversion-before-cleanup.mjs";
import { settleTree } from "./protected-mkv-mov.mjs";

const MiB = 1048576;
const deadline = 6 * 3600000;
const sha = async file => {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file, { highWaterMark: 262144 })) hash.update(chunk);
  return hash.digest("hex");
};

export async function requireMpeg4Recovery(report) {
  const file = "evidence/2026-12-20T16-32-09-268Z-mkv-mpeg4-aac-recovery-bframesrd.json";
  const sha256 = "4afe8f030718a7a30cb2af82f60a1a0911f9f4bbf2f278546b3ee9eaf9da09d4";
  const { report: previous } = await recoverySession(file, sha256);
  assert.equal(previous.status, "passed-private-mkv-mpeg4-aac-recovery");
  assert.deepEqual(previous.originalAfter, report.originalBefore);
  assert.deepEqual(previous.browser, report.browser);
  assert.deepEqual(previous.staged.build, report.staged.build);
  assert.equal(previous.staged.build.heapBytes, 64 * MiB);
  for (const [name, hash] of Object.entries(previous.sourcePins)) {
    if (name !== "scripts/check-mkv-publication-hold.mjs") assert.equal(report.sourcePins[name], hash, name);
  }
  for (const j of previous.jobs) {
    assert.equal(j.metrics.activeWorkerCount, 1);
    assert.equal(j.metrics.sharedArrayBufferBytes, 4);
    assert.ok(j.workerClosedAt >= j.start);
  }
  report.recovery = { file, sha256 };
}

export function samplePhase(job, at) {
  if (!job?.start || at < job.start) return "baseline";
  if (!job.end || at <= job.end) return "conversion";
  return job.validationStart && at >= job.validationStart && (!job.validationEnd || at <= job.validationEnd)
    ? "validation" : "cleanup";
}

export async function originalJournal(pid, directory, report) {
  const journal = await createLosslessNativeMemoryJournal(pid, path.join(directory, "mpeg4-native.ndjson"));
  const births = new Map();
  return {
    async consume(batch) {
      await journal.appendBatch({ ...batch, samples: batch.samples.map(s => ({
        ...s, phase: samplePhase(report.fullJob, Date.parse(s.timestamp)),
      })) });
      for (const sample of batch.samples) for (const p of sample.processes ?? []) {
        const key = p.pid + ":" + p.creationFileTime;
        if (!births.has(key)) {
          assert.ok(births.size < 512);
          births.set(key, p);
        }
      }
    },
    census: () => [{ processes: [...births.values()] }],
    active: () => {
      const p = journal.peaksExcept(["baseline", "validation", "cleanup"]);
      return { ...p, incrementalPrivateMiB: p.peak ? (p.peak.privateBytes - report.blank.privateBytes) / MiB : null };
    },
    all: () => journal.peaksExcept([]),
    async save(file) {
      const receipt = await journal.close().catch(async error => {
        report.journalFailure = String(error).slice(0, 400);
        return journal.failedReceipt();
      });
      const archive = await compactLosslessNativeMemoryJournal(receipt);
      await copyFile(archive.file, file, constants.COPYFILE_EXCL);
      assert.equal(await sha(file), archive.archiveSha256);
      report.archive = { file: "evidence/" + path.basename(file), sha256: archive.archiveSha256, bytes: archive.archiveBytes,
        rawSha256: receipt.sha256, rawBytes: receipt.bytes, records: receipt.records, complete: receipt.complete,
        maximumGapMs: receipt.summary?.maximumAcquisitionGapMs ?? null, replayed: archive.readbackVerified };
      assert.ok(receipt.complete);
    },
  };
}

const options = runtime => ({ cwd: runtime.directory, env: runtime.env, windowsHide: true,
  timeout: 7200000, timeoutMs: 7200000, maxBuffer: MiB });
const probe = async (file, runtime) => JSON.parse((await promisify(execFile)("ffprobe",
  ["-v", "error", "-show_format", "-show_streams", "-show_chapters", "-of", "json", file], options(runtime))).stdout);

async function validateOriginal(runtime, original, source, file, job) {
  const proof = job.validation = {}, out = await probe(file, runtime), [v, a] = out.streams, [sv, sa] = source.streams;
  proof.sha256 = await sha(file);
  proof.structure = {
    bytes: Number(out.format.size), duration: Number(out.format.duration), streams: out.streams.map(s => ({
      codec: s.codec_name, duration: s.duration, start: s.start_time, language: s.tags?.language ?? null,
      width: s.width, height: s.height, disposition: s.disposition, bitRate: s.bit_rate,
    })),
  };
  assert.deepEqual(out.streams.map(s => s.codec_name), ["mpeg4", "aac"]);
  assert.ok(out.format.format_name.split(",").includes("mp4"));
  assert.equal(proof.structure.bytes, job.metrics.outputBytes);
  assert.ok(proof.structure.bytes > 2.5e9 && proof.structure.bytes < 4 * 1024 ** 3);
  assert.ok(Math.abs(proof.structure.duration - mkvProtectedCopy.seconds) < 0.05);
  assert.deepEqual(out.chapters, source.chapters);
  assert.equal(a.tags?.language, "hin");
  const mismatches = proof.mismatches = [];
  for (const [input, output, fields] of [[sv, v, ["width", "height", "sample_aspect_ratio", "display_aspect_ratio", "pix_fmt",
    "r_frame_rate", "color_range", "color_space", "color_transfer", "color_primaries", "chroma_location"]],
  [sa, a, ["profile", "sample_rate", "channels", "channel_layout", "extradata_size"]]]) {
    for (const key of fields) if (output[key] !== input[key]) mismatches.push([input.index, key, input[key], output[key]]);
    for (const key of ["default", "forced", "hearing_impaired", "visual_impaired", "comment", "original"])
      if (output.disposition[key] !== input.disposition[key]) mismatches.push([input.index, key, input.disposition[key], output.disposition[key]]);
  }
  assert.ok(job.warnings.some(w => /subtitle.*excluded/i.test(w)) && job.warnings.some(w => /attachment.*excluded/i.test(w)));
  proof.timeline = await readMkvMp4TimelineBoxes(file, { protectedPrefix: true });
  assert.equal(proof.timeline.tracks[1].edits[0].mediaTimeTicks, "5058");
  const opts = options(runtime);
  proof.audio = await compareMkvSustainedAac(probeMkvSustainedAac(original, opts), probeMkvSustainedAac(file, opts));
  assert.equal(proof.audio.packets, 289221);
  assert.equal(proof.audio.initialSkipSamples, mkvProtectedCopy.primingSamples);
  const ffmpeg = args => promisify(execFile)("ffmpeg", ["-nostdin", "-xerror", "-nostats", ...args], opts);
  proof.audioPcm = (await ffmpeg(["-v", "error", "-threads", "1", "-i", file, "-map", "0:a:0", "-c:a", "pcm_s16le",
    "-f", "hash", "-hash", "sha256", "-"])).stdout.trim();
  assert.equal(proof.audioPcm, "SHA256=fb471aa05453872ec23aa688a15c4bc79657826a08edb26b7f42aea311286f43");
  const frames = input => boundedNativeLines("ffprobe", ["-v", "error", "-threads", "1", "-select_streams", "v:0", "-show_frames",
    "-show_entries", "frame=pts_time,best_effort_timestamp_time,pict_type:frame_side_data=", "-of", "compact=p=1:nk=0", input], opts);
  Object.assign(proof, await compareDisplayedFrames(frames(original), frames(file), mkvProtectedCopy.videoPackets));
  assert.equal(proof.pts.count, mkvProtectedCopy.videoPackets);
  assert.ok(proof.pts.maxErrorSeconds <= 0.001 + 1e-12);
  assert.ok(proof.pictures.output.B && proof.pictures.output.longestBRun <= 2);
  proof.order = await checkDecodeOrder(boundedNativeLines("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_packets",
    "-show_entries", "packet=pts_time,dts_time:packet_side_data=", "-of", "compact=p=1:nk=0", file], opts), proof.pts.count);
  assert.ok(proof.order.reordered > 0);
  const result = await ffmpeg(["-v", "info", "-threads", "2", "-i", original, "-threads", "2", "-i", file, "-filter_complex_threads", "1",
    "-filter_complex", "[0:v:0]settb=AVTB,setpts=PTS-STARTPTS[a];[1:v:0]settb=AVTB,setpts=PTS-STARTPTS[b];[a][b]ssim[checked]",
    "-map", "[checked]", "-an", "-f", "null", "-"]);
  proof.ssim = Number(/All:([0-9.]+)/.exec(result.stderr)?.[1]);
  proof.quality = checkMpeg4RateAndQuality(v, proof.ssim);
  assert.ok(proof.quality.rateWithin15Percent && proof.quality.ssimAtLeast098);
  assert.deepEqual(mismatches, []);
  proof.passed = true;
}

export function assertMpeg4Memory(memory, final = false) {
  assert.equal(memory.unavailableSamples, 0, "Unavailable active Chrome sample");
  if (final) assert.ok(memory.validSamples > 0);
  if (memory.validSamples) assert.ok(Number.isFinite(memory.incrementalPrivateMiB) && memory.incrementalPrivateMiB <= 250,
    "Full Chrome tree exceeded 250 MiB: " + memory.incrementalPrivateMiB);
}

async function withDrains(drain, fn) {
  let pending, failure;
  const timer = setInterval(() => {
    if (!pending && !failure)
      pending = drain().catch(error => { failure = error; }).finally(() => { pending = null; });
  }, 1500);
  try { await fn(); }
  finally { clearInterval(timer); await pending; }
  if (failure) throw failure;
}

export function checkOriginalMpeg4(context) {
  return checkOriginalVideo(context, {
    name: "test.mp4", profileId: "mkv-to-mp4-mpeg4", quotaGiB: 4, heapMiB: 64,
    audioPlan: /Copy AAC packets/, videoPlan: /encoded as MPEG-4 Part 2.*source presentation timestamps/,
    bind: bindProtectedMkvOutputValidationBacking, validate: validateOriginal,
  });
}

// Keep one observation/cleanup path for the original-file jobs. Only
// the explicit destination contract and independent oracles differ.
export async function checkOriginalVideo({ page, profile, runtime, report, samples, drain, original, journal, slotMonitor }, policy) {
  const { name, profileId, quotaGiB, heapMiB, audioPlan, videoPlan, bind, validate } = policy;
  const hevcMov = name === "test.mov" && profileId === "mkv-to-mov" && quotaGiB === 4 && heapMiB === 24;
  const scale = name === "within-test-scaled-hevc.mp4" && profileId === "mkv-to-mp4-hevc" &&
    heapMiB === 24 && report.packedHevc === "5gb" && quotaGiB === 6;
  const hevcMp4 = scale || (name === "test.mp4" && profileId === "mkv-to-mp4-hevc" && quotaGiB === 4 && heapMiB === 24);
  assert.ok((name === "test.mp4" && profileId === "mkv-to-mp4-mpeg4" && quotaGiB === 4 && heapMiB === 64) ||
    (name === "test-flac.mkv" && profileId === "mkv-to-mkv-flac" && quotaGiB === 12 && heapMiB === 32) || hevcMov || hevcMp4);
  const source = await probe(original, runtime);
  if (scale) policy.checkSource(source);
  else assertMkvProtectedSource(source);
  report.loaded = await settleTree(drain, samples);
  if (hevcMp4) await slotMonitor.capture("loaded");
  const job = report.fullJob = { sourceCodec: "hevc", profileId, workerClosedAt: null };
  job.selection = scale ? await selectOwnedLocalBrowserFile(page, original, runtime.directory) :
    await selectExactLocalOriginal(page, original);
  if (scale) assert.equal(job.selection.selectedFileBytes, report.fixture.bytes);
  await page.getByTestId("media-inspection-status").getByText(/These stream facts came from bounded local header reads/).waitFor({ state: "attached" });
  await page.getByTestId("format-select").selectOption(job.profileId);
  assert.equal(await page.getByTestId("format-select").inputValue(), profileId);
  await page.getByTestId("media-plan-stream-1").filter({ hasText: audioPlan }).waitFor({ timeout: 10000 });
  job.plan = await page.getByTestId("media-conversion-plan").innerText();
  assert.match(job.plan, videoPlan);
  const button = page.getByTestId("convert-button");
  assert.ok(await button.isEnabled());
  const workers = page.workers().filter(w => w.url().includes("/assets/conversion.worker-"));
  assert.equal(workers.length, 1);
  const storage = () => page.evaluate(async () => {
    const { quota, usage } = await navigator.storage.estimate();
    return { quota, usage };
  });
  job.storageBefore = await storage();
  if (profileId === "mkv-to-mkv-flac") {
    // Chromium's page estimate can be usage + 10 GiB. Independently
    // require the full 12 GiB from the read-only origin quota endpoint.
    // No protocol write, temporary grant or browser policy change.
    const session = await page.context().newCDPSession(page);
    try {
      const { quota, usage, overrideActive } = await session.send("Storage.getUsageAndQuota", { origin: new URL(page.url()).origin });
      job.originStorage = { quota, usage, overrideActive };
    } finally { await session.detach(); }
    job.storagePlan = policy.checkStorage(job.storageBefore, job.originStorage);
  } else assert.ok(job.storageBefore.quota - job.storageBefore.usage > quotaGiB * 1024 ** 3, "Insufficient test directory quota");
  job.diagnostics = [];
  job.console = [];
  page.on("console", m => {
    if (job.console.length === 16) job.console.shift();
    job.console.push({ at: Date.now(), type: m.type(), text: m.text().slice(0, 512) });
  });
  const workerHeap = () => workers[0].evaluate(() => performance.memory?.usedJSHeapSize ?? null);
  job.workerHeapBefore = await workerHeap();
  workers[0].once("close", () => { job.workerClosedAt = Date.now(); });
  await drain();
  job.start = Date.now();
  let nextProgress = hevcMov || hevcMp4 ? 3000 : 15000;
  try {
    await button.click({ timeout: 10000 });
    let state;
    do {
      await pause(750);
      state = await page.evaluate(() => ({ ...window.__WITHIN_TEST__.getState(), pageHeapBytes: performance.memory?.usedJSHeapSize ?? null }));
      job.metrics = state.metrics;
      if (job.storagePlan) assert.ok(job.metrics.outputBytes < job.storagePlan.maximumOutputBytes, "Exceeded reserved output envelope");
      job.state = state.jobState;
      job.error = state.error;
      job.warnings = state.warnings;
      if (state.pageHeapBytes) job.largestObservedPageHeapBytes = Math.max(job.largestObservedPageHeapBytes ?? 0, state.pageHeapBytes);
      if (["complete", "error", "cancelled"].includes(job.state)) job.end = Date.now();
      await drain();
      const memory = journal.active();
      assertMpeg4Memory(memory);
      if (hevcMp4 && !job.end && !job.writing && job.metrics.outputBytes) {
        job.writing = job.metrics.outputBytes;
        await slotMonitor.capture("1-writing");
      }
      assert.deepEqual(report.forbiddenRequests, []);
      const elapsed = Date.now() - job.start;
      assert.ok(elapsed < deadline, "Full video deadline");
      if (elapsed >= nextProgress) {
        const seconds = job.metrics.mediaProcessedUs / 1e6;
        if (job.diagnostics.length === 360) job.diagnostics.shift();
        job.diagnostics.push({ elapsed, mediaSeconds: seconds, outputBytes: job.metrics.outputBytes,
          pageHeapBytes: state.pageHeapBytes, workerHeapBytes: job.workerHeapBefore === null || job.end ? null : await workerHeap().catch(() => null),
          storage: await storage(), peakPrivateMiB: memory.incrementalPrivateMiB });
        console.log(JSON.stringify({ elapsed: Math.round(elapsed / 1000), seconds, bytes: job.metrics.outputBytes,
          peakMiB: memory.incrementalPrivateMiB, remainingSeconds: seconds > 0 ? Math.round(elapsed / 1000 * (Number(source.format.duration) / seconds - 1)) : null }));
        nextProgress = elapsed + (hevcMov ? 5000 : hevcMp4 ? 15000 : 60000);
      }
    } while (!job.end);
    assert.equal(job.state, "complete", state.error ?? "Incomplete full video job");
    if (hevcMp4) await slotMonitor.capture("1-terminal");
    report.conversions++;
    assert.deepEqual(state.batchOutputNames, [name]);
    assert.equal(state.opfsName, null);
    const m = job.metrics;
    assert.equal(m.activeWorkerCount, 1);
    assert.equal(m.sharedArrayBufferBytes, 4);
    assert.deepEqual([m.peakPendingOperations, m.queuedBytes, m.pendingOperations, m.peakWasmMemoryBytes], [1, 0, 0, heapMiB * MiB]);
    assert.ok(m.maxReadChunkBytes > 0 && m.maxReadChunkBytes <= 262144);
    for (const k of ["maxWriteChunkBytes", "peakQueuedBytes"])
      assert.ok(m[k] > 0 && m[k] <= (hevcMov || scale ? MiB : 262144));
    if (hevcMp4) policy.checkSlot(m);
    if (hevcMov) {
      const { strategy, pipeline, copiedBytes, borrowedBytes } = m.mkvOutputTransfer;
      assert.equal(strategy, "copy");
      assert.equal(borrowedBytes, 0);
      assert.ok(pipeline.readsDuringWrite > 0 && pipeline.submitted > 0);
      assert.equal(pipeline.submitted, pipeline.completed);
      assert.equal(pipeline.completedBytes, copiedBytes);
      assert.ok(copiedBytes >= m.outputBytes);
    }
    const life = m.mkvInputLifecycle;
    assert.ok(life.opened && life.opened === life.released && !life.releaseFailures);
    assert.equal(m.audioInputTransport.explicitBufferAllocations, 1);
    job.validationStart = Date.now();
    try {
      await withDrains(drain, async () => {
        const binding = await bind(page, profile, name, m.outputBytes);
        job.binding = binding.proof;
        try { await validate(runtime, original, source, binding.file, job); }
        finally { await assertOpfsOutputValidationBackingUnchanged(binding); }
      });
    } finally { job.validationEnd = Date.now(); }
  } catch (error) {
    job.interruption = String(error).slice(0, 1024);
    throw error;
  } finally {
    try {
      job.cleanup = await cancelBrowserConversionBeforeCleanup(page);
      job.end ??= Date.now();
      if (job.cleanup.cancellationRequested) {
        job.terminal = await page.evaluate(() => window.__WITHIN_TEST__.getState().metrics);
      }
      job.outputRemoved = await page.evaluate(async name => {
        const dir = await navigator.storage.getDirectory();
        for await (const [entry, handle] of dir.entries()) {
          if (handle.kind !== "file" || entry !== name) throw new Error("Unexpected output");
          await dir.removeEntry(name);
        }
        return (await dir.entries().next()).done;
      }, name);
      assert.ok(job.outputRemoved);
      job.storageAfter = await storage();
      job.after = await settleTree(drain, samples);
      if (hevcMp4) await slotMonitor.capture("1-cleanup");
      job.cleanupAboveIdleMiB = (job.after.privateBytes - report.loaded.privateBytes) / MiB;
      assert.ok(job.cleanupAboveIdleMiB <= 96, "Cleanup exceeded 96 MiB above loaded idle");
      assert.ok(job.workerClosedAt && job.workerClosedAt >= job.start, "Codec worker was not retired");
    } finally {
      job.memory = journal.active();
      job.loadedSiteMiB = (report.loaded.privateBytes - report.blank.privateBytes) / MiB;
      job.conversionOnlyMiB = job.memory.peak ? (job.memory.peak.privateBytes - report.loaded.privateBytes) / MiB : null;
    }
  }
  assertMpeg4Memory(job.memory, true);
}
