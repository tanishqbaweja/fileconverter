import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, openAsBlob } from "node:fs";
import { copyFile, rm, statfs } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { inspectMediaSource } from "../../lib/media-source-inspection.ts";
import { conversionProfiles, isPublishedProfile } from "../../lib/capability-registry.ts";
import { settleTree } from "./protected-mkv-mov.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./cancel-browser-conversion-before-cleanup.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";
import { clock24 } from "./avc-fixture-clock.mjs";
import { checkWebmPictures, checkWebmTimeline } from "./avc-webm-validation.mjs";
import { avcWebmQuery } from "./stage-avc-webm.mjs";
import { readAvcWebm, verifyAvcWebmJob } from "./avc-webm-evidence.mjs";
import { selectOwnedLocalBrowserFile } from "./select-owned-local-browser-file.mjs";
import { bindOpfsOutputValidationBacking, bindLargeAudioOutputValidationBacking, assertOpfsOutputValidationBackingUnchanged } from "./opfs-output-validation-backing.mjs";

const definitions = [
  ["h264", "h264-video-source.h264", "h264-to-mp4", "h264", "mp4"],
  ["m2v", "mpeg2-video-source.m2v", "m2v-to-mpeg-ts", "mpeg2video", "mpegts"],
  ["m4v", "mpeg4-video-source.m4v", "m4v-to-mp4", "mpeg4", "mp4"],
  ["hevc", "within-test-synthetic-hevc-aac.mkv", "hevc-to-webm", "hevc", "webm"],
];
const run = async (runtime, app, args) => (await promisify(execFile)("C:/ffmpeg/bin/" + app + ".exe", ["-v", "error", ...args], {
  env: runtime.env, cwd: runtime.directory, windowsHide: true, maxBuffer: 65536, timeout: 60000,
})).stdout;
async function digest(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file, { highWaterMark: 65536 })) hash.update(chunk);
  return hash.digest("hex");
}
async function probe(runtime, file) {
  const p = JSON.parse(await run(runtime, "ffprobe", ["-count_frames", "-show_entries",
    "stream=codec_type,codec_name,width,height,nb_read_frames,avg_frame_rate,r_frame_rate,time_base,duration_ts:format=format_name,size,duration", "-of", "json", file]));
  assert.equal(p.streams.length, 1);
  assert.equal(p.streams[0].codec_type, "video");
  assert.ok(Number(p.streams[0].nb_read_frames) > 0);
  return { ...p.format, ...p.streams[0] };
}
const decode = async (runtime, file) => {
  const result = await run(runtime, "ffmpeg", ["-nostdin", "-xerror", "-threads", "1", "-i", file,
    "-map", "0:v:0", "-fps_mode", "passthrough", "-threads", "1", "-f", "hash", "-hash", "sha256", "-"]);
  assert.match(result.trim(), /^SHA256=[a-f0-9]{64}$/);
  return result.trim().slice(7);
};

// Reproduce just the two intermediates in the archived H.264 generation
// path. Both live in this invocation's owned runtime, never shared fixtures.
async function avcStress(root, runtime, file) {
  const space = await statfs(runtime.directory);
  assert.ok(space.bavail * space.bsize >= 2 * 1024 ** 3);
  const seed = path.join(root, "fixtures/media/mobile-video-source.3gp");
  assert.equal(await digest(seed), "539481414789229431ef9054d16c4da74fea6164b9bb86d6e9297a0cfc48eee7");
  const first = path.join(runtime.directory, "seed.3gp"), second = path.join(runtime.directory, "seed.mp4");
  try {
    await run(runtime, "ffmpeg", ["-nostdin", "-n", "-stream_loop", "-1", "-i", seed, "-t", "65",
      "-map", "0:v:0", "-map", "0:a:0", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
      "-vf", "scale=1282:536,setsar=1", "-b:v", "18M", "-minrate", "18M", "-maxrate", "18M", "-bufsize", "36M",
      "-x264-params", "nal-hrd=cbr:force-cfr=1", "-c:a", "copy", "-map_metadata", "0", "-fflags", "+bitexact", "-f", "3gp", first]);
    await run(runtime, "ffmpeg", ["-nostdin", "-n", "-i", first, "-map", "0:v:0", "-map", "0:a:0", "-c", "copy",
      "-map_metadata", "0", "-fflags", "+bitexact", "-f", "mp4", second]);
    await run(runtime, "ffmpeg", ["-nostdin", "-n", "-i", second, "-map", "0:v:0", "-c:v", "copy",
      "-bsf:v", "h264_mp4toannexb", "-fflags", "+bitexact", "-f", "h264", file]);
  } finally {
    for (const scratch of [first, second]) await rm(scratch, { force: true });
  }
  assert.equal(await digest(file), "c6486a12dd936ad67be7336aa3f2304f80cf619aa71d9a08643881397399b283");
}

