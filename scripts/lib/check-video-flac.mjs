import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, lstat, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { promisify } from "node:util";
import { copyPrivateMkvSite, verifyStaticAsset } from "./mkv-static-package.mjs";
import { settleTree } from "./protected-mkv-mov.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";
import { selectOwnedLocalBrowserFile } from "./select-owned-local-browser-file.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./cancel-browser-conversion-before-cleanup.mjs";
import { bindLargeAudioOutputValidationBacking, assertOpfsOutputValidationBackingUnchanged } from "./opfs-output-validation-backing.mjs";
import { prepareMediaBatch } from "./check-media-batch.mjs";
import { audioHelpers, checkBinary, checkComponents, heapBytes } from "./video-flac-build.mjs";
import { probeMkvVideoPackets } from "./mkv-streaming-video-fidelity.mjs";

const sha = data => createHash("sha256").update(data).digest("hex");
const assets = ["within-video-flac.mjs", "within-video-flac.wasm"];
const prefix = "engines/remux-qualification/";

const run = "50660473246", head = "bb2973a3e75f2ac36aec975eec9392e0940652cc";
export async function stageVideoFlac(root, directory) {
  const cache = path.join(root, "work", "video-flac-" + run);
  assert.equal(await realpath(cache), cache);
  async function bounded(name, max) {
    const file = path.join(cache, name);
    const stat = await lstat(file);
    assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.size > 0 && stat.size <= max);
    return readFile(file);
  }
  const manifest = await bounded("build.json", 16384);
  assert.equal(sha(manifest), "272e8ce31e9d01bf1fd1a343376614b298bb459601d045993872ce0017b264ba");
  const build = JSON.parse(manifest);
  assert.deepEqual([build.run, build.head, build.heapBytes, build.publicAcceptance], [run, head, heapBytes, false]);
  assert.equal(sha(await readFile(path.join(root, "media/ffmpeg/within_video_flac.c"))), build.wrapper);
  assert.equal(sha(audioHelpers(await readFile(path.join(root, "media/ffmpeg/within_remux.c"), "utf8"))), build.helpers);
  checkComponents((await bounded("config_components.h", 131072)).toString());
  for (const name of ["config_components.h", "LICENSE.LGPLv2.1"])
    assert.equal(sha(await bounded(name, 131072)), build.files[name].sha256);
  const { site, files, snapshotBytes } = await copyPrivateMkvSite(root, directory);
  const [glue, wasm] = await Promise.all(assets.map(async name => {
    const bytes = await bounded(name, 8 * 1048576);
    assert.deepEqual({ bytes: bytes.length, sha256: sha(bytes) }, build.files[name]);
    await copyFile(path.join(cache, name), path.join(site, "client", prefix + name));
    return bytes;
  }));
  checkBinary(wasm, glue.toString());
  return { files, snapshotBytes, build };
}

export async function verifyVideoFlac(baseURL, staged) {
  return Promise.all(assets.map((name, i) => verifyStaticAsset(baseURL, prefix + name, staged.build.files[name],
    i ? /^application\/wasm/ : /^(?:text|application)\/javascript/)));
}

// Independent native reads of finished output only. A matched missing
// startup DTS is allowed only where both Matroska streams omit it.
export async function verifyCopiedPictures(source, output) {
  const a = source[Symbol.asyncIterator](), b = output[Symbol.asyncIterator]();
  let packets = 0, comparableDts = 0, leadingMissing = 0, last = -Infinity;
  let maxPtsUs = 0, maxDtsUs = 0, maxDurationUs = 0;
  try {
    for (;;) {
      const [x, y] = await Promise.all([a.next(), b.next()]);
      assert.equal(x.done, y.done, "Video packet count changed");
      if (x.done) break;
      assert.ok(++packets <= 10000000);
      const u = x.value, v = y.value;
      assert.deepEqual([u.stream, v.stream], [0, 0]);
      assert.equal(v.hash, u.hash, "Changed video bytes or order: " + packets);
      assert.ok(Number.isSafeInteger(u.duration) && Number.isSafeInteger(v.duration));
      maxPtsUs = Math.max(maxPtsUs, Math.abs(u.pts - v.pts));
      maxDurationUs = Math.max(maxDurationUs, Math.abs(u.duration - v.duration));
      if (u.dts === null || v.dts === null) {
        assert.ok(u.dts === v.dts && !comparableDts && ++leadingMissing <= 16);
      } else {
        comparableDts++;
        assert.ok(v.dts > last);
        last = v.dts;
        maxDtsUs = Math.max(maxDtsUs, Math.abs(u.dts - v.dts));
      }
      assert.ok(Math.max(maxPtsUs, maxDtsUs, maxDurationUs) <= 1000, "Packet timing changed: " + packets);
    }
    assert.ok(comparableDts);
    return { packets, comparableDts, leadingMissing, maxPtsUs, maxDtsUs, maxDurationUs, identicalVideoPayloads: true };
  } finally { await Promise.allSettled([a.return?.(), b.return?.()]); }
}

