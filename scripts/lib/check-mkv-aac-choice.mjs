// Headless production choice and file test. Native tools only synthesize
// sources and inspect the saved files. No caller media is sent to a server.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { settleTree } from "./protected-mkv-mov.mjs";
import { selectExactLocalOriginal } from "./mpeg2-original-gate.mjs";
import { selectOwnedLocalBrowserFile, selectOwnedLocalBrowserFiles } from "./select-owned-local-browser-file.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";
import { readMkvMp4TimelineBoxes } from "./mkv-mp4-timeline-boxes.mjs";
import { bindOpfsOutputValidationBacking, assertOpfsOutputValidationBackingUnchanged } from "./opfs-output-validation-backing.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./cancel-browser-conversion-before-cleanup.mjs";

const run = async (runtime, app, args) => {
  const result = await promisify(execFile)("C:/ffmpeg/bin/" + app + ".exe", ["-v", "error", ...args],
    { windowsHide: true, cwd: runtime.directory, env: runtime.env, timeout: 30000, maxBuffer: 65536 });
  assert.equal(result.stderr.trim(), "");
  return result.stdout.trim();
};
const name = kind => "within-test-" + kind + ".mkv";

async function inspect(runtime, file, raw = false) {
  const probe = JSON.parse(await run(runtime, "ffprobe", ["-count_packets", "-show_entries",
    "format=format_name,size:stream=codec_type,codec_name,channels,sample_rate,nb_read_packets:stream_tags=language", "-of", "json", file]));
  const audio = probe.streams.filter(s => s.codec_type === "audio");
  assert.ok(audio.length > 0 && audio.length <= 2);
  const tracks = [];
  for (const [i, s] of audio.entries()) {
    const id = "a:" + i;
    const packet = JSON.parse(await run(runtime, "ffprobe", ["-select_streams", id, "-read_intervals", "%+#1",
      "-show_entries", "packet=pts_time:packet_side_data=side_data_type,skip_samples", "-of", "json", file])).packets[0];
    const skip = packet.side_data_list?.find(d => d.side_data_type === "Skip Samples")?.skip_samples ?? 0;
    const hash = async options => {
      const value = await run(runtime, "ffmpeg", ["-nostdin", "-xerror", "-threads", "1", "-i", file, "-map", "0:" + id,
        ...options, "-f", "hash", "-hash", "sha256", "-"]);
      assert.match(value, /^SHA256=[a-f0-9]{64}$/);
      return value.slice(7);
    };
    tracks.push({ codec: s.codec_name, rate: +s.sample_rate, channels: s.channels, packets: +s.nb_read_packets,
      language: s.tags?.language, skip, pcm: await hash(["-c:a", "pcm_s16le"]),
      payload: await hash(["-c:a", "copy", ...(raw ? ["-bsf:a", "aac_adtstoasc"] : [])]) });
  }
  return { format: probe.format.format_name, bytes: Number(probe.format.size), streamCount: probe.streams.length, tracks };
}

export async function prepareAacChoice(runtime) {
  for (const kind of ["dual", "mixed", "single"]) {
    await run(runtime, "ffmpeg", ["-nostdin", "-n",
      "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=24:duration=8",
      "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=8",
      "-f", "lavfi", "-i", "sine=frequency=880:sample_rate=44100:duration=8",
      "-map", "0:v", "-map", "1:a", ...(kind === "single" ? [] : ["-map", "2:a"]),
      "-c:v", "libx264", "-preset", "ultrafast", "-threads:v", "1",
      "-c:a", "aac", ...(kind === "mixed" ? ["-c:a:1", "libmp3lame"] : []), "-b:a", "96k",
      "-metadata:s:a:0", "language=spa", "-metadata:s:a:1", "language=fra", "-fflags", "+bitexact", name(kind)]);
  }
  const source = await inspect(runtime, name("dual"));
  assert.ok(source.bytes > 100000 && source.bytes < 8 * 1048576);
  assert.deepEqual(source.tracks.map(t => [t.language, t.rate, t.skip]), [["spa", 48000, 1024], ["fra", 44100, 1024]]);
  assert.notEqual(source.tracks[0].pcm, source.tracks[1].pcm);
  return source;
}