export async function prepareElementaryVideo(root, runtime, h264Only = false, stress = false) {
  const inputs = [];
  for (const [format, name, profileId, codec, container] of definitions) {
    if (h264Only && format !== "h264") continue;
    assert.ok(conversionProfiles.some(p => p.id === profileId && isPublishedProfile(p)));
    const source = path.join(root, "fixtures/media", name);
    const filename = "within-test-raw-" + format + "." + format;
    const file = path.join(runtime.directory, filename);
    if (format === "hevc") {
      // Generate a deterministic raw input from the repository's synthetic
      // HEVC seed. No native tool ever writes the requested browser output.
      await run(runtime, "ffmpeg", ["-nostdin", "-n", "-i", source, "-map", "0:v:0",
        "-c:v", "copy", "-bsf:v", "hevc_mp4toannexb", "-f", "hevc", file]);
    } else if (stress) await avcStress(root, runtime, file);
    else await copyFile(source, file);
    const expected = await probe(runtime, file);
    const preview = await inspectMediaSource(await openAsBlob(file), format);
    assert.equal(expected.codec_name, codec);
    assert.deepEqual([preview.width, preview.height], [expected.width, expected.height]);
    assert.equal(preview.inspectedBytes, 65536);
    assert.equal(preview.durationSeconds, null);
    if (format === "h264") {
      assert.equal(preview.streams[0].avcCopyFrameRate, 24);
      if (preview.frameRate !== null) assert.equal(preview.frameRate, 24);
      if (stress) assert.deepEqual([Number(expected.size), Number(expected.nb_read_frames)], [145801019, 1560]);
    } else if (preview.frameRate !== null) {
      const [num, den] = expected.r_frame_rate.split("/").map(Number);
      assert.equal(preview.frameRate, num / den);
    }
    const clock = format === "h264" ? await clock24(runtime, file, expected, true) : undefined;
    inputs.push({ filename, profileId, container, format, preview, expected, clock,
      sha256: await digest(file), decodedSha256: await decode(runtime, file) });
  }
  return inputs;
}

async function validate(runtime, file, input, metrics, job) {
  const output = await probe(runtime, file);
  assert.ok(output.format_name.split(",").includes(input.container));
  assert.equal(Number(output.size), metrics.outputBytes);
  const sha256 = await digest(file);
  assert.notEqual(sha256, input.sha256);
  const decodedSha256 = await decode(runtime, file);
  if (input.variant) {
    const v = job.validation = { output, sha256, decodedSha256 };
    assert.notEqual(decodedSha256, input.decodedSha256);
    v.clock = await checkWebmTimeline(runtime, file, output, input, input.variant);
    v.pictures = await checkWebmPictures(runtime, file, output, input, v.clock);
    return v;
  }
  assert.equal(output.nb_read_frames, input.expected.nb_read_frames);
  if (input.format === "hevc") {
    assert.deepEqual([output.codec_name, output.width, output.height, output.r_frame_rate], ["vp8", 640, 360, "25/1"]);
    assert.notEqual(decodedSha256, input.decodedSha256);
  } else {
    for (const key of ["width", "height", "codec_name"]) assert.equal(output[key], input.expected[key]);
    assert.equal(decodedSha256, input.decodedSha256, "Decoded pixels must be identical after stream copy");
  }
  const clock = input.clock ? await clock24(runtime, file, output, false) : undefined;
  if (clock) assert.equal(clock.packets, input.clock.packets);
  return { output, sha256, decodedSha256, clock };
}