const native = async (runtime, app, args) => {
  const { stdout, stderr } = await promisify(execFile)("C:/ffmpeg/bin/" + app + ".exe", ["-v", "error", ...args], {
    cwd: runtime.directory, env: runtime.env, windowsHide: true, timeout: 60000, maxBuffer: 131072,
  });
  assert.equal(stderr.trim(), "");
  return stdout.trim();
};

export async function prepareVideoFlac(root, runtime) {
  const inputs = await prepareMediaBatch(root, runtime);
  const name = "within-test-stereo.mp4";
  // Synthesized test signals only. No user input or browser output.
  await native(runtime, "ffmpeg", ["-nostdin", "-n", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=25:duration=6",
    "-f", "lavfi", "-i", "aevalsrc=0.25*sin(440*2*PI*t)|0.4*sin(740*2*PI*t):s=44100:d=6",
    "-c:v", "libx264", "-threads:v", "1", "-preset", "ultrafast", "-bf", "0", "-c:a", "aac", "-b:a", "160k",
    "-movflags", "+faststart", path.join(runtime.directory, name)]);
  return [...inputs, { name }];
}

async function validate(runtime, source, file, job) {
  const opts = { cwd: runtime.directory, env: runtime.env, timeoutMs: 60000 };
  const probe = async input => JSON.parse(await native(runtime, "ffprobe", ["-show_entries",
    "stream=codec_name,width,height,sample_rate,channels,channel_layout,start_time,bits_per_raw_sample:format=format_name,size", "-of", "json", input]));
  const pcm = async input => native(runtime, "ffmpeg", ["-nostdin", "-xerror", "-threads", "1", "-i", input,
    "-map", "0:a:0", "-c:a", "pcm_s16le", "-f", "hash", "-hash", "sha256", "-"]);
  const v = job.validation = {};
  v.before = await probe(source);
  v.after = await probe(file);
  const [video, audio] = v.before.streams, [copied, flac] = v.after.streams;
  assert.equal(v.before.streams.length, 2);
  assert.equal(v.after.streams.length, 2);
  assert.equal(v.after.format.format_name, "matroska,webm");
  assert.equal(Number(v.after.format.size), job.metrics.outputBytes);
  assert.ok(["h264", "hevc"].includes(video.codec_name));
  assert.equal(audio.codec_name, "aac");
  assert.equal(flac.codec_name, "flac");
  assert.equal(Number(flac.bits_per_raw_sample), 16);
  for (const key of ["codec_name", "width", "height"]) assert.equal(copied[key], video[key]);
  for (const key of ["sample_rate", "channels", "channel_layout"]) {
    assert.ok(audio[key]);
    assert.equal(flac[key], audio[key]);
  }
  assert.ok(Math.abs(Number(audio.start_time) - Number(flac.start_time)) <= 0.001);
  v.video = await verifyCopiedPictures(probeMkvVideoPackets(source, 0, opts), probeMkvVideoPackets(file, 0, opts));
  await native(runtime, "ffmpeg", ["-nostdin", "-xerror", "-threads", "1", "-i", file, "-map", "0:v:0", "-f", "null", "-"]);
  v.fullVideoDecode = true;
  v.sourceS16 = await pcm(source);
  v.outputS16 = await pcm(file);
  assert.match(v.sourceS16, /^SHA256=[a-f0-9]{64}$/);
  v.exactS16 = v.sourceS16 === v.outputS16;
}

