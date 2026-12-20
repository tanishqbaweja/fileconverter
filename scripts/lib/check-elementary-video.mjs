import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, openAsBlob } from "node:fs";
import { copyFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { inspectMediaSource } from "../../lib/media-source-inspection.ts";
import { conversionProfiles, isPublishedProfile } from "../../lib/capability-registry.ts";
import { settleTree } from "./protected-mkv-mov.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./cancel-browser-conversion-before-cleanup.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";
import { selectOwnedLocalBrowserFile } from "./select-owned-local-browser-file.mjs";
import { bindOpfsOutputValidationBacking, assertOpfsOutputValidationBackingUnchanged } from "./opfs-output-validation-backing.mjs";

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
    "stream=codec_type,codec_name,width,height,nb_read_frames,avg_frame_rate,r_frame_rate:format=format_name,size", "-of", "json", file]));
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

export async function prepareElementaryVideo(root, runtime) {
  const inputs = [];
  for (const [format, name, profileId, codec, container] of definitions) {
    assert.ok(conversionProfiles.some(p => p.id === profileId && isPublishedProfile(p)));
    const source = path.join(root, "fixtures/media", name);
    const filename = "within-test-raw-" + format + "." + format;
    const file = path.join(runtime.directory, filename);
    if (format === "hevc") {
      // Generate a deterministic raw input from the repository's synthetic
      // HEVC seed. No native tool ever writes the requested browser output.
      await run(runtime, "ffmpeg", ["-nostdin", "-n", "-i", source, "-map", "0:v:0",
        "-c:v", "copy", "-bsf:v", "hevc_mp4toannexb", "-f", "hevc", file]);
    } else await copyFile(source, file);
    const expected = await probe(runtime, file);
    const preview = await inspectMediaSource(await openAsBlob(file), format);
    assert.equal(expected.codec_name, codec);
    assert.deepEqual([preview.width, preview.height], [expected.width, expected.height]);
    assert.equal(preview.inspectedBytes, 65536);
    assert.equal(preview.durationSeconds, null);
    if (preview.frameRate !== null) {
      const [num, den] = expected.r_frame_rate.split("/").map(Number);
      assert.equal(preview.frameRate, num / den);
    }
    inputs.push({ filename, profileId, container, format, preview, expected,
      sha256: await digest(file), decodedSha256: await decode(runtime, file) });
  }
  return inputs;
}

async function validate(runtime, file, input, metrics) {
  const output = await probe(runtime, file);
  assert.ok(output.format_name.split(",").includes(input.container));
  assert.equal(Number(output.size), metrics.outputBytes);
  const sha256 = await digest(file);
  assert.notEqual(sha256, input.sha256);
  const decodedSha256 = await decode(runtime, file);
  assert.equal(output.nb_read_frames, input.expected.nb_read_frames);
  if (input.format === "hevc") {
    assert.deepEqual([output.codec_name, output.width, output.height, output.r_frame_rate], ["vp8", 640, 360, "25/1"]);
    assert.notEqual(decodedSha256, input.decodedSha256);
  } else {
    for (const key of ["width", "height", "codec_name"]) assert.equal(output[key], input.expected[key]);
    assert.equal(decodedSha256, input.decodedSha256, "Decoded pixels must be identical after stream copy");
  }
  return { output, sha256, decodedSha256 };
}

export async function checkElementaryVideo({ runtime, page, profile, report, samples, drain }) {
  report.loaded = await settleTree(drain, samples);
  report.jobs = [];
  for (const input of report.inputs) {
    const file = path.join(runtime.directory, input.filename);
    const job = { profileId: input.profileId };
    report.jobs.push(job);
    job.selection = await selectOwnedLocalBrowserFile(page, file, runtime.directory);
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
    const state = () => page.evaluate(() => window.__WITHIN_TEST__.getState());
    assert.equal((await state()).selectedProfileId, input.profileId);
    const plan = page.getByTestId("media-conversion-plan");
    await plan.waitFor({ state: "visible" });
    job.plan = await plan.innerText();
    assert.ok(job.plan.includes(preview.codec) && job.plan.includes("Timestamps are reconstructed"));
    assert.match(job.plan, input.format === "hevc" ? /encoded as VP8.*reconstructed 25 fps/ : /copied/i);
    assert.ok(await page.getByTestId("convert-button").isEnabled());
    job.inspectionVerified = true;
    await drain();
    job.start = Date.now();
    report.conversions++;
    try {
      await page.getByTestId("convert-button").click({ timeout: 10000 });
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
      const m = job.metrics = final.metrics;
      assert.equal(job.state, "complete", final.error ?? "Expected a completed conversion");
      assert.equal(final.batchOutputNames.length, 1);
      assert.equal(final.opfsName, null);
      const binding = await bindOpfsOutputValidationBacking(page, profile, final.batchOutputNames[0], m.outputBytes);
      job.binding = binding.proof;
      try {
        job.validation = await validate(runtime, binding.file, input, m);
        for (const field of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"])
          assert.ok(m[field] > 0 && m[field] <= 1048576, field);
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
    }
    assert.equal(await digest(file), input.sha256);
  }
}