async function referenceWebmSave(report) {
  const [file, hash] = report.avcWebm === "vp8-recovery" ?
    ["evidence/2026-12-20T23-13-10-960Z-avc-webm-vp8-stress.json", "a49d8288afc6858148f01f6fa708df3aa8676271119ba758394964c872bdd3c4"] :
    ["evidence/2026-12-20T22-53-51-790Z-avc-webm-vp9-stress.json", "a8ce8bbb02a04cff9ff065c1b536f93e26a3acff0ea9533295352cce8459fd07"];
  const { report: prior, samples } = await readAvcWebm(file, hash);
  assert.deepEqual([prior.failures, prior.jobs.length], [[], 3]);
  // Historical qualification used the same binary under a different URL.
  // Compare actual engine, source and decoder proof, not the changed UI.
  for (const key of ["sha256", "decodedSha256", "clock", "expected"])
    assert.deepEqual(report.inputs[0][key], prior.inputs[0][key]);
  for (const key of ["wrapper", "files", "links", "config"])
    assert.deepEqual(report.staged.build[key], prior.staged.build[key]);
  assert.deepEqual(report.browser, prior.browser);
  assert.notEqual(report.browserBirth.createdAt, prior.browserBirth.createdAt);
  assert.equal(report.sourcePins["scripts/lib/avc-webm-validation.mjs"], prior.sourcePins["scripts/lib/avc-webm-validation.mjs"]);
  for (let i = 0; i < 3; i++) {
    verifyAvcWebmJob(prior, samples, i);
    assert.deepEqual(prior.jobs[i].validation, prior.jobs[0].validation);
  }
  report.webmReference = { file, hash };
  return prior.jobs[0].validation;
}

