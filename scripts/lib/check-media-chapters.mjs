// Deterministic source generation and independent validation only.
// Only the served production browser worker makes the MKV and TS outputs.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { settleTree } from "./protected-mkv-mov.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";
import { selectOwnedLocalBrowserFile, selectOwnedLocalBrowserFiles } from "./select-owned-local-browser-file.mjs";
import { bindOpfsOutputValidationBacking, assertOpfsOutputValidationBackingUnchanged } from "./opfs-output-validation-backing.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./cancel-browser-conversion-before-cleanup.mjs";

const titles = ["Opening α", "Second β"];
const chapterTimes = [[0, 1], [1, 2]];
const source = kind => "within-test-" + kind + ".mp4";
const run = async (runtime, tool, args) => {
  const { stdout, stderr } = await promisify(execFile)("C:/ffmpeg/bin/" + tool + ".exe", ["-v", "error", ...args],
    { cwd: runtime.directory, env: runtime.env, windowsHide: true, timeout: 30000, maxBuffer: 65536 });
  assert.equal(stderr.trim(), "");
  return stdout.trim();
};

async function describe(runtime, file) {
  const probe = JSON.parse(await run(runtime, "ffprobe", ["-count_packets", "-show_chapters", "-show_entries",
    "format=format_name,size:stream=codec_name,codec_type,nb_read_packets:chapter=start_time,end_time:chapter_tags=title", "-of", "json", file]));
  const streams = probe.streams.filter(s => s.codec_type === "audio" || s.codec_type === "video");
  assert.deepEqual(streams.map(s => s.codec_name), ["h264", "aac"]);
  const chapters = probe.chapters ?? [];
  if (chapters.length) assert.deepEqual(chapters.map(c => c.tags?.title), titles);
  const hash = async args => {
    const value = await run(runtime, "ffmpeg", ["-nostdin", "-xerror", "-threads", "1", "-i", file, ...args,
      "-f", "hash", "-hash", "sha256", "-"]);
    assert.match(value, /^SHA256=[0-9a-f]{64}$/);
    return value.slice(7);
  };
  return { format: probe.format.format_name, bytes: Number(probe.format.size),
    times: chapters.map(c => [Number(c.start_time), Number(c.end_time)]), titlesVerified: chapters.length === 2,
    content: { packets: streams.map(s => Number(s.nb_read_packets)),
      video: await hash(["-map", "0:v:0", "-threads", "1", "-fps_mode", "passthrough"]),
      aac: await hash(["-map", "0:a:0", "-c:a", "copy", "-bsf:a", "aac_adtstoasc"]) } };
}

export async function prepareMediaChapters(runtime) {
  const meta = "within-test-chapters.ffmeta";
  await writeFile(path.join(runtime.directory, meta), ";FFMETADATA1\n" + titles.map((title, i) =>
    `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${i * 1000}\nEND=${(i + 1) * 1000}\ntitle=${title}\n`).join(""), { flag: "wx" });
  const inputs = {};
  for (const kind of ["plain", "list", "linked"]) {
    await run(runtime, "ffmpeg", ["-nostdin", "-n",
      "-f", "lavfi", "-i", "testsrc2=s=320x180:r=24:d=2",
      "-f", "lavfi", "-i", "sine=frequency=444:sample_rate=48000:duration=2",
      "-f", "ffmetadata", "-i", meta, "-map", "0:v:0", "-map", "1:a:0",
      "-map_chapters", kind === "plain" ? "-1" : "2",
      "-c:v", "libx264", "-threads", "1", "-preset", "ultrafast", "-g", "24", "-bf", "0",
      "-c:a", "aac", "-b:a", "128k", ...(kind === "linked" ? ["-movflags", "+disable_chpl"] : []),
      source(kind)]);
    const input = inputs[kind] = await describe(runtime, source(kind));
    assert.deepEqual(input.times, kind === "plain" ? [] : chapterTimes);
    assert.ok(input.bytes > 65536 && input.bytes < 1048576);
    assert.deepEqual(input.content, inputs.plain.content);
  }
  return inputs;
}

async function checkBatchPlan(page, paths, runtime) {
  assert.equal(await page.evaluate(() => typeof window.__WITHIN_TEST__), "undefined");
  const selection = await selectOwnedLocalBrowserFiles(page, paths, runtime.directory);
  const batch = page.getByTestId("media-batch-plan");
  const review = page.getByTestId("media-batch-review");
  const select = page.getByTestId("format-select");
  const chapters = page.getByTestId("media-plan-chapters");
  await batch.waitFor({ timeout: 10000 });
  await select.selectOption("mp4-to-mpeg-ts");
  await batch.filter({ hasText: /3 files checked · 2 with excluded/ }).waitFor({ timeout: 5000 });
  assert.equal(await chapters.count(), 0);
  const actions = await review.locator("option").allTextContents();
  assert.deepEqual(actions.map(s => s.includes("Exclusions")), [false, true, true]);
  for (const [i, text] of [[1, /2 listed/], [2, /linked text track/]]) {
    await review.selectOption(String(i));
    await chapters.filter({ hasText: text }).waitFor({ timeout: 5000 });
    assert.match(await chapters.innerText(), /^exclude\b/i);
    assert.equal(await page.getByTestId("media-plan-stream-2").count(), 0);
  }
  const alt = page.getByTestId("chapter-copy-alternative");
  assert.equal(await select.inputValue(), "mp4-to-mpeg-ts");
  await alt.click({ timeout: 5000 });
  assert.equal(await select.inputValue(), "mp4-to-mkv");
  await batch.filter({ hasText: /3 files checked · 0 with excluded/ }).waitFor({ timeout: 5000 });
  await review.selectOption("2");
  await chapters.filter({ hasText: "Native check" }).waitFor({ timeout: 5000 });
  assert.equal(await alt.count(), 0);
  const publicPlan = await batch.innerText();
  assert.doesNotMatch(publicPlan, /Opening α|Second β/);
  assert.equal(await page.evaluate(async () => (await (await navigator.storage.getDirectory()).entries().next()).done), true);
  return { selection, chapterExclusions: [false, true, true], onlyAfterClick: true, beforeSaveEmpty: true };
}

