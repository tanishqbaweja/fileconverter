// Production headless adapter. Native tools only make a source and read/hash
// finished files. In particular, no M4V file is produced by the validator.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { open, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { inspectStressHostMemory } from "./host-memory-preflight.mjs";
import { settleTree } from "./protected-mkv-mov.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";
import { selectOwnedLocalBrowserFile } from "./select-owned-local-browser-file.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./cancel-browser-conversion-before-cleanup.mjs";
import { bindLargeAudioOutputValidationBacking, assertOpfsOutputValidationBackingUnchanged } from "./opfs-output-validation-backing.mjs";

const output = "within-test-mobile.m4v";
const MiB = 1048576;

export async function native(runtime, program, args) {
  const { stdout } = await promisify(execFile)(program, ["-v", "error", ...args], {
    env: runtime.env, cwd: runtime.directory, windowsHide: true, timeout: 120000, maxBuffer: 65536,
  });
  return stdout.trim();
}
export async function digest(file, start = 0) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file, { start })) hash.update(chunk);
  return hash.digest("hex");
}
async function prefix(file, length) {
  const handle = await open(file, "r");
  try {
    const bytes = Buffer.alloc(length);
    assert.equal((await handle.read(bytes, 0, length, 0)).bytesRead, length);
    return bytes;
  } finally { await handle.close(); }
}
export async function probe(runtime, file) {
  return JSON.parse(await native(runtime, "ffprobe", ["-count_packets", "-show_entries",
    "stream=codec_name,codec_tag_string,codec_type,width,height,pix_fmt,avg_frame_rate,r_frame_rate,nb_read_packets,extradata_size,duration:format=format_name,size,duration:format_tags=major_brand",
    "-of", "json", file]));
}
export async function videoHash(runtime, file, decoded) {
  const hash = await native(runtime, "ffmpeg", ["-nostdin", "-xerror", "-threads", "1", "-i", file,
    "-map", "0:v:0", ...(decoded ? ["-fps_mode", "passthrough", "-pix_fmt", "yuv420p", "-threads", "1"] : ["-c:v", "copy"]),
    "-f", "hash", "-hash", "sha256", "-"]);
  assert.match(hash, /^SHA256=[a-f0-9]{64}$/);
  return hash.slice(7);
}

export async function prepareMobileVideo(runtime, report, mode) {
  report.sources = [];
  for (const format of mode === "control" ? ["3gp", "mp4", "mov"] : ["3gp"])
    report.sources.push(await fixture(runtime, format, mode));
  report.preLaunch = await inspectStressHostMemory();
  assert.ok(report.preLaunch.safeToStart);
}

async function fixture(runtime, container, mode) {
  const name = "within-test-mobile." + container;
  const file = path.join(runtime.directory, name);
  const [width, height, seconds] = mode === "control" ? [320, 240, 2] : [1920, 1080, 60];
  const recipe = ["-nostdin", "-n", "-f", "lavfi", "-i", "testsrc2=size=" + width + "x" + height + ":rate=24:duration=" + seconds,
    "-f", "lavfi", "-i", "sine=frequency=550:sample_rate=44100:duration=" + seconds, "-c:v", "mpeg4",
    "-bf", "0", "-threads:v", "1", "-g", "48", "-q:v", "2", "-flags:v", "+bitexact", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "96k", "-fflags", "+bitexact", "-movflags", "+faststart", "-f", container];
  await native(runtime, "ffmpeg", [...recipe, file]);
  const source = { name, container, recipe, bytes: (await stat(file)).size, probe: await probe(runtime, file) };
  const { streams, format } = source.probe;
  assert.equal(format.tags.major_brand, { "3gp": "3gp4", mp4: "isom", mov: "qt  " }[container]);
  assert.deepEqual(streams.map(s => s.codec_name), ["mpeg4", "aac"]);
  assert.equal(Number(streams[0].nb_read_packets), seconds * 24);
  assert.equal(Number(streams[0].duration), seconds);
  if (mode !== "control") assert.ok(source.bytes >= 128 * MiB);
  // Independent oracle for this deterministic source, not a general parser:
  // ffmpeg writes a four-byte descriptor length in its first visual esds.
  const first = await prefix(file, 4096);
  const size = streams[0].extradata_size;
  assert.ok(size >= 16 && size < 128);
  const tag = first.indexOf(Buffer.from([5, 128, 128, 128, size]));
  assert.ok(tag > first.indexOf("esds") && first.indexOf("esds") > 0);
  const config = first.subarray(tag + 5, tag + 5 + size);
  assert.ok(config.includes(Buffer.from([0, 0, 1, 32])));
  source.header = config.toString("hex");
  source.sha256 = await digest(file);
  source.packets = await videoHash(runtime, file, false);
  source.frames = await videoHash(runtime, file, true);
  return source;
}