export async function checkVideoFlac({ page, profile, runtime, report, samples, drain }) {
  report.loaded = await settleTree(drain, samples);
  report.jobs = [];
  for (const input of report.inputs) {
    const original = path.join(runtime.directory, input.name);
    const name = input.name.replace(/\.(?:mp4|mkv)$/, "-flac.mkv");
    const job = { id: input.name.endsWith(".mp4") ? "mp4-to-mkv-flac" : "mkv-to-mkv-flac", fixture: input.name };
    report.jobs.push(job);
    await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready");
    job.selection = await selectOwnedLocalBrowserFile(page, original, runtime.directory);
    await page.getByTestId("media-inspection-status").getByText(/These stream facts came from bounded local header reads/).waitFor({ state: "attached" });
    await page.getByTestId("format-select").selectOption(job.id);
    await page.getByTestId("media-plan-stream-1").filter({ hasText: /Decode AAC and encode 16-bit FLAC/ }).waitFor({ timeout: 10000 });
    job.plan = await page.getByTestId("media-conversion-plan").innerText();
    assert.match(job.plan, /Copy (?:HEVC|H\.264) video packets/);
    const button = page.getByTestId("convert-button");
    assert.ok(await button.isEnabled());
    await drain();
    job.start = Date.now();
    try {
      await button.click({ timeout: 10000 });
      let state;
      do {
        await pause(300);
        state = await page.evaluate(() => window.__WITHIN_TEST__.getState());
        job.metrics = state.metrics;
        job.state = state.jobState;
        job.error = state.error;
        if (["complete", "error", "cancelled"].includes(job.state)) job.end = Date.now();
        const prior = samples.length;
        await drain();
        for (const row of samples.slice(prior)) {
          if (row.privateBytes !== null && Date.parse(row.timestamp) >= job.start && Date.parse(row.timestamp) <= (job.end ?? Infinity))
            assert.ok(row.privateBytes - report.blank.privateBytes <= 250 * 1048576, "Full Chrome tree exceeded 250 MiB");
        }
        assert.deepEqual(report.forbiddenRequests, []);
        assert.ok(Date.now() - job.start < 90000);
      } while (!job.end);
      assert.equal(job.metrics.activeWorkerCount, 1);
      assert.equal(job.metrics.sharedArrayBufferBytes, 4, "Only the cancellation word may be shared");
      assert.equal(job.state, "complete", state.error ?? "Incomplete FLAC job");
      assert.deepEqual(state.batchOutputNames, [name]);
      assert.equal(state.opfsName, null);
      job.warnings = state.warnings;
      report.conversions++;
      const m = job.metrics;
      const binding = await bindLargeAudioOutputValidationBacking(page, profile, name, m.outputBytes);
      job.binding = binding.proof;
      try {
        await validate(runtime, original, binding.file, job);
      } finally { await assertOpfsOutputValidationBackingUnchanged(binding); }
      assert.deepEqual([m.peakPendingOperations, m.queuedBytes, m.pendingOperations, m.peakWasmMemoryBytes], [1, 0, 0, heapBytes]);
      for (const k of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"])
        assert.ok(m[k] > 0 && m[k] <= 262144);
      const life = m.mkvInputLifecycle;
      assert.ok(life.opened && life.opened === life.released && !life.releaseFailures);
      assert.equal(m.audioInputTransport.explicitBufferAllocations, 1);
    } finally {
      job.cleanup = await cancelBrowserConversionBeforeCleanup(page);
      job.outputRemoved = await page.evaluate(async name => {
        const dir = await navigator.storage.getDirectory();
        for await (const [entry, handle] of dir.entries()) {
          if (handle.kind !== "file" || entry !== name) throw new Error("Unexpected output");
          await dir.removeEntry(name);
        }
        return (await dir.entries().next()).done;
      }, name);
      assert.ok(job.outputRemoved);
      job.after = await settleTree(drain, samples);
      if (job.end) job.memory = summarizeProtectedWindow(samples, { start: job.start, end: job.end }, report.blank.privateBytes);
      job.cleanupAboveIdleMiB = (job.after.privateBytes - report.loaded.privateBytes) / 1048576;
      assert.ok(job.cleanupAboveIdleMiB <= 96);
      if (job.memory) assert.equal(job.memory.unavailableSamples, 0);
    }
  }
  for (const job of report.jobs)
    assert.ok(job.validation.exactS16, "16-bit PCM mismatch: " + job.fixture);
}
