// One full-source diagnostic, not a substitute for the withheld MP4 profile.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, realpath } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { stableWindow } from "./chromium-private-memory.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./cancel-browser-conversion-before-cleanup.mjs";
import { selectExactLocalOriginal } from "./mpeg2-original-gate.mjs";
import { assertMkvProtectedOutput, assertMkvProtectedSource, mkvProtectedCopy } from "./mkv-protected-copy-contract.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";
import { compareMkvVideoPackets, probeMkvVideoPackets } from "./mkv-streaming-video-fidelity.mjs";
import { compareMkvSustainedAac, probeMkvSustainedAac } from "./mkv-sustained-aac-fidelity.mjs";
import { assertOpfsOutputValidationBackingUnchanged, bindProtectedMovOutputValidationBacking } from "./opfs-output-validation-backing.mjs";

const MiB = 1048576;
export async function checkedOriginal(file) {
  const info = await lstat(file);
  assert.ok(info.isFile() && !info.isSymbolicLink() && await realpath(file) === file);
  assert.equal(info.size, mkvProtectedCopy.bytes);
  const hash = createHash("sha256");
  for await (const bytes of createReadStream(file, { highWaterMark: 262144 })) hash.update(bytes);
  const sha256 = hash.digest("hex");
  assert.equal(sha256, mkvProtectedCopy.sha256);
  return { bytes: info.size, sha256 };
}

export async function settleTree(drain, samples, timeoutMs = 30000) {
  const observations = [], deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await drain();
    const sample = samples.at(-1);
    if (sample && sample.sequence !== observations.at(-1)?.sequence)
      observations.push({ ...sample, elapsedMs: Date.parse(sample.timestamp) });
    const stable = stableWindow(observations);
    if (stable) return stable;
    await delay(750);
  }
  throw new Error("No stable full-tree baseline");
}

const probe = async (file, options) => JSON.parse((await promisify(execFile)("C:/ffmpeg/bin/ffprobe.exe",
  ["-v", "error", "-show_streams", "-show_format", "-show_chapters", "-of", "json", file],
  { ...options, windowsHide: true, timeout: 90000, maxBuffer: MiB })).stdout);

async function validateMov(original, output, state, options, proof) {
  const source = await probe(original, options);
  assertMkvProtectedSource(source);
  const mov = await probe(output, options);
  proof.container = { majorBrand: mov.format.tags?.major_brand, duration: mov.format.duration,
    streams: mov.streams.map(({ codec_name, start_time, duration, time_base, channels }) =>
      ({ codec_name, start_time, duration, time_base, channels })) };
  assert.equal(proof.container.majorBrand?.trim(), "qt");
  const checks = {
    structure: async () => {
      const result = assertMkvProtectedOutput(source, mov, state.warnings, state.metrics.outputBytes);
      assert.ok(result.durationDeltaSeconds < 0.05, "MOV duration differs by at least 50 ms");
      return result;
    },
    video: async () => {
      const result = await compareMkvVideoPackets(probeMkvVideoPackets(original, 0, options),
        probeMkvVideoPackets(output, 0, options), { sourceIndex: 0, outputIndex: 0 });
      assert.equal(result.packets, mkvProtectedCopy.videoPackets);
      return result;
    },
    audio: async () => {
      const result = await compareMkvSustainedAac(probeMkvSustainedAac(original, options), probeMkvSustainedAac(output, options));
      assert.equal(result.initialSkipSamples, mkvProtectedCopy.primingSamples);
      return result;
    },
  };
  const failures = [];
  for (const [track, check] of Object.entries(checks)) {
    try { proof[track] = await check(); }
    catch (error) { failures.push(track + ": " + error.message); }
  }
  proof.failures = failures;
  assert.deepEqual(failures, [], "Full MKV-to-MOV fidelity checks failed: " + failures.join("; "));
}

