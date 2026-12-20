import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { boundedNativeLines } from "./bounded-native-lines.mjs";
import { bindProtectedSubripBacking, assertOpfsOutputValidationBackingUnchanged } from "./opfs-output-validation-backing.mjs";
import { selectExactLocalOriginal } from "./mpeg2-original-gate.mjs";
import { settleTree } from "./protected-mkv-mov.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./cancel-browser-conversion-before-cleanup.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";

const name = "test.srt";
const packets = (file, runtime, raw) => boundedNativeLines("ffprobe",
  ["-v", "error", ...(raw ? ["-f", "srt"] : []), "-select_streams", "s:0", "-show_packets", "-show_entries",
    "packet=pts_time,duration_time,size,data_hash", "-show_data_hash", "sha256", "-of", "compact", file],
  { env: runtime.env, cwd: runtime.directory, timeoutMs: 120000 });

export async function compareSubtitlePackets(source, result) {
  const digest = createHash("sha256");
  let count = 0, payloadBytes = 0;
  const a = source[Symbol.asyncIterator](), b = result[Symbol.asyncIterator]();
  try {
    for (;;) {
      const [left, right] = await Promise.all([a.next(), b.next()]);
      assert.equal(left.done, right.done, "Subtitle cue count changed");
      if (left.done) break;
      assert.ok(++count <= 1000000);
      const match = /^packet\|pts_time=(\d+\.\d{6})\|duration_time=(\d+\.\d{6})\|size=(\d+)\|data_hash=SHA256:([a-f0-9]{64})$/.exec(left.value);
      assert.ok(match && Number(match[2]) > 0 && Number(match[3]) > 0, "Invalid cue packet at " + count);
      assert.equal(right.value, left.value, "Start time, duration or text changed at subtitle " + count);
      digest.update(left.value + "\n");
      payloadBytes += Number(match[3]);
    }
  } finally { await Promise.allSettled([a.return?.(), b.return?.()]); }
  assert.ok(count > 0);
  return { count, payloadBytes, exactTextAndTiming: true, packetManifestSha256: digest.digest("hex") };
}

// Raw on-disk cue bodies must match even CRLF in the Matroska packet.
// Additionally check FFprobe's parsed SRT view, which decodes CRLF to LF.
// No output content is recorded, including in assertion failure messages.
function seconds(value) {
  const m = /^(\d{2}):([0-5]\d):([0-5]\d),(\d{3})$/.exec(value);
  assert.ok(m, "Invalid SubRip timestamp");
  return ((+m[1] * 60 + +m[2]) * 60 + +m[3]) * 1000 + +m[4];
}
export async function* savedCues(chunks, readerView = false) {
  let rest = Buffer.alloc(0), index = 0;
  for await (const chunk of chunks) {
    assert.ok(chunk.length <= 16384);
    rest = Buffer.concat([rest, chunk]);
    let end;
    while ((end = rest.indexOf("\n\n")) !== -1) {
      const cue = rest.subarray(0, end);
      rest = rest.subarray(end + 2);
      const line = cue.indexOf(10), bodyAt = cue.indexOf(10, line + 1);
      assert.ok(line > 0 && bodyAt > line && cue.subarray(0, line).toString() === String(++index), "Invalid cue numbering");
      const parts = cue.subarray(line + 1, bodyAt).toString().split(" --> ");
      assert.equal(parts.length, 2);
      const start = seconds(parts[0]), duration = seconds(parts[1]) - start;
      const raw = cue.subarray(bodyAt + 1);
      const data = readerView ? Buffer.from(raw.toString("utf8").replaceAll("\r\n", "\n")) : raw;
      assert.ok(data.length && data.length <= 16384 && duration > 0);
      yield "packet|pts_time=" + (start / 1000).toFixed(6) + "|duration_time=" + (duration / 1000).toFixed(6) +
        "|size=" + data.length + "|data_hash=SHA256:" + createHash("sha256").update(data).digest("hex");
    }
    assert.ok(rest.length < 32768);
  }
  assert.equal(rest.length, 0, "Unterminated SRT cue");
}