async function publicPreflight(page, runtime, original) {
  const selection = {}, select = page.getByTestId("format-select"), offer = page.getByTestId("m4a-copy-alternative");
  const batch = page.getByTestId("media-batch-plan");
  await page.locator(".readiness.ready").filter({ hasText: /^Ready$/ }).waitFor({ timeout: 10000 });
  assert.equal(await page.evaluate(() => typeof window.__WITHIN_TEST__), "undefined");
  selection.original = await selectExactLocalOriginal(page, original);
  await page.getByTestId("mkv-destination-choice").filter({ hasText: /No automatic copy choice/ }).waitFor({ timeout: 12000 });
  await select.selectOption("mkv-to-aac");
  const note = page.getByTestId("media-plan-presentation-1");
  await note.filter({ hasText: /cannot carry.*105\.375 ms/ }).waitFor({ timeout: 5000 });
  selection.originalWarning = await note.innerText();
  assert.equal(await select.inputValue(), "mkv-to-aac");
  await offer.click({ timeout: 5000 });
  assert.equal(await select.inputValue(), "mkv-to-m4a");
  selection.originalAlternative = await note.innerText();
  assert.match(selection.originalAlternative, /105\.375 ms.*M4A/);
  assert.equal(await offer.count(), 0);

  const choose = async kinds => {
    const paths = kinds.map(k => path.join(runtime.directory, name(k)));
    const result = await selectOwnedLocalBrowserFiles(page, paths, runtime.directory);
    await select.selectOption("mkv-to-aac");
    await batch.filter({ hasText: /2 files checked/ }).waitFor({ timeout: 10000 });
    return result;
  };
  selection.mixed = await choose(["dual", "mixed"]);
  const review = page.getByTestId("media-batch-review");
  await review.selectOption("1");
  await page.getByTestId("media-plan-stream-2").filter({ hasText: /MP3/ }).waitFor({ timeout: 5000 });
  assert.equal(await offer.count(), 0);
  await review.selectOption("0");
  assert.equal(await offer.count(), 0);
  selection.mixedBlockedAcrossReview = true;
  selection.compatible = await choose(["single", "dual"]);
  await offer.filter({ hasText: "Switch all files to M4A" }).waitFor({ timeout: 10000 });
  selection.before = await batch.innerText();
  assert.match(selection.before, /2 with audio trim changes/);
  await offer.click({ timeout: 5000 });
  assert.equal(await select.inputValue(), "mkv-to-m4a");
  selection.after = await batch.innerText();
  assert.doesNotMatch(selection.after, /audio trim changes/);
  await review.selectOption("1");
  assert.match(await page.getByTestId("media-plan-stream-2").innerText(), /copy.*AAC.*fra.*23\.220 ms/is);
  assert.equal(await offer.count(), 0);
  selection.noOutput = await page.evaluate(async () => (await (await navigator.storage.getDirectory()).entries().next()).done);
  assert.ok(selection.noOutput);
  return selection;
}

async function compare(runtime, file, job, input) {
  const raw = job.ext === "aac";
  const output = job.output = await inspect(runtime, file, raw);
  assert.equal(output.bytes, job.metrics.outputBytes);
  if (raw) {
    assert.equal(output.format, "aac");
    assert.equal(output.streamCount, 1);
    const [track] = output.tracks, [expected] = input.tracks;
    for (const key of ["rate", "channels", "packets", "payload"]) assert.equal(track[key], expected[key], key);
    assert.equal(track.skip, 0);
    assert.notEqual(track.pcm, expected.pcm);
    const trimmed = await run(runtime, "ffmpeg", ["-nostdin", "-xerror", "-threads", "1", "-i", file,
      "-map", "0:a:0", "-af", "atrim=start_sample=" + expected.skip, "-c:a", "pcm_s16le", "-f", "hash", "-hash", "sha256", "-"]);
    assert.equal(trimmed, "SHA256=" + expected.pcm);
    job.sourceTrimExplainsDifference = true;
  } else {
    assert.ok(output.format.split(",").includes("m4a"));
    assert.equal(output.streamCount, 2);
    assert.deepEqual(output.tracks, input.tracks);
    const timeline = job.timeline = await readMkvMp4TimelineBoxes(file);
    assert.deepEqual(timeline.tracks.map(t => [t.kind, t.timeScale, t.edits.map(e => e.mediaTimeTicks)]),
      [["soun", 48000, ["1024"]], ["soun", 44100, ["1024"]]]);
  }
}