export async function checkMediaChapters({ runtime, page, profile, report, samples, drain, baseURL, server }) {
  const file = kind => path.join(runtime.directory, source(kind));
  const select = page.getByTestId("format-select");
  const chapters = page.getByTestId("media-plan-chapters");
  await page.locator(".readiness.ready").filter({ hasText: /^Ready$/ }).waitFor({ timeout: 10000 });
  report.batch = await checkBatchPlan(page, ["plain", "list", "linked"].map(file), runtime);
  const engine = "/engines/remux/within-remux.wasm";
  report.engineResponses = [];
  page.on("response", response => {
    if (response.url() === baseURL + engine && report.engineResponses.length < 12)
      report.engineResponses.push({ status: response.status(), viaServiceWorker: response.fromServiceWorker() });
  });
  await page.goto(baseURL + "/?test=1&directory=1");
  const ready = () => page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready");
  await ready();
  report.controlled = await page.evaluate(() => !!navigator.serviceWorker.controller);
  report.loaded = await settleTree(drain, samples);
  report.jobs = [];
  for (const [kind, ext] of [["list", "mkv"], ["linked", "mkv"], ["list", "ts"]]) {
    await ready();
    if (ext === "ts") {
      assert.ok(report.controlled && report.engineResponses.some(r => r.viaServiceWorker && r.status === 200));
      report.serverStopped = (await server.close()).ownedRootAbsent;
      assert.ok(report.serverStopped);
      await assert.rejects(fetch(baseURL, { signal: AbortSignal.timeout(2000) }), e => e.cause?.code === "ECONNREFUSED");
    }
    const input = report.inputs[kind];
    const name = source(kind).replace(/\.mp4$/, "." + ext);
    const job = { kind, ext };
    report.jobs.push(job);
    job.selection = await selectOwnedLocalBrowserFile(page, file(kind), runtime.directory);
    await page.waitForFunction(() => window.__WITHIN_TEST__.getState().jobState === "idle");
    await select.selectOption("mp4-to-mpeg-ts");
    await chapters.filter({ hasText: kind === "list" ? "2 listed" : "linked text track" }).waitFor({ timeout: 5000 });
    assert.match(await chapters.innerText(), /^exclude\b/i);
    if (ext === "mkv") {
      await page.getByTestId("chapter-copy-alternative").click({ timeout: 5000 });
      await chapters.filter({ hasText: "Native check" }).waitFor({ timeout: 5000 });
      assert.equal(await select.inputValue(), "mp4-to-mkv");
    }
    job.preview = await chapters.innerText();
    assert.doesNotMatch(await page.getByTestId("media-conversion-plan").innerText(), /Opening α|Second β/);
    await drain();
    job.start = Date.now();
    try {
      await page.getByTestId("convert-button").click({ timeout: 10000 });
      await page.waitForFunction(() => ["complete", "cancelled", "error"].includes(window.__WITHIN_TEST__.getState().jobState),
        undefined, { timeout: 20000 });
      job.end = Date.now();
      const state = await page.evaluate(() => window.__WITHIN_TEST__.getState());
      job.metrics = state.metrics;
      job.state = state.jobState;
      job.chapterWarning = state.warnings.some(s => /chapters are explicitly excluded/i.test(s));
      assert.equal(state.jobState, "complete", state.error ?? "incomplete save");
      assert.deepEqual(state.batchOutputNames, [name]);
      report.conversions++;
      const m = job.metrics;
      assert.deepEqual([m.peakPendingOperations, m.pendingOperations, m.queuedBytes], [1, 0, 0]);
      for (const key of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"]) assert.ok(m[key] > 0 && m[key] <= 1048576);
      const binding = await bindOpfsOutputValidationBacking(page, profile, name, m.outputBytes);
      job.binding = binding.proof;
      try {
        const output = job.output = await describe(runtime, binding.file);
        assert.equal(output.bytes, m.outputBytes);
        assert.ok(output.format.split(",").includes(ext === "mkv" ? "matroska" : "mpegts"));
        assert.deepEqual(output.times, ext === "mkv" ? input.times : []);
        assert.equal(output.titlesVerified, ext === "mkv");
        assert.deepEqual(output.content, input.content);
        assert.equal(job.chapterWarning, ext === "ts");
      } finally { await assertOpfsOutputValidationBackingUnchanged(binding); }
    } finally {
      job.cleanup = await cancelBrowserConversionBeforeCleanup(page);
      job.removed = await page.evaluate(async name => {
        const dir = await navigator.storage.getDirectory();
        for await (const [entry, handle] of dir.entries()) {
          if (entry !== name || handle.kind !== "file") throw new Error("Unexpected output");
          await dir.removeEntry(entry);
        }
        return (await dir.entries().next()).done;
      }, name);
      assert.ok(job.removed);
      job.after = await settleTree(drain, samples);
      job.cleanupMiB = (job.after.privateBytes - report.loaded.privateBytes) / 1048576;
      if (job.end) {
        job.memory = summarizeProtectedWindow(samples, { start: job.start, end: job.end }, report.blank.privateBytes);
        assert.equal(job.memory.unavailableSamples, 0);
      }
      assert.ok(job.cleanupMiB <= 96);
    }
  }
}
