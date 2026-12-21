// Same production worker and AVIO writer as the independent full decode.
// Full-output identity is mandatory for reusing the decode, not just playback.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { hevcMovQuery } from "./stage-mkv-iso-clock.mjs";
import { verifyOriginalMov } from "./hevc-mov-original-evidence.mjs";
import { selectExactLocalOriginal } from "./mpeg2-original-gate.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./cancel-browser-conversion-before-cleanup.mjs";
import { assertOpfsOutputValidationBackingUnchanged, bindProtectedMovOutputValidationBacking } from "./opfs-output-validation-backing.mjs";
import { readMkvMp4TimelineBoxes } from "./mkv-mp4-timeline-boxes.mjs";
import { settleTree } from "./protected-mkv-mov.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";

const MiB = 1048576;

export function matchMovControl(control, report) {
  assert.deepEqual(control.browser, report.browser);
  assert.notEqual(control.browserBirth.createdAt, report.browserBirth.createdAt);
  assert.deepEqual(control.staged.build, report.staged.build);
  assert.deepEqual(control.originalBefore, report.originalBefore);
  for (const [name, pin] of Object.entries(control.sourcePins)) {
    if (name === "scripts/check-mkv-publication-hold.mjs") continue;
    assert.equal(report.sourcePins[name], pin, name);
  }
  return control.fullJob;
}

export async function checkHevcMovRepeats(context, recovery) {
  const file = "evidence/2026-12-20T19-48-53-248Z-mkv-hevc-mov.json", pin = "83160b21e6567ae1f2a810d63545347dca94b6d860a4c300996a2eabc2800bd5";
  const { report: control } = await verifyOriginalMov(file, pin);
  const prior = matchMovControl(control, context.report);
  return checkHevcIsoSeries(context, recovery, { file, pin, prior, query: hevcMovQuery,
    name: "test.mov", profileId: "mkv-to-mov", bind: bindProtectedMovOutputValidationBacking });
}