export async function checkProtectedMov({ page, profile, original, report, samples, drain, options }) {
  const job = report.mov = { profileId: "mkv-to-mov", blank: report.blank, peak: null, validSamples: 0,
    unavailableSamples: 0, incrementalPrivateMiB: null, validation: {}, publicAcceptance: false };
  const sampleActive = async () => {
    const n = samples.length;
    await drain();
    for (const s of samples.slice(n)) {
      const at = Date.parse(s.timestamp);
      if (at < job.start || at > (job.end ?? Infinity)) continue;
      if (s.privateBytes === null || !Array.isArray(s.processes)) { job.unavailableSamples++; continue; }
      assert.equal(s.processes.reduce((sum, p) => sum + p.privateBytes, 0), s.privateBytes);
      job.validSamples++;
      if (!job.peak || job.peak.privateBytes < s.privateBytes) job.peak = s;
      job.incrementalPrivateMiB = (job.peak.privateBytes - job.blank.privateBytes) / MiB;
    }
    assert.ok(job.incrementalPrivateMiB === null || job.incrementalPrivateMiB <= 250, "Full browser tree exceeded 250 MiB");
    assert.deepEqual(report.forbiddenRequests, []);
  };
  job.loaded = await settleTree(drain, samples);
  job.selection = await selectExactLocalOriginal(page, original);
  await page.getByTestId("media-inspection-status").getByText(/These stream facts came from bounded local header reads/).waitFor({ state: "attached" });
  await page.getByTestId("format-select").selectOption(job.profileId);
  const getState = () => page.evaluate(() => window.__WITHIN_TEST__.getState());
  assert.equal((await getState()).selectedProfileId, job.profileId);
  assert.ok(await page.getByTestId("convert-button").isEnabled(), "MOV is withheld for this input. Do not bypass the production preflight.");
  await drain();
  job.start = Date.now();
  report.conversions++;
  try {
    await page.getByTestId("convert-button").click({ timeout: 10000 });
    let state;
    do {
      await delay(500);
      state = await getState();
      job.state = state.jobState;
      job.metrics = state.metrics;
      job.warnings = state.warnings;
      job.error = state.error;
      if (["complete", "error", "cancelled"].includes(job.state)) job.end = Date.now();
      await sampleActive();
      assert.ok(Date.now() - job.start < 600000, "Full MOV deadline");
    } while (!job.end);
    await sampleActive();
    assert.equal(job.state, "complete", job.error ?? "MOV job did not finish");
    assert.ok(job.validSamples > 0);
    assert.deepEqual(state.batchOutputNames, ["test.mov"]);
    assert.equal(state.opfsName, null);
    const m = job.metrics;
    assert.ok(m.outputBytes >= mkvProtectedCopy.minOutputBytes && m.outputBytes <= mkvProtectedCopy.maxOutputBytes);
    console.log(JSON.stringify({ outputBytes: m.outputBytes, elapsedMs: job.end - job.start, peakMiB: job.incrementalPrivateMiB }));
    const binding = await bindProtectedMovOutputValidationBacking(page, profile, state.batchOutputNames[0], m.outputBytes);
    job.binding = binding.proof;
    try {
      await validateMov(original, binding.file, state, options, job.validation);
      for (const field of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"])
        assert.ok(m[field] > 0 && m[field] <= MiB, field);
      assert.deepEqual([m.peakPendingOperations, m.pendingOperations, m.queuedBytes], [1, 0, 0]);
    } finally { await assertOpfsOutputValidationBackingUnchanged(binding); }
  } finally {
    job.cleanup = await cancelBrowserConversionBeforeCleanup(page);
    job.outputRemoved = await page.evaluate(async () => {
      const dir = await navigator.storage.getDirectory();
      for await (const [name, handle] of dir.entries()) {
        if (name !== "test.mov" || handle.kind !== "file") throw new Error("Unexpected storage entry");
        await dir.removeEntry(name);
      }
      return (await dir.entries().next()).done;
    });
    assert.ok(job.outputRemoved);
    job.after = await settleTree(drain, samples);
    // A row with a pre-terminal timestamp can arrive in the next native
    // batch. The live guard must not be the final count or peak.
    if (job.end) Object.assign(job, summarizeProtectedWindow(samples, { start: job.start, end: job.end }, job.blank.privateBytes));
    job.cleanupAboveIdleMiB = (job.after.privateBytes - job.loaded.privateBytes) / MiB;
    assert.ok(job.cleanupAboveIdleMiB <= 96, "MOV cleanup exceeded 96 MiB above loaded idle");
  }
}
