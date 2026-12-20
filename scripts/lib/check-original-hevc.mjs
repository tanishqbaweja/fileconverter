// Public MKV -> raw Annex B. Independent validators read the actual closed
// browser output in place. No second video file, and no native conversion.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { setTimeout as pause } from "node:timers/promises";
import { promisify } from "node:util";
import { selectExactLocalOriginal } from "./mpeg2-original-gate.mjs";
import { settleTree } from "./protected-mkv-mov.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./cancel-browser-conversion-before-cleanup.mjs";
import { bindProtectedHevcOutputValidationBacking, assertOpfsOutputValidationBackingUnchanged } from "./opfs-output-validation-backing.mjs";
import { mkvProtectedCopy, assertMkvProtectedSource } from "./mkv-protected-copy-contract.mjs";

const MiB = 1048576, name = "test.hevc";
const command = async (runtime, app, args) => (await promisify(execFile)("C:/ffmpeg/bin/" + app + ".exe",
  ["-v", "error", ...args], { windowsHide: true, cwd: runtime.directory, env: runtime.env,
    maxBuffer: MiB, timeout: 300000 })).stdout;

export function checkHevcOutput(probe, bytes, sha256, annexBHash) {
  assert.deepEqual([probe.format.format_name, Number(probe.format.size), probe.streams.length], ["hevc", bytes, 1]);
  const [v] = probe.streams;
  assert.deepEqual([v.codec_type, v.codec_name, v.profile, v.width, v.height, v.pix_fmt, Number(v.nb_read_packets)],
    ["video", "hevc", "Main", 1920, 804, "yuv420p", mkvProtectedCopy.videoPackets]);
  assert.ok(bytes > 2.6e9 && bytes < mkvProtectedCopy.bytes);
  assert.match(sha256, /^[a-f0-9]{64}$/);
  assert.equal(sha256, annexBHash, "Browser file differs from the original video normalized to Annex B");
}

async function validate(runtime, original, file, job, reference) {
  const proof = job.validation = {};
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(file, { highWaterMark: 262144 })) digest.update(chunk);
  proof.sha256 = digest.digest("hex");
  if (reference) {
    assert.equal(proof.sha256, reference.sha256);
    assert.equal(job.metrics.outputBytes, Number(reference.probe.format.size));
    proof.identicalToFirst = true;
  } else {
    // Hash the input's NAL units with their standard Annex B start codes.
    // Only the ASCII digest leaves the validator; never a raw output stream.
    const hash = await command(runtime, "ffmpeg", ["-nostdin", "-xerror", "-i", original,
      "-map", "0:v:0", "-c:v", "copy", "-bsf:v", "hevc_mp4toannexb", "-f", "hash", "-hash", "sha256", "-"]);
    assert.match(hash.trim(), /^SHA256=[a-f0-9]{64}$/);
    proof.annexBHash = hash.trim().slice(7);
    proof.probe = JSON.parse(await command(runtime, "ffprobe", ["-count_packets", "-show_entries",
      "format=format_name,size:stream=codec_type,codec_name,profile,width,height,pix_fmt,nb_read_packets,r_frame_rate,avg_frame_rate,color_range,color_space,color_transfer,color_primaries", "-of", "json", file]));
    checkHevcOutput(proof.probe, job.metrics.outputBytes, proof.sha256, proof.annexBHash);
    await command(runtime, "ffmpeg", ["-nostdin", "-xerror", "-threads", "2", "-i", file,
      "-map", "0:v:0", "-frames:v", "96", "-f", "null", "-"]);
    proof.decodedPrefixFramesRequested = 96;
  }
  proof.passed = true;
}

export function hevcWindow(samples, job, blank) {
  const rows = samples.filter(s => Date.parse(s.timestamp) >= job.start && Date.parse(s.timestamp) <= job.end);
  const valid = rows.filter(s => s.processes && Number.isFinite(s.privateBytes));
  const peak = valid.reduce((a, s) => !a || s.privateBytes > a.privateBytes ? s : a, null);
  return { validSamples: valid.length, unavailableSamples: rows.length - valid.length, peak,
    peakRssBytes: peak ? Math.max(...valid.map(s => s.rssBytes)) : null,
    incrementalPrivateMiB: peak ? (peak.privateBytes - blank.privateBytes) / MiB : null };
}