export async function checkHevcIsoSeries({ page, profile, report, samples, drain, original, baseURL }, recovery,
  { file, pin, prior, query, name, profileId, bind, checkSlot, scale, writerPair }) {
  if (scale) {
    assert.ok(!recovery && report.packedHevc === "5gb-series" && profileId === "mkv-to-mp4-hevc");
    assert.equal(name, "within-test-scaled-hevc.mp4");
  }
  const mp4 = profileId === "mkv-to-mp4-hevc" && (scale || name === "test.mp4");
  assert.ok(mp4 || (profileId === "mkv-to-mov" && name === "test.mov"));
  assert.equal(prior.profileId, profileId);
  report.decodeReference = { file, pin, bytes: prior.metrics.outputBytes, sha256: prior.validation.sha256 };
  report.loaded = await settleTree(drain, samples);
  report.jobs = [];
  if (writerPair) assert.ok(!recovery && !scale && mp4 && writerPair.length === 4);
  const plan = writerPair ? writerPair.map(()=>"save") : scale ? ["save", "cancel", "save", "reject", "save"] :
    recovery ? ["cancel", "save", "reject", "save"] : ["save", "save", "save"];
  const stopAfter = scale ? 2**32 : 16 * MiB;
  for (const [index, action] of plan.entries()) {
    if (writerPair && index) await page.goto(baseURL + writerPair[index].query);
    if (recovery && index >= 2)
      await page.goto(baseURL + query + (action === "reject" ? "&fault=write" : ""));
    await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready");
    const job = { action, selection: scale ? await scale.select(page) : await selectExactLocalOriginal(page, original) };
    if (writerPair) {
      assert.equal(page.url(),baseURL+writerPair[index].query);
      job.writer = writerPair[index].writer;
    }
    report.jobs.push(job);
    await page.getByTestId("media-inspection-status").getByText(/These stream facts came from bounded local header reads/).waitFor({ state: "attached" });
    await page.getByTestId("format-select").selectOption(profileId);
    await page.getByTestId("media-plan-stream-1").filter({ hasText: scale ? /21\.333 ms/ : /105\.375 ms/ }).waitFor();
    const button = page.getByTestId("convert-button");
    assert.ok(await button.isEnabled());
    const workers = page.workers().filter(w => w.url().includes("/assets/conversion.worker-"));
    assert.equal(workers.length, 1);
    if (scale && action === "reject") job.rejectAt = await scale.arm(page,workers[0]);
    workers[0].once("close", () => { job.workerClosedAt = Date.now(); });
    const storage = () => page.evaluate(async () => {
      const { usage, quota } = await navigator.storage.estimate();
      return { usage, quota };
    });
    job.storageBefore = await storage();
    assert.ok(job.storageBefore.quota - job.storageBefore.usage > (scale ? 6 : 4) * 1024 ** 3);
    const firstAsset = report.engineRequests.length;
    await drain();
    job.start = Date.now();
    try {
      await button.click({ timeout: 10000 });
      let state;
      do {
        await delay(400);
        state = await page.evaluate(() => window.__WITHIN_TEST__.getState());
        job.metrics = state.metrics;
        job.state = state.jobState;
        job.error = state.error;
        if (["complete", "cancelled", "error"].includes(job.state)) job.end = Date.now();
        const first = samples.length;
        await drain();
        for (const s of samples.slice(first)) {
          const t = Date.parse(s.timestamp);
          if (t < job.start || t > (job.end ?? Infinity)) continue;
          assert.notEqual(s.privateBytes, null, "Missing active whole-tree measurement");
          const incremental = (s.privateBytes - report.blank.privateBytes) / MiB;
          if (incremental > 250) {
            job.firstOverLimit = { sequence: s.sequence, timestamp: s.timestamp, incrementalMiB: incremental };
            throw new Error("Full Chrome tree exceeded 250 MiB: " + incremental);
          }
        }
        assert.deepEqual(report.forbiddenRequests, []);
        assert.ok(Date.now() - job.start < 600000);
        // Only settled writes advance this pipeline's output counter.
        if (action === "cancel" && !job.acknowledged && job.state === "running" && job.metrics.outputBytes >= stopAfter) {
          job.acknowledged = job.metrics.outputBytes;
          await page.getByRole("button", { name: "Cancel safely", exact: true }).click({ timeout: 5000 });
        }
      } while (!job.end);
      const m = job.metrics, reader = m.mkvInputLifecycle;
      assert.deepEqual([m.queuedBytes, m.pendingOperations], [0, 0]);
      assert.ok(reader.opened && reader.opened === reader.released && !reader.releaseFailures);
      if (action !== "save") {
        if (action === "cancel") {
          assert.equal(job.state, "cancelled");
          assert.ok(job.acknowledged >= stopAfter);
        } else {
          assert.equal(job.state, "error");
          assert.match(job.error, /destination rejected a bounded write/i);
        }
        job.emptyOrAbsent = await page.evaluate(async expected => {
          for await (const [name, handle] of (await navigator.storage.getDirectory()).entries())
            if (name !== expected || handle.kind !== "file" || (await handle.getFile()).size !== 0) return false;
          return true;
        }, name);
        assert.ok(job.emptyOrAbsent);
        if (scale) scale.checkStop(job,report.decodeReference.bytes);
        continue;
      }
      assert.equal(job.state, "complete", job.error ?? "Incomplete HEVC stream copy");
      assert.deepEqual(state.batchOutputNames, [name]);
      if (writerPair) {
        const base="/engines/remux-qualification/within-mkv-hevc-mp4";
        job.engines=report.engineRequests.slice(firstAsset);
        assert.deepEqual(job.engines,[base+".mjs",base+(job.writer==="1m"?"-native":"")+".wasm"]);
      }
      if (mp4) checkSlot(m,job.writer);
      assert.equal(state.opfsName, null);
      report.conversions++;
      assert.deepEqual([m.activeWorkerCount, m.sharedArrayBufferBytes, m.peakWasmMemoryBytes], [1, 4, 24 * MiB]);
      assert.deepEqual([m.peakPendingOperations, m.audioInputTransport.peakInFlight, m.audioInputTransport.inFlight], [1, 1, 0]);
      assert.ok(m.maxReadChunkBytes > 0 && m.maxReadChunkBytes <= 262144);
      assert.ok(m.maxWriteChunkBytes > 0 && m.maxWriteChunkBytes <= MiB && m.peakQueuedBytes <= MiB);
      const p = m.mkvOutputTransfer.pipeline;
      assert.ok(p.readsDuringWrite > 0 && p.completed === p.submitted && p.completedBytes >= m.outputBytes);
      assert.equal(m.outputBytes, report.decodeReference.bytes);
      assert.deepEqual(state.warnings, prior.warnings);
      const binding = await bind(page, profile, name, m.outputBytes);
      job.binding = binding.proof;
      try {
        const hash = createHash("sha256");
        let nextDrain = Date.now() + 2000;
        for await (const chunk of createReadStream(binding.file, { highWaterMark: 262144 })) {
          hash.update(chunk);
          if (Date.now() >= nextDrain) { await drain(); nextDrain = Date.now() + 2000; }
        }
        job.sha256 = hash.digest("hex");
        assert.equal(job.sha256, report.decodeReference.sha256);
        job.timeline = await readMkvMp4TimelineBoxes(binding.file, scale ? { scalingPrefix: true } : { protectedPrefix: true });
        assert.deepEqual(job.timeline, prior.validation.timeline);
      } finally { await assertOpfsOutputValidationBackingUnchanged(binding); }
    } catch (error) {
      // Keep the original stop reason even if a second cleanup gate fails.
      job.interruption = String(error).slice(0, 512);
      throw error;
    } finally {
      job.cleanup = await cancelBrowserConversionBeforeCleanup(page);
      job.end ??= Date.now();
      job.outputRemoved = await page.evaluate(async expected => {
        const dir = await navigator.storage.getDirectory();
        for await (const [name, handle] of dir.entries()) {
          if (name !== expected || handle.kind !== "file") throw new Error("Unexpected output");
          await dir.removeEntry(name);
        }
        return (await dir.entries().next()).done;
      }, name);
      assert.ok(job.outputRemoved);
      job.storageAfter = await storage();
      job.after = await settleTree(drain, samples);
      job.cleanupAboveIdleMiB = (job.after.privateBytes - report.loaded.privateBytes) / MiB;
      assert.ok(job.cleanupAboveIdleMiB <= 96, "Cleanup above idle exceeded 96 MiB: " + job.cleanupAboveIdleMiB);
      assert.ok(job.workerClosedAt >= job.start);
      job.memory = summarizeProtectedWindow(samples, { start: job.start, end: job.end }, report.blank.privateBytes);
      assert.equal(job.memory.unavailableSamples, 0);
      console.log(JSON.stringify({ index, action, state: job.state, outputBytes: job.metrics?.outputBytes,
        peakMiB: job.memory.incrementalPrivateMiB, workerMs: job.metrics?.elapsedMs }));
    }
  }
  assert.equal(report.conversions, writerPair ? 4 : recovery ? 2 : 3);
}