async function validate({ runtime, original, file, job, reference }) {
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const data of createReadStream(file, { highWaterMark: 16384 })) {
    hash.update(data);
    bytes += data.length;
  }
  const proof = job.validation = { sha256: hash.digest("hex"), bytes };
  assert.equal(bytes, job.metrics.outputBytes);
  if (!reference) {
    const cues = view => savedCues(createReadStream(file, { highWaterMark: 16384 }), view);
    proof.packets = await compareSubtitlePackets(packets(original, runtime, false), cues(false));
    assert.equal(proof.packets.count, 2590);
    proof.reader = await compareSubtitlePackets(cues(true), packets(file, runtime, true));
    assert.equal(proof.reader.count, proof.packets.count);
  } else {
    assert.equal(proof.sha256, reference.sha256);
    proof.sameAsVerifiedOutput = true;
  }
  proof.passed = true;
}

export async function checkOriginalSubrip({ runtime, original, baseURL, page, profile, drain, samples, mode, report }) {
  const recovery = mode === "recovery";
  const jobs = report.jobs = [];
  report.loaded = await settleTree(drain, samples);
  let reference;
  for (let i = 0; i < (recovery ? 4 : mode === "original" ? 3 : 1); i++) {
    const cancel = recovery && i === 0, reject = recovery && i === 2;
    if (recovery && i >= 2) await page.goto(baseURL + "/?test=1&directory=1" + (reject ? "&fault=write" : ""));
    await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready");
    const job = { selection: await selectExactLocalOriginal(page, original) };
    jobs.push(job);
    await page.getByTestId("media-inspection-status").getByText(/These stream facts came from bounded local header reads/).waitFor({ state: "attached" });
    await page.getByTestId("format-select").selectOption("mkv-to-srt");
    const button = page.getByTestId("convert-button"), choice = page.getByTestId("timed-text-track-select");
    await choice.waitFor({ timeout: 10000 });
    job.choices = await choice.locator("option").allTextContents();
    assert.deepEqual(job.choices, ["Choose a track", "Stream 3 · track 3 · en"]);
    assert.equal(await choice.inputValue(), "");
    assert.ok(await button.isDisabled());
    await choice.selectOption("3");
    assert.ok(await button.isEnabled());
    await drain();
    job.start = Date.now();
    try {
      await button.click({ timeout: 10000 });
      let state;
      do {
        await pause(120);
        state = await page.evaluate(() => ({ ...window.__WITHIN_TEST__.getState(), heap: performance.memory?.usedJSHeapSize ?? null }));
        job.state = state.jobState;
        job.error = state.error;
        job.metrics = state.metrics;
        if (state.heap) job.peakPageHeapObserved = Math.max(state.heap, job.peakPageHeapObserved ?? 0);
        if (["complete", "cancelled", "error"].includes(job.state)) job.end = Date.now();
        const prev = samples.length;
        await drain();
        for (const row of samples.slice(prev)) {
          if (Date.parse(row.timestamp) >= job.start && Date.parse(row.timestamp) <= (job.end ?? Infinity))
            assert.ok(row.processes && row.privateBytes - report.blank.privateBytes <= 250 * 1048576, "Missing or over-limit whole tree");
        }
        if (cancel && !job.acknowledged && job.state === "running" && job.metrics.outputBytes > 0) {
          job.acknowledged = job.metrics.outputBytes;
          await page.getByRole("button", { name: "Cancel safely", exact: true }).click();
        }
        assert.ok(Date.now() - job.start < 180000);
        assert.deepEqual(report.forbiddenRequests, []);
      } while (!job.end);
      const m = job.metrics;
      assert.deepEqual([m.pendingOperations, m.queuedBytes], [0, 0]);
      if (cancel || reject) {
        assert.equal(job.state, cancel ? "cancelled" : "error");
        if (cancel) assert.ok(job.acknowledged > 0);
        else assert.match(job.error, /destination rejected a bounded write/i);
        job.emptyOrAbsent = await page.evaluate(async n => {
          for await (const [entry, h] of (await navigator.storage.getDirectory()).entries())
            if (entry !== n || h.kind !== "file" || (await h.getFile()).size) return false;
          return true;
        }, name);
        assert.ok(job.emptyOrAbsent);
        continue;
      }
      assert.equal(job.state, "complete", job.error ?? "Incomplete SRT extraction");
      report.conversions++;
      assert.deepEqual(state.batchOutputNames, [name]);
      assert.equal(state.opfsName, null);
      job.warnings = state.warnings;
      assert.ok(state.warnings.some(w => /Video, audio.*excluded/.test(w)));
      assert.equal(m.inputBytes, report.originalBefore.bytes);
      assert.equal(m.activeWorkerCount, 1);
      assert.equal(m.peakPendingOperations, 1);
      assert.ok(m.maxReadChunkBytes > 0 && m.maxReadChunkBytes <= 262144);
      assert.ok(m.maxWriteChunkBytes > 0 && m.maxWriteChunkBytes <= 32768 && m.peakQueuedBytes <= 32768);
      const binding = await bindProtectedSubripBacking(page, profile, name, m.outputBytes);
      job.binding = binding.proof;
      let failure, pending;
      const timer = setInterval(() => {
        if (!pending && !failure) pending = drain().catch(e => { failure = e; }).finally(() => { pending = null; });
      }, 1500);
      try {
        await validate({ runtime, original, file: binding.file, job, reference });
        reference ??= job.validation;
      } finally {
        clearInterval(timer);
        await pending;
        await assertOpfsOutputValidationBackingUnchanged(binding);
      }
      if (failure) throw failure;
    } catch (error) {
      job.interruption = String(error).slice(0, 512);
      throw error;
    } finally {
      let waiting, observationError;
      const heartbeat = setInterval(() => {
        if (!waiting && !observationError)
          waiting = drain().catch(e => { observationError = e; }).finally(() => { waiting = null; });
      }, 1500);
      try { job.cleanup = await cancelBrowserConversionBeforeCleanup(page); }
      finally { clearInterval(heartbeat); await waiting; }
      job.end ??= Date.now();
      job.outputRemoved = await page.evaluate(async n => {
        const dir = await navigator.storage.getDirectory();
        for await (const [entry, handle] of dir.entries()) {
          if (entry !== n || handle.kind !== "file") throw new Error("Unexpected output");
          await dir.removeEntry(n);
        }
        return (await dir.entries().next()).done;
      }, name);
      assert.ok(job.outputRemoved);
      if (observationError) throw observationError;
      job.after = await settleTree(drain, samples);
      job.cleanupAboveIdleMiB = (job.after.privateBytes - report.loaded.privateBytes) / 1048576;
      const rows = samples.filter(s => Date.parse(s.timestamp) >= job.start && Date.parse(s.timestamp) <= job.end && s.processes);
      job.observedPeakMiB = rows.length ? (Math.max(...rows.map(s => s.privateBytes)) - report.blank.privateBytes) / 1048576 : null;
      job.memory = summarizeProtectedWindow(samples, { start: job.start, end: job.end }, report.blank.privateBytes);
      assert.equal(job.memory.unavailableSamples, 0);
      assert.ok(job.cleanupAboveIdleMiB <= 96);
    }
    console.log(JSON.stringify({ job: i + 1, elapsedMs: job.metrics.elapsedMs, bytes: job.metrics.outputBytes,
      peak: job.observedPeakMiB, cleanup: job.cleanupAboveIdleMiB, validated: job.validation.passed }));
  }
}

