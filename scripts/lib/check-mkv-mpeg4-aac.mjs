import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, lstat, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { promisify } from "node:util";
import { copyPrivateMkvSite, verifyStaticAsset } from "./mkv-static-package.mjs";
import { checkBinary, heapBytes, specialistSource } from "./mkv-mpeg4-aac-build.mjs";
import { settleTree } from "./protected-mkv-mov.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";
import { selectOwnedLocalBrowserFile } from "./select-owned-local-browser-file.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./cancel-browser-conversion-before-cleanup.mjs";
import { compareMkvSustainedAac, probeMkvSustainedAac } from "./mkv-sustained-aac-fidelity.mjs";
import { bindMpeg4FixtureBacking, assertOpfsOutputValidationBackingUnchanged } from "./opfs-output-validation-backing.mjs";
import { readMkvMp4TimelineBoxes } from "./mkv-mp4-timeline-boxes.mjs";
import { boundedNativeLines } from "./bounded-native-lines.mjs";

export const specialistQuery = "/?test=1&directory=1&mkv-direct=mpeg4-aac";
const sha = data => createHash("sha256").update(data).digest("hex");
const assets = ["within-mkv-mpeg4.mjs", "within-mkv-mpeg4.wasm"];
const prefix = "engines/remux-qualification/";
// Diagnostic for these two fixed, busy sources at default settings. The
// bitrate is a video-stream target, never inferred from total MP4 bytes.
export function checkMpeg4RateAndQuality(video, ssim) {
  const target = 2_000_000, actual = Number(video.bit_rate);
  assert.ok(Number.isSafeInteger(actual) && actual > 0);
  assert.ok(Number.isFinite(ssim) && ssim >= 0 && ssim <= 1);
  const rateError = Math.abs(actual - target) / target;
  return { target, actual, rateError, rateWithin15Percent: rateError <= 0.15, ssimAtLeast098: ssim >= 0.98 };
}
const run = "50644692727", head = "be18fb3d2a3f05fc99ef5bc64f00f7e63f1597b1";
export async function stageMpeg4(root, directory) {
  const cache = path.join(root, "work", "mkv-mpeg4-" + run);
  assert.equal(await realpath(cache), cache);
  async function bounded(name, max) {
    const file = path.join(cache, name);
    const stat = await lstat(file);
    assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.size > 0 && stat.size <= max);
    return readFile(file);
  }
  const manifest = await bounded("build.json", 16384);
  assert.equal(sha(manifest), "28e8cdd8a4ce4799c0bfc08d33ad837e4284f1c5f8be9871e89236b719870df0");
  const build = JSON.parse(manifest);
  assert.deepEqual(build.rateControl, {
    "ratecontrol.c": "aaea6b7ac7a85f1422d3469658c2e8b6ca593434ca95ef58ccd358ebb2b4ee04",
    "ratecontrol.h": "93393b87915844908a5ac2415bab61da6627c40934346fa68ea569a6e08d45b7",
  });
  assert.deepEqual([build.run, build.head, build.heapBytes, build.publicAcceptance], [run, head, heapBytes, false]);
  assert.equal(sha(specialistSource(await readFile(path.join(root, "media/ffmpeg/within_remux.c"), "utf8"))), build.wrapper);
  assert.equal(build.mov, "26b81d801f494d98e17300e78aa6fed8d84085e175556ad14f0cff8f07c88feb");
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

export async function verifyMpeg4(baseURL, staged) {
  return Promise.all(assets.map((name, i) => verifyStaticAsset(baseURL, prefix + name, staged.build.files[name],
    i ? /^application\/wasm/ : /^(?:text|application)\/javascript/)));
}

async function presentation(source, output, options) {
  const frames = file => boundedNativeLines("ffprobe", ["-v", "error", "-threads", "1", "-select_streams", "v:0", "-show_frames",
    "-show_entries", "frame=best_effort_timestamp_time", "-of", "default=nokey=1:noprint_wrappers=1", "-show_optional_fields", "always", file], options);
  const times = async function* (file) {
    for await (const value of frames(file)) {
      if (/^-?\d+\.\d{6}$/.test(value)) yield Number(value);
      else assert.notEqual(value, "N/A");
    }
  };
  const a = times(source), b = times(output);
  let count = 0, error = 0;
  try {
    for (;;) {
      const [x, y] = await Promise.all([a.next(), b.next()]);
      assert.equal(x.done, y.done, "Video frame count changed");
      if (x.done) return { count, maxErrorSeconds: error };
      assert.ok(++count <= 1000);
      error = Math.max(error, Math.abs(x.value - y.value));
    }
  } finally { await Promise.allSettled([a.return(), b.return()]); }
}