async function validate(runtime, source, job, file) {
  const header = await prefix(file, source.header.length / 2);
  const v = job.validation = { header: header.toString("hex"), sha256: await digest(file) };
  assert.equal(v.header, source.header, "Output needs the exact source decoder configuration");
  v.packets = await digest(file, header.length);
  assert.equal(v.packets, source.packets, "Compressed packets changed");
  v.probe = await probe(runtime, file);
  assert.equal(v.probe.format.format_name, "m4v");
  assert.equal(v.probe.streams.length, 1);
  for (const key of ["codec_name", "width", "height", "pix_fmt", "r_frame_rate", "nb_read_packets"])
    assert.equal(v.probe.streams[0][key], source.probe.streams[0][key], key);
  v.frames = await videoHash(runtime, file, true);
  assert.equal(v.frames, source.frames, "Decoded frames changed");
}

export async function checkMobileVideo(context) {
  return checkVideoExtraction(context, { output, validate, extension:"m4v",
    expectedPlan:/first video stream is copied losslessly as MPEG-4 Part 2/i });
}

export async function checkVideoExtraction({ runtime, page, profile, report, samples, drain, baseURL, mobile },
  { output: fixedOutput, validate, extension, expectedPlan }) {
  const state = () => page.evaluate(() => window.__WITHIN_TEST__.getState());
  const ready = () => page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready");
  await ready();
  report.loaded = await settleTree(drain, samples);
  report.jobs = [];
  const actions = mobile === "control" ? report.sources.map(()=>"save") :
    mobile !== "recovery" ? ["save", "save", "save"] :
    ["fresh", "cancel", "save", "reject", "save"];
  for (const [index, action] of actions.entries()) {
    const source = report.sources[mobile === "control" ? index : 0];
    const output = fixedOutput ?? source.name.replace(/\.mp4$/, ".ivf");
    const file = path.join(runtime.directory, source.name);
    const id = source.container + "-to-" + extension;
    if (action === "reject" || actions[index - 1] === "reject")
      await page.goto(baseURL + "/?test=1&directory=1" + (action === "reject" ? "&fault=write" : ""));
    await ready();
    const job = { action, profileId: id };
    report.jobs.push(job);
    await page.getByTestId("file-input").evaluate(el => { el.value = ""; });
    job.selection = await selectOwnedLocalBrowserFile(page, file, runtime.directory);
    await page.waitForFunction(() => window.__WITHIN_TEST__.getState().jobState === "idle");
    await page.getByTestId("format-select").selectOption(id);
    const plan = page.getByTestId("media-conversion-plan");
    await plan.getByText(expectedPlan).first().waitFor({ state: "attached", timeout: 7000 });
    job.plan = await plan.innerText();
    assert.match(job.plan, /AAC/);
    assert.match(job.plan, /exclude/i);
    assert.equal((await state()).selectedProfileId, id);
    assert.ok(await page.getByTestId("convert-button").isEnabled());
    await drain();
    job.start = Date.now();
    try {
      await page.getByTestId("convert-button").click({ timeout: 10000 });
      if (action === "cancel") {
        const saved = await page.waitForFunction(() => {
          const s = window.__WITHIN_TEST__.getState();
          const bytes = (s.metrics?.outputBytes ?? 0) - (s.metrics?.queuedBytes ?? 0);
          return s.jobState === "running" && bytes >= 1048576 ? bytes : null;
        }, undefined, { timeout: 10000 });
        try { job.acknowledged = await saved.jsonValue(); }
        finally { await saved.dispose(); }
        await page.getByRole("button", { name: "Cancel safely", exact: true }).click({ timeout: 5000 });
      }
      await page.waitForFunction(() => ["complete", "error", "cancelled"].includes(window.__WITHIN_TEST__.getState().jobState),
        undefined, { timeout: 90000, polling: 100 });
      const final = await state();
      job.end = Date.now();
      job.state = final.jobState;
      job.error = final.error;
      if (extension==="ivf") job.warnings = final.warnings;
      const m = job.metrics = final.metrics;
      await drain();
      assert.deepEqual([m.queuedBytes, m.pendingOperations], [0, 0]);
      if (action === "cancel" || action === "reject") {
        assert.equal(job.state, action === "cancel" ? "cancelled" : "error");
        if (action === "cancel") assert.ok(job.acknowledged >= MiB);
        else assert.match(job.error, /destination rejected a bounded write/i);
        job.emptyOrAbsent = await page.evaluate(async expected => {
          for await (const [entry, handle] of (await navigator.storage.getDirectory()).entries())
            if (entry !== expected || handle.kind !== "file" || (await handle.getFile()).size !== 0) return false;
          return true;
        }, output);
        assert.ok(job.emptyOrAbsent);
        continue;
      }
      assert.equal(job.state, "complete", final.error ?? "Browser save failed");
      report.conversions++;
      assert.deepEqual(final.batchOutputNames, [output]);
      assert.equal(final.opfsName, null);
      assert.equal(m.peakPendingOperations, 1);
      const reader = m.audioInputTransport, life = m.mkvInputLifecycle;
      assert.deepEqual([reader.strategy, reader.explicitBufferAllocations, reader.explicitAllocatedBufferBytes,
        reader.peakInFlight, reader.inFlight], ["persistent-byob", 1, 262144, 1, 0]);
      assert.ok(life.opened && life.opened === life.released && !life.releaseFailures);
      for (const key of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"])
        assert.ok(m[key] > 0 && m[key] <= MiB, key);
      const binding = await bindLargeAudioOutputValidationBacking(page, profile, output, m.outputBytes);
      job.binding = binding.proof;
      try {
        await validate(runtime, source, job, binding.file);
        if (mobile !== "control") assert.deepEqual(job.validation, report.jobs[0].validation);
      } finally { await assertOpfsOutputValidationBackingUnchanged(binding); }
    } finally {
      job.cleanup = await cancelBrowserConversionBeforeCleanup(page);
      job.outputRemoved = await page.evaluate(async expected => {
        const directory = await navigator.storage.getDirectory();
        for await (const [entry, handle] of directory.entries()) {
          if (handle.kind !== "file" || entry !== expected) throw new Error("Unexpected storage entry: " + entry);
          await directory.removeEntry(entry);
        }
        return (await directory.entries().next()).done;
      }, output);
      assert.ok(job.outputRemoved);
      job.after = await settleTree(drain, samples);
      job.cleanupAboveIdleMiB = (job.after.privateBytes - report.loaded.privateBytes) / MiB;
      if (job.end) {
        job.memory = summarizeProtectedWindow(samples, { start: job.start, end: job.end }, report.blank.privateBytes);
        assert.equal(job.memory.unavailableSamples, 0);
      }
      assert.ok(job.cleanupAboveIdleMiB <= 96);
      assert.deepEqual(report.forbiddenRequests, []);
      assert.deepEqual(report.pageErrors, []);
      assert.equal(await digest(file), source.sha256);
    }
  }
  assert.equal(report.conversions, mobile === "control" && extension === "ivf" ? 2 : 3);
}