export async function checkAacChoice({ runtime, page, profile, report, samples, drain, original, baseURL, offline }) {
  report.publicSelection = await publicPreflight(page, runtime, original);
  await drain();
  report.codeRequests = 0;
  page.on("request", request => {
    if (request.url() === baseURL + "/engines/remux/within-remux.wasm") report.codeRequests++;
  });
  await page.goto(baseURL + "/?test=1&directory=1");
  const ready = () => page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready");
  await ready();
  report.loaded = await settleTree(drain, samples);
  report.jobs = [];
  for (const action of offline ? ["online", "offline"] : ["online"]) for (const ext of ["aac", "m4a"]) {
    if (action === "offline" && ext === "aac") await offline.disconnect();
    await ready();
    const job = { ext, action };
    report.jobs.push(job);
    await page.getByTestId("file-input").evaluate(input => { input.value = ""; });
    job.selection = await selectOwnedLocalBrowserFile(page, path.join(runtime.directory, name("dual")), runtime.directory, offline?.picker);
    if (action === "offline") await offline.checkPhase(ext + " selected");
    await page.waitForFunction(() => window.__WITHIN_TEST__.getState().jobState === "idle");
    const select = page.getByTestId("format-select"), button = page.getByTestId("convert-button");
    await select.selectOption("mkv-to-aac");
    const first = page.getByTestId("media-plan-stream-1"), second = page.getByTestId("media-plan-stream-2");
    await first.filter({ hasText: /spa.*cannot carry.*21\.333 ms/is }).waitFor({ timeout: 10000 });
    assert.match(await second.innerText(), /exclude.*AAC.*fra/is);
    assert.match(await page.locator(".route-panel").innerText(), /audio trim changes/i);
    if (ext === "m4a") {
      await page.getByTestId("m4a-copy-alternative").click({ timeout: 5000 });
      assert.match(await first.innerText(), /copy.*spa.*21\.333 ms/is);
      assert.match(await second.innerText(), /copy.*fra.*23\.220 ms/is);
    }
    assert.equal(await select.inputValue(), "mkv-to-" + ext);
    job.plans = [await first.innerText(), await second.innerText()];
    assert.ok(await button.isEnabled());
    const outputName = "within-test-dual." + ext;
    await drain();
    job.start = Date.now();
    try {
      await button.click({ timeout: 10000 });
      await page.waitForFunction(() => ["complete", "cancelled", "error"].includes(window.__WITHIN_TEST__.getState().jobState),
        undefined, { timeout: 10000 });
      job.end = Date.now();
      const state = await page.evaluate(() => window.__WITHIN_TEST__.getState());
      job.state = state.jobState;
      const m = job.metrics = state.metrics;
      assert.equal(job.state, "complete", state.error ?? "Save failed");
      assert.equal(m.peakWasmMemoryBytes, 24 * 1048576);
      if (ext === "aac") {
        assert.equal(m.transportWrites.capacityBytes, 262144);
        assert.ok(m.transportWrites.nativeWrites >= report.input.tracks[0].packets);
        assert.equal(m.transportWrites.destinationWrites, 1);
        assert.equal(m.transportWrites.acknowledgedBytes, m.outputBytes);
      }
      assert.ok(m.sharedArrayBufferBytes > 0 && m.sharedArrayBufferBytes < 1048576);
      assert.ok(m.mkvInputLifecycle.opened > 0 && m.mkvInputLifecycle.released === m.mkvInputLifecycle.opened &&
        !m.mkvInputLifecycle.releaseFailures);
      assert.deepEqual(state.batchOutputNames, [outputName]);
      assert.equal(state.opfsName, null);
      assert.deepEqual([m.peakPendingOperations, m.pendingOperations, m.queuedBytes], [1, 0, 0]);
      for (const key of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"])
        assert.ok(m[key] > 0 && m[key] <= 262144);
      const binding = await bindOpfsOutputValidationBacking(page, profile, outputName, m.outputBytes);
      job.binding = binding.proof;
      try {
        if (action === "offline") await offline.checkPhase(ext + " terminal");
        await compare(runtime, binding.file, job, report.input);
        if (offline) {
          const hash = createHash("sha256");
          for await (const block of createReadStream(binding.file, { highWaterMark: 65536 })) hash.update(block);
          job.sha256 = hash.digest("hex");
          if (action === "offline") assert.equal(job.sha256, report.jobs.find(j => j.ext === ext).sha256);
        }
      }
      finally { await assertOpfsOutputValidationBackingUnchanged(binding); }
      report.conversions++;
    } finally {
      job.cleanup = await cancelBrowserConversionBeforeCleanup(page);
      job.removed = await page.evaluate(async expected => {
        const directory = await navigator.storage.getDirectory();
        for await (const [file, handle] of directory.entries()) {
          if (file !== expected || handle.kind !== "file") throw new Error("Unexpected output file");
          await directory.removeEntry(file);
        }
        return (await directory.entries().next()).done;
      }, outputName);
      assert.ok(job.removed);
      job.after = await settleTree(drain, samples);
      job.cleanupMiB = (job.after.privateBytes - report.loaded.privateBytes) / 1048576;
      assert.ok(job.cleanupMiB <= 96);
      if (job.end) {
        job.memory = summarizeProtectedWindow(samples, { start: job.start, end: job.end }, report.blank.privateBytes);
        assert.equal(job.memory.unavailableSamples, 0);
      }
    }
  }
  assert.equal(report.codeRequests, 0, "The general threaded core must not be loaded");
}