export async function checkElementaryVideo({ runtime, page, profile, report, samples, drain, baseURL, offline }) {
  report.loaded = await settleTree(drain, samples);
  report.jobs = [];
  const webm = report.avcWebm;
  const repeated = webm?.endsWith("-stress");
  const recovery = webm?.endsWith("-recovery");
  const reference = recovery ? await referenceWebmSave(report) : null;
  const variants = offline ? ["default", "default"] : webm === "matrix" ? ["default", "caps"] : [webm];
  const cases = webm ? variants.flatMap(mode =>
    (recovery || repeated ? Array(recovery ? 4 : 3).fill(mode.slice(0, 3)) : ["vp8", "vp9"]).map(codec => ({
      ...report.inputs[0], profileId: codec === "vp9" ? "h264-to-webm-vp9" : "h264-to-webm", container: "webm",
      variant: { codec, cap: mode === "caps" ? (codec === "vp8" ? 15 : 30) : 0, quality: mode === "caps" ? "higher" : "automatic" },
    }))) : report.inputs;
  const actions = offline ? ["online", "online", "offline", "offline"] : recovery ? ["cancel", "save", "reject", "save"] : report.avcRejectOnly ? ["reject", "save"] :
    report.avcRecovery ? ["fresh", "cancel", "save", "reject", "save"] :
    Array(report.avcStress ? 3 : cases.length).fill("save");
  for (const [index, action] of actions.entries()) {
    if (offline && index === 2) await offline.disconnect();
    const input = cases[report.avcStress ? 0 : index];
    if (action === "reject" || actions[index - 1] === "reject") {
      await page.goto(baseURL + (recovery ? avcWebmQuery : "/?test=1&directory=1") + (action === "reject" ? "&fault=write" : ""));
      await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready");
    }
    const file = path.join(runtime.directory, input.filename);
    const job = { profileId: input.profileId, action, variant: input.variant };
    report.jobs.push(job);
    if ((report.avcStress || webm) && report.jobs.length > 1) {
      await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready");
      await page.getByTestId("file-input").evaluate(el => { el.value = ""; });
    }
    job.selection = await selectOwnedLocalBrowserFile(page, file, runtime.directory, offline?.picker);
    if (action === "offline") await offline.checkPhase(input.variant.codec + " selected");
    if (report.avcStress || webm) await page.waitForFunction(() => window.__WITHIN_TEST__.getState().jobState === "idle");
    const panel = page.getByTestId("source-inspection");
    if (!await panel.evaluate(el => el.open)) await panel.locator("summary").click();
    await page.getByTestId("media-inspection-status").getByText(input.preview.notes[0], { exact: true }).waitFor();
    const preview = input.preview;
    const text = await panel.innerText();
    for (const item of [preview.codec, preview.container, preview.metadataSignals[0], ...preview.notes,
      preview.width + "×" + preview.height, "65,536 bytes (max 65,536)"]) assert.ok(text.includes(item), item);
    const fps = await panel.locator("dt").filter({ hasText: /^Frame rate$/ }).locator("..").locator("dd").innerText();
    assert.equal(fps, preview.frameRate === null ? "Unavailable" : preview.frameRate.toFixed(2) + " fps");
    await page.getByTestId("format-select").selectOption(input.profileId);
    if (input.variant?.cap) {
      await page.getByTestId("video-frame-rate-select").selectOption(String(input.variant.cap));
      await page.getByTestId("video-quality-select").selectOption(input.variant.quality);
    }
    const state = () => page.evaluate(() => window.__WITHIN_TEST__.getState());
    assert.equal((await state()).selectedProfileId, input.profileId);
    const plan = page.getByTestId("media-conversion-plan");
    await plan.waitFor({ state: "visible" });
    job.plan = await plan.innerText();
    if (input.clock) assert.match(job.plan, /constant 24 fps/);
    assert.ok(job.plan.includes(preview.codec) && job.plan.includes("Timestamps are reconstructed"));
    assert.match(job.plan, webm ? new RegExp("encoded as " + input.variant.codec, "i") :
      input.format === "hevc" ? /encoded as VP8.*reconstructed 25 fps/ : /copied/i);
    assert.ok(await page.getByTestId("convert-button").isEnabled());
    job.inspectionVerified = true;
    if (action === "offline") await offline.checkPhase(input.variant.codec + " ready");
    await drain();
    job.start = Date.now();
    try {
      await page.getByTestId("convert-button").click({ timeout: 10000 });
      if (action === "cancel") {
        const saved = await page.waitForFunction(() => {
          const state = window.__WITHIN_TEST__.getState();
          const bytes = (state.metrics?.outputBytes ?? 0) - (state.metrics?.queuedBytes ?? 0);
          return state.jobState === "running" && bytes >= 1048576 ? bytes : null;
        }, undefined, { timeout: 10000 });
        try { job.acknowledged = await saved.jsonValue(); }
        finally { await saved.dispose(); }
        await page.getByRole("button", { name: "Cancel safely", exact: true }).click({ timeout: 5000 });
      }
      let final;
      do {
        await delay(300);
        final = await state();
        job.state = final.jobState;
        if (["complete", "error", "cancelled"].includes(job.state)) job.end = Date.now();
        const prior = samples.length;
        await drain();
        for (const row of samples.slice(prior)) {
          if (row.privateBytes === null || Date.parse(row.timestamp) < job.start ||
              Date.parse(row.timestamp) > (job.end ?? Infinity)) continue;
          assert.ok(row.privateBytes - report.blank.privateBytes <= 250 * 1048576, "Full Chrome tree exceeded 250 MiB");
        }
        assert.deepEqual(report.forbiddenRequests, []);
        assert.ok(Date.now() - job.start < 90000);
      } while (!job.end);
      if (action === "offline") await offline.checkPhase(input.variant.codec + " terminal");
      const m = job.metrics = final.metrics;
      if (action === "cancel" || action === "reject") {
        job.error = final.error;
        assert.equal(job.state, action === "cancel" ? "cancelled" : "error", final.error ?? "Expected interruption");
        if (action === "cancel") assert.ok(job.acknowledged >= 1048576);
        else assert.match(job.error, /destination rejected a bounded write/i);
        assert.deepEqual([m.queuedBytes, m.pendingOperations], [0, 0]);
        job.emptyOrAbsent = await page.evaluate(async expected => {
          for await (const [name, entry] of (await navigator.storage.getDirectory()).entries())
            if (name !== expected || entry.kind !== "file" || (await entry.getFile()).size !== 0) return false;
          return true;
        }, recovery ? "within-test-raw-h264.webm" : "within-test-raw-h264.mp4");
        assert.ok(job.emptyOrAbsent);
        continue;
      }
      assert.equal(job.state, "complete", final.error ?? "Expected a completed conversion");
      report.conversions++;
      assert.equal(final.batchOutputNames.length, 1);
      assert.equal(final.opfsName, null);
      // Same bounded physical identity proof as the large MOV/3GP checks.
      // Match the archived byte count before using the larger extent.
      if (report.avcStress) {
        assert.equal(final.batchOutputNames[0], "within-test-raw-h264.mp4");
        assert.equal(m.outputBytes, 145812361);
      }
      const bind = report.avcStress ? bindLargeAudioOutputValidationBacking : bindOpfsOutputValidationBacking;
      const binding = await bind(page, profile, final.batchOutputNames[0], m.outputBytes);
      job.binding = binding.proof;
      try {
        job.validation = await validate(runtime, binding.file, input, m, job);
        if (webm) {
          if (reference) assert.deepEqual(job.validation, reference);
          if (action === "offline") assert.deepEqual(job.validation, report.jobs[index - 2].validation);
          assert.equal(m.activeWorkerCount, 2);
          assert.ok(m.sharedArrayBufferBytes > 0 && m.sharedArrayBufferBytes < 1048576);
          if (input.variant.codec === "vp8") {
            const t = m.audioInputTransport, life = m.mkvInputLifecycle;
            assert.deepEqual([t.strategy, t.explicitBufferAllocations, t.explicitAllocatedBufferBytes],
              ["persistent-byob", 1, 262144]);
            assert.deepEqual([t.peakInFlight, t.inFlight], [1, 0]);
            assert.ok(life.opened && life.opened === life.released && !life.releaseFailures);
          }
          for (const ext of ["mjs", "wasm"])
            assert.ok(report.engineRequests.includes("/engines/avc-webm/within-avc-webm-solo." + ext));
          assert.ok(m.peakWasmMemoryBytes > 0 && m.peakWasmMemoryBytes <= 96 * 1048576);
        }
        if (report.avcStress || repeated) assert.deepEqual(job.validation, report.jobs.find(item => item.state === "complete").validation);
        if (report.avcRecovery)
          assert.equal(job.validation.sha256, "10bd254d7c42995bd7e0a02bd1926a41984d8a4f92683a2a6615654b10036445");
        for (const field of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"])
          assert.ok(m[field] > 0 && m[field] <= (input.clock ? 262144 : 1048576), field);
        assert.deepEqual([m.peakPendingOperations, m.pendingOperations, m.queuedBytes], [1, 0, 0]);
      } finally { await assertOpfsOutputValidationBackingUnchanged(binding); }
    } finally {
      job.cleanup = await cancelBrowserConversionBeforeCleanup(page);
      job.outputRemoved = await page.evaluate(async () => {
        const directory = await navigator.storage.getDirectory();
        for await (const [name, handle] of directory.entries()) {
          if (handle.kind !== "file" || !name.startsWith("within-test-raw-")) throw new Error("Unexpected storage entry");
          await directory.removeEntry(name);
        }
        return (await directory.entries().next()).done;
      });
      assert.ok(job.outputRemoved);
      job.after = await settleTree(drain, samples);
      if (job.end) job.memory = summarizeProtectedWindow(samples, { start: job.start, end: job.end }, report.blank.privateBytes);
      job.cleanupAboveIdleMiB = (job.after.privateBytes - report.loaded.privateBytes) / 1048576;
      assert.ok(job.cleanupAboveIdleMiB <= 96);
      if ((report.avcStress || webm) && job.memory) assert.equal(job.memory.unavailableSamples, 0);
      assert.equal(await digest(file), input.sha256);
    }
  }
  if (report.avcStress) assert.equal(report.conversions, report.avcRejectOnly ? 1 : 3);
  if (recovery) assert.equal(report.conversions, 2);
}