// Normal selector, no test query parameters or test state. Only the OS
// save dialog is replaced by a handle in the owned local browser profile.
export async function checkPublicSubrip({ page, profile, report, samples, drain, original, root, stamp }) {
  await page.getByTestId("file-input").waitFor();
  assert.equal(new URL(page.url()).search, "");
  assert.equal(await page.evaluate(() => typeof window.__WITHIN_TEST__), "undefined");
  report.loaded = await settleTree(drain, samples);
  const job = { selection: await selectExactLocalOriginal(page, original) };
  report.jobs = [job];
  await page.getByTestId("mkv-destination-choice").waitFor();
  const select = page.getByTestId("format-select"), button = page.getByTestId("convert-button");
  assert.equal(await select.inputValue(), "");
  await select.selectOption("mkv-to-srt");
  const track = page.getByTestId("timed-text-track-select");
  await track.waitFor();
  job.choices = await track.locator("option").allTextContents();
  assert.deepEqual(job.choices, ["Choose a track", "Stream 3 · track 3 · en"]);
  assert.equal(await track.inputValue(), "");
  assert.ok(await button.isDisabled());
  await track.selectOption("3");
  assert.ok(await button.isDisabled());
  await page.getByText("This saves subtitles only.", { exact: false }).waitFor();
  const search = page.getByRole("searchbox", { name: "Search supported formats", exact: true });
  await search.fill("mkv-to-srt");
  const card = page.locator('#catalogue-results article[data-profile-id="mkv-to-srt"]');
  report.catalogue = await card.innerText();
  assert.match(report.catalogue, /SubRip|SRT/i);
  const picker = page.getByRole("button", { name: /Choose destination file/ });
  await page.evaluate(async n => {
    const dir = await navigator.storage.getDirectory();
    if (!(await dir.entries().next()).done) throw new Error("Unexpected existing output in owned profile");
    let attempts = 0;
    Object.defineProperty(window, "showSaveFilePicker", { configurable: true, value: async options => {
      if (!options.suggestedName.endsWith(".srt")) throw new Error("Wrong file type");
      if (++attempts === 1) throw new DOMException("Picker cancelled", "AbortError");
      return dir.getFileHandle(n, { create: true });
    } });
  }, name);
  try {
    await picker.click();
    assert.ok(await button.isDisabled());
    await picker.click();
    await page.getByRole("button", { name: /test\.srt/ }).waitFor();
    assert.ok(await button.isEnabled());
    report.retriedPicker = true;
    const dir = path.join(root, "output/playwright", stamp + "-subrip");
    await mkdir(dir, { recursive: true });
    await track.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(dir, "track.png") });
    report.screenshot = path.relative(root, path.join(dir, "track.png"));
    await drain();
    job.start = Date.now();
    await button.click();
    for (;;) {
      await pause(175);
      const before = samples.length;
      await drain();
      for (const s of samples.slice(before)) if (Date.parse(s.timestamp) >= job.start)
        assert.ok(s.processes && s.privateBytes - report.blank.privateBytes <= 250 * 1048576);
      if (/Convert again/.test(await button.innerText())) break;
      assert.ok(Date.now() - job.start < 60000);
    }
    job.end = Date.now();
    report.conversions++;
    const binding = await bindProtectedSubripBacking(page, profile, name, 186087);
    job.binding = binding.proof;
    try {
      const hash = createHash("sha256");
      for await (const data of createReadStream(binding.file, { highWaterMark: 16384 })) hash.update(data);
      job.sha256 = hash.digest("hex");
      assert.equal(job.sha256, "1a99be62f6be4c826fd18c01324b2226ed788ada80e9b0857356a6bd05d2d130");
    } finally { await assertOpfsOutputValidationBackingUnchanged(binding); }
  } finally {
    if (job.start && !job.end) {
      const cancel = page.getByRole("button", { name: "Cancel safely", exact: true });
      if (await cancel.isVisible()) {
        await cancel.click();
        await cancel.waitFor({ state: "hidden", timeout: 15000 });
      }
    }
    job.outputRemoved = await page.evaluate(async n => {
      const dir = await navigator.storage.getDirectory();
      for await (const [key, entry] of dir.entries()) {
        if (key !== n || entry.kind !== "file") throw new Error("Unexpected output");
        await dir.removeEntry(n);
      }
      return (await dir.entries().next()).done;
    }, name);
    assert.ok(job.outputRemoved);
    job.after = await settleTree(drain, samples);
    job.cleanupAboveIdleMiB = (job.after.privateBytes - report.loaded.privateBytes) / 1048576;
    if (job.end) job.memory = summarizeProtectedWindow(samples, job, report.blank.privateBytes);
    assert.ok(job.cleanupAboveIdleMiB <= 96);
  }
  assert.equal(job.memory.unavailableSamples, 0);
}