async function validate(runtime, original, input, file, job) {
  const opts = { cwd: runtime.directory, env: runtime.env, windowsHide: true, timeout: 60000, maxBuffer: 131072 };
  const command = (app, args) => promisify(execFile)("C:/ffmpeg/bin/" + app + ".exe", args, opts);
  const v = job.validation = {};
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(file, { highWaterMark: 262144 })) digest.update(chunk);
  v.sha256 = digest.digest("hex");
  v.structure = JSON.parse((await command("ffprobe", ["-v", "error", "-count_frames", "-show_entries",
    "stream=codec_name,codec_type,nb_read_frames,width,height,sample_rate,channels,start_time,r_frame_rate,bit_rate,duration:format=format_name,size,duration", "-of", "json", file])).stdout);
  const { streams, format } = v.structure, [video, audio] = streams, [vin, ain] = input.streams;
  assert.deepEqual(streams.map(s => s.codec_name), ["mpeg4", "aac"]);
  assert.deepEqual([video.width, video.height, audio.sample_rate, audio.channels], [vin.width, vin.height, ain.sample_rate, ain.channels]);
  assert.equal(Number(format.size), job.metrics.outputBytes);
  assert.ok(format.format_name.split(",").includes("mp4"));
  v.timeline = await readMkvMp4TimelineBoxes(file, { sustained: true });
  v.pts = await presentation(original, file, opts);
  const pcm = await command("ffmpeg", ["-v", "error", "-nostdin", "-xerror", "-i", file, "-map", "0:a:0",
    "-c:a", "pcm_s16le", "-f", "hash", "-hash", "sha256", "-"]);
  v.decodedAudio = pcm.stdout.trim();
  const quality = await command("ffmpeg", ["-v", "info", "-nostdin", "-xerror", "-threads", "1", "-i", original,
    "-threads", "1", "-i", file, "-filter_complex_threads", "1", "-filter_complex",
    "[0:v:0]settb=AVTB,setpts=PTS-STARTPTS[a];[1:v:0]settb=AVTB,setpts=PTS-STARTPTS[b];[a][b]ssim[checked]",
    "-map", "[checked]", "-an", "-f", "null", "-"]);
  v.ssim = Number(/All:([0-9.]+)/.exec(quality.stderr)?.[1]);
  v.aac = await compareMkvSustainedAac(probeMkvSustainedAac(original, opts), probeMkvSustainedAac(file, opts));
  assert.equal(v.aac.packets, Number(ain.nb_read_packets));
  assert.equal("1,a," + v.decodedAudio, input.decoded[1]);
  assert.ok(Math.abs(Number(format.duration) - Number(input.duration)) < 0.05);
  assert.equal(v.pts.count, Number(vin.nb_read_packets));
  assert.equal(v.pts.count, Number(video.nb_read_frames));
  assert.ok(v.pts.maxErrorSeconds <= 0.001 + 1e-12);
  v.quality = checkMpeg4RateAndQuality(video, v.ssim);
  v.passed = v.quality.rateWithin15Percent && v.quality.ssimAtLeast098;
}

export async function checkMpeg4({ page, profile, runtime, report, samples, drain }) {
  report.loaded = await settleTree(drain, samples);
  report.jobs = [];
  for (const input of report.inputs) {
    const original = path.join(runtime.directory, input.name), name = input.name.replace(/\.mkv$/, ".mp4");
    const job = { sourceCodec: input.facts.streams[0].codec_name };
    report.jobs.push(job);
    await page.waitForFunction(() => window.__WITHIN_TEST__.getState().workerStatus === "ready");
    job.selection = await selectOwnedLocalBrowserFile(page, original, runtime.directory);
    await page.getByTestId("media-inspection-status").getByText(/These stream facts came from bounded local header reads/).waitFor({ state: "attached" });
    await page.getByTestId("format-select").selectOption("mkv-to-mp4-mpeg4");
    await page.getByTestId("media-plan-stream-1").filter({ hasText: /Copy AAC packets/ }).waitFor({ timeout: 10000 });
    job.plan = await page.getByTestId("media-conversion-plan").innerText();
    assert.match(job.plan, /encoded as MPEG-4 Part 2.*source presentation timestamps/);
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
      assert.equal(job.state, "complete", state.error ?? "Incomplete MPEG-4 job");
      assert.deepEqual(state.batchOutputNames, [name]);
      assert.equal(state.opfsName, null);
      job.warnings = state.warnings;
      report.conversions++;
      const m = job.metrics;
      const binding = await bindMpeg4FixtureBacking(page, profile, name, m.outputBytes);
      job.binding = binding.proof;
      try {
        await validate(runtime, original, input.facts, binding.file, job);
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
    }
  }
  // Keep independent quality failures for both cases. Safety, privacy,
  // cleanup and structural assertions still abort the run immediately.
  for (const j of report.jobs) {
    assert.ok(j.validation.passed, j.sourceCodec + ": bitrate or decoded picture quality failed: " +
      JSON.stringify({ ssim: j.validation.ssim, ...j.validation.quality }));
  }
}