export async function checkOriginalHevc({ runtime, page, profile, report, samples, drain, original, mode, baseURL }) {
  const source = JSON.parse(await command(runtime, "ffprobe", ["-show_format", "-show_streams", "-show_chapters", "-of", "json", original]));
  assertMkvProtectedSource(source);
  const recovery = mode === "recovery", baseline = mode === "baseline";
  const jobs = report.jobs = [];
  report.loaded = await settleTree(drain, samples);
  report.storage = await page.evaluate(async () => {
    const { quota, usage } = await navigator.storage.estimate();
    return { quota, usage };
  });
  assert.ok(report.storage.quota - report.storage.usage > 4 * 1024 ** 3);
  let reference;
  for (let i = 0; i < (recovery ? 4 : mode === "repeat" ? 3 : 1); i++) {
    const cancel = recovery && i === 0, reject = recovery && i === 2;
    if (recovery && i >= 2) await page.goto(baseURL + "/?test=1&directory=1" + (reject ? "&fault=write" : ""));
    await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready");
    const job = { selection: await selectExactLocalOriginal(page, original) };
    jobs.push(job);
    await page.getByTestId("media-inspection-status").getByText(/These stream facts came from bounded local header reads/).waitFor({ state: "attached" });
    await page.getByTestId("format-select").selectOption("mkv-to-hevc");
    await page.getByTestId("media-plan-stream-0").filter({ hasText: /copied losslessly as HEVC/ }).waitFor({ timeout: 10000 });
    job.plan = await page.getByTestId("media-conversion-plan").innerText();
    assert.match(job.plan, /exclude.*AAC/is);
    const button = page.getByTestId("convert-button");
    assert.ok(await button.isEnabled());
    await drain();
    job.start = Date.now();
    try {
      await button.click();
      let state;
      do {
        await pause(350);
        state = await page.evaluate(() => ({ ...window.__WITHIN_TEST__.getState(), heap: performance.memory?.usedJSHeapSize ?? null }));
        job.state = state.jobState;
        job.metrics = state.metrics;
        job.error = state.error;
        if (state.heap) job.observedPageHeapPeakBytes = Math.max(job.observedPageHeapPeakBytes ?? 0, state.heap);
        if (["complete", "cancelled", "error"].includes(job.state)) job.end = Date.now();
        const before = samples.length;
        await drain();
        for (const row of samples.slice(before)) {
          if (Date.parse(row.timestamp) >= job.start && Date.parse(row.timestamp) <= (job.end ?? Infinity))
            assert.ok(row.processes && row.privateBytes - report.blank.privateBytes <= 250 * MiB, "Missing sample or full Chrome tree exceeded 250 MiB");
        }
        if (cancel && !job.acknowledged && job.state === "running" && job.metrics.outputBytes - job.metrics.queuedBytes >= MiB) {
          job.acknowledged = job.metrics.outputBytes - job.metrics.queuedBytes;
          await page.getByRole("button", { name: "Cancel safely", exact: true }).click();
        }
        assert.deepEqual(report.forbiddenRequests, []);
        assert.ok(Date.now() - job.start < 600000);
      } while (!job.end);
      const m = job.metrics;
      if (!baseline) {
        assert.equal(m.activeWorkerCount, 1);
        const life = m.mkvInputLifecycle;
        assert.ok(life.opened > 0 && life.opened === life.released && !life.releaseFailures);
        const reader = m.hevcExtraction.input;
        assert.equal(reader.strategy, "persistent-byob");
        assert.deepEqual([reader.inFlight, reader.peakInFlight, reader.explicitBufferAllocations], [0, 1, 1]);
      }
      assert.deepEqual([m.queuedBytes, m.pendingOperations], [0, 0]);
      if (cancel || reject) {
        assert.equal(job.state, cancel ? "cancelled" : "error");
        if (reject) assert.match(state.error, /destination rejected a bounded write/i);
        else assert.ok(job.acknowledged >= MiB);
        job.emptyOrAbsent = await page.evaluate(async name => {
          for await (const [entry, handle] of (await navigator.storage.getDirectory()).entries())
            if (entry !== name || handle.kind !== "file" || (await handle.getFile()).size) return false;
          return true;
        }, name);
        assert.ok(job.emptyOrAbsent);
        continue;
      }
      assert.equal(job.state, "complete", state.error ?? "Incomplete HEVC extraction");
      report.conversions++;
      assert.deepEqual(state.batchOutputNames, [name]);
      assert.equal(state.opfsName, null);
      job.warnings = state.warnings;
      assert.equal(m.peakPendingOperations, 1);
      if (!baseline) {
        const h = m.hevcExtraction;
        assert.equal(h.coalescingBytes, 262144);
        assert.equal(h.acknowledgedBytes, m.outputBytes);
        assert.ok(h.nativeWrites >= h.destinationWrites && h.destinationWrites > 0);
      }
      for (const k of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"]) assert.ok(m[k] > 0 && m[k] <= 262144);
      const binding = await bindProtectedHevcOutputValidationBacking(page, profile, name, m.outputBytes);
      job.binding = binding.proof;
      console.log(JSON.stringify({ job: i + 1, elapsedMs: m.elapsedMs, outputBytes: m.outputBytes, validating: true }));
      let error, flight;
      const timer = setInterval(() => {
        if (!flight && !error) flight = drain().catch(e => { error = e; }).finally(() => { flight = null; });
      }, 1500);
      try {
        await validate(runtime, original, binding.file, job, reference);
        reference ??= job.validation;
      } finally {
        clearInterval(timer);
        await flight;
        await assertOpfsOutputValidationBackingUnchanged(binding);
      }
      if (error) throw error;
    } finally {
      job.cleanup = await cancelBrowserConversionBeforeCleanup(page);
      job.end ??= Date.now();
      job.outputRemoved = await page.evaluate(async name => {
        const dir = await navigator.storage.getDirectory();
        for await (const [entry, handle] of dir.entries()) {
          if (handle.kind !== "file" || entry !== name) throw new Error("Unexpected HEVC entry");
          await dir.removeEntry(name);
        }
        return (await dir.entries().next()).done;
      }, name);
      assert.ok(job.outputRemoved);
      try {
        job.after = await settleTree(drain, samples);
        job.cleanupAboveIdleMiB = (job.after.privateBytes - report.loaded.privateBytes) / MiB;
      } finally {
        job.memory = hevcWindow(samples, job, report.blank);
      }
      assert.ok(job.cleanupAboveIdleMiB <= 96, "Cleanup exceeded 96 MiB above loaded idle");
      assert.ok(job.memory.validSamples && !job.memory.unavailableSamples && job.memory.incrementalPrivateMiB <= 250, "Incomplete or over-limit full Chrome tree");
    }
  }
}
