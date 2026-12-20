import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, open } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { settleTree } from "./protected-mkv-mov.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./cancel-browser-conversion-before-cleanup.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";
import { selectOwnedLocalBrowserFiles } from "./select-owned-local-browser-file.mjs";
import { bindMediaBatchOutput, assertOpfsOutputValidationBackingUnchanged } from "./opfs-output-validation-backing.mjs";
import { readMkvMp4TimelineBoxes } from "./mkv-mp4-timeline-boxes.mjs";

const run = async (runtime, app, args) => (await promisify(execFile)("C:/ffmpeg/bin/" + app + ".exe", ["-v", "error", ...args], {
  env: runtime.env, cwd: runtime.directory, windowsHide: true, maxBuffer: 65536, timeout: 60000,
})).stdout;

async function describe(runtime, file, source) {
  const data = JSON.parse(await run(runtime, "ffprobe", ["-count_packets", "-show_entries",
    "stream=codec_type,codec_name,width,height,sample_rate,channels,nb_read_packets,r_frame_rate:format=format_name,duration,size",
    "-of", "json", file]));
  const hashes = await run(runtime, "ffmpeg", ["-nostdin", "-xerror", "-threads", "1", "-i", file,
    "-map", "0:v:0", "-map", "0:a:0", "-fps_mode", "passthrough", "-threads", "1", "-f", "streamhash", "-hash", "sha256", "-"]);
  const decoded = hashes.trim().split(/\r?\n/);
  assert.match(decoded[0], /^0,v,SHA256=[0-9a-f]{64}$/);
  assert.match(decoded[1], /^1,a,SHA256=[0-9a-f]{64}$/);
  const streams = data.streams.map(stream => {
    const fields = { ...stream };
    delete fields.side_data_list;
    return fields;
  });
  assert.equal(streams.length, 2);
  const args = ["-nostdin", "-xerror", "-i", file, "-map", "0:a:0"];
  const hash = async extra => {
    const value = await run(runtime, "ffmpeg", [...args, ...extra, "-f", "hash", "-hash", "sha256", "-"]);
    assert.match(value.trim(), /^SHA256=[0-9a-f]{64}$/);
    return value.trim().slice(7);
  };
  const first = JSON.parse(await run(runtime, "ffprobe", ["-select_streams", "a:0", "-show_packets", "-read_intervals", "%+#1",
    "-show_entries", "packet=pts_time:packet_side_data=side_data_type,skip_samples", "-of", "json", file])).packets[0];
  const skipSamples = first.side_data_list?.find(s => s.side_data_type === "Skip Samples")?.skip_samples ?? 0;
  const accessUnits = await hash(["-c:a", "copy", ...(source ? ["-bsf:a", "aac_adtstoasc"] : [])]);
  // Diagnostics only: compare the PCM after the *source-declared* trim.
  // Never modify the saved file, search for an offset or waive exact equality.
  const trimmed = source ? await hash(["-af", "atrim=start_sample=" + source.skipSamples, "-c:a", "pcm_s16le"]) : null;
  return { streams, decoded, skipSamples, accessUnits, trimmed, ...data.format };
}

export async function prepareMediaBatch(root, runtime, { hevcOnly = false } = {}) {
  const inputs = [];
  for (const [fixture, codec] of [["remux-source.mkv", "h264"], ["within-test-synthetic-hevc-aac.mkv", "hevc"]]) {
    if (hevcOnly && codec !== "hevc") continue;
    const name = "within-test-batch-" + codec + ".mkv";
    const file = path.join(runtime.directory, name);
    await copyFile(path.join(root, "fixtures/media", fixture), file);
    const facts = await describe(runtime, file);
    assert.deepEqual(facts.streams.map(s => s.codec_name), [codec, "aac"]);
    inputs.push({ name, facts });
  }
  return inputs;
}

async function inventory(page, extension = "ts") {
  return page.evaluate(async ext => {
    const dir = await navigator.storage.getDirectory(), sizes = {};
    for await (const [name, handle] of dir.entries()) {
      if (!["within-test-batch-h264." + ext, "within-test-batch-hevc." + ext].includes(name) || handle.kind !== "file")
        throw new Error("Unexpected batch file");
      sizes[name] = (await handle.getFile()).size;
    }
    return sizes;
  }, extension);
}

async function confirmPlan(page, selection, m4a) {
  const select = page.getByTestId("format-select"), convert = page.getByTestId("convert-button");
  await select.selectOption("mkv-to-h264");
  const blocked = page.getByTestId("media-batch-blocked");
  await blocked.waitFor({ timeout: 15000 });
  assert.match(await blocked.innerText(), /1 of 2 files incompatible.*file 2/);
  const review = page.getByTestId("media-batch-review");
  assert.equal(await review.inputValue(), "1");
  const video = page.getByTestId("media-plan-stream-0");
  assert.match(await video.innerText(), /Reject.*HEVC/is);
  await review.selectOption("0");
  assert.match(await video.innerText(), /Copy.*H\.264/is);
  assert.ok(await convert.isDisabled(), "Reviewing a good file must not clear a later block");
  assert.deepEqual(await inventory(page), {});
  selection.reviewDoesNotBypassBlock = true;
  await select.selectOption("mkv-to-m4a");
  assert.match(await page.getByTestId("media-batch-plan").innerText(), /2 with excluded streams/);
  selection.exclusionsDisclosed = true;
  if (m4a) {
    for (const index of ["0", "1"]) {
      await review.selectOption(index);
      assert.match(await video.innerText(), /Exclude/i);
      assert.match(await page.getByTestId("media-plan-stream-1").innerText(), /Copy.*AAC/is);
    }
    selection.aacCopyPlans = 2;
    return;
  }
  await select.selectOption("mkv-to-mpeg-ts");
  await blocked.waitFor({ state: "detached" });
  assert.match(await page.getByTestId("media-batch-plan").innerText(), /2 with audio trim changes/);
  assert.match(await page.locator(".route-panel").innerText(), /audio trim changes/i);
  for (const index of ["0", "1"]) {
    await review.selectOption(index);
    assert.match(await video.innerText(), /Copy/i);
    assert.match(await page.getByTestId("media-plan-stream-1").innerText(), /Copy.*AAC/is);
    assert.match(await page.getByTestId("media-plan-presentation-1").innerText(), /skip 21\.333 ms/);
  }
  selection.trimWarnings = 2;
  selection.bothTracksCopiedInBothPlans = true;
}

async function inspectM4a(runtime, file) {
  const info = JSON.parse(await run(runtime, "ffprobe", ["-count_packets", "-show_entries",
    "stream=codec_name,sample_rate,channels,nb_read_packets:format=format_name,duration,size", "-of", "json", file]));
  const first = JSON.parse(await run(runtime, "ffprobe", ["-select_streams", "a:0", "-show_packets", "-read_intervals", "%+#1",
    "-show_entries", "packet=pts_time:packet_side_data=side_data_type,skip_samples", "-of", "json", file])).packets[0];
  const hash = async codec => {
    const result = await run(runtime, "ffmpeg", ["-nostdin", "-xerror", "-threads", "1", "-i", file,
      "-map", "0:a:0", "-c:a", codec, "-f", "hash", "-hash", "sha256", "-"]);
    assert.match(result.trim(), /^SHA256=[0-9a-f]{64}$/);
    return result.trim().slice(7);
  };
  const timeline = await readMkvMp4TimelineBoxes(file);
  const boxes = [], reader = await open(file, "r");
  let indexedFragments = 0;
  try {
    const header = Buffer.alloc(8);
    for (let pos = 0; pos < Number(info.format.size);) {
      assert.ok(boxes.length < 128);
      assert.equal((await reader.read(header, 0, 8, pos)).bytesRead, 8);
      const size = header.readUInt32BE(0);
      assert.ok(size >= 8 && pos + size <= Number(info.format.size));
      boxes.push({ pos, type: header.toString("latin1", 4), size });
      pos += size;
    }
    const trailer = boxes.at(-1);
    assert.equal(trailer.type, "mfra");
    assert.ok(trailer.size <= 131072);
    const bytes = Buffer.alloc(trailer.size);
    assert.equal((await reader.read(bytes, 0, bytes.length, trailer.pos)).bytesRead, trailer.size);
    const fragments = boxes.filter(box => box.type === "moof");
    const tfra = 8;
    assert.equal(bytes.toString("ascii", tfra + 4, tfra + 8), "tfra");
    assert.equal(bytes.readUInt32BE(tfra + 8), 0x01000000);
    assert.equal(bytes.readUInt32BE(tfra + 16), 0);
    indexedFragments = bytes.readUInt32BE(tfra + 20);
    assert.equal(indexedFragments, fragments.length);
    assert.equal(bytes.readUInt32BE(tfra), 24 + 19 * indexedFragments);
    for (let i = 0; i < indexedFragments; i++)
      assert.equal(bytes.readBigUInt64BE(tfra + 32 + 19 * i), BigInt(fragments[i].pos), "Seek index points outside the expected fragment");
  } finally { await reader.close(); }
  return { ...info, timeline, boxes, indexedFragments, firstPts: first.pts_time,
    skipSamples: first.side_data_list?.find(s => s.side_data_type === "Skip Samples")?.skip_samples ?? 0,
    accessUnits: await hash("copy"), pcm: await hash("pcm_s16le") };
}

async function validateOutputs(page, profile, runtime, names, report, extension) {
  const sizes = await inventory(page, extension);
  assert.deepEqual(Object.keys(sizes).sort(), [...names].sort());
  for (const [i, name] of names.entries()) {
    const binding = await bindMediaBatchOutput(page, profile, name, sizes[name], names.slice(i));
    try {
      const facts = extension === "m4a" ? await inspectM4a(runtime, binding.file) : await describe(runtime, binding.file, report.inputs[i].facts);
      report.outputs.push({ name, binding: binding.proof, facts });
    } finally {
      await assertOpfsOutputValidationBackingUnchanged(binding);
      await page.evaluate(async n => (await navigator.storage.getDirectory()).removeEntry(n), name);
    }
  }
  if (extension === "m4a") {
    for (const [i, { facts }] of report.outputs.entries()) {
      const source = report.inputs[i].facts;
      assert.equal(facts.streams.length, 1);
      assert.ok(facts.format.format_name.split(",").includes("m4a"));
      for (const key of ["codec_name", "sample_rate", "channels", "nb_read_packets"])
        assert.equal(facts.streams[0][key], source.streams[1][key], key);
      assert.equal(facts.accessUnits, source.accessUnits);
      assert.equal(facts.skipSamples, source.skipSamples, "M4A lost AAC trim");
      assert.equal("1,a,SHA256=" + facts.pcm, source.decoded[1]);
      assert.equal(facts.timeline.tracks[0].edits.at(-1).mediaTimeTicks, String(source.skipSamples));
    }
    return;
  }
  for (const [i, output] of report.outputs.entries()) {
    const { facts } = output;
    const source = report.inputs[i].facts;
    output.comparison = {
      videoEqual: facts.decoded[0] === source.decoded[0],
      pcmEqual: facts.decoded[1] === source.decoded[1],
      sourceTrimExplainsDifference: source.skipSamples > 0 && facts.skipSamples === 0 &&
        source.decoded[1] === "1,a,SHA256=" + facts.trimmed,
      compressedAacEqual: source.accessUnits === facts.accessUnits,
    };
  }
  for (const [i, { facts }] of report.outputs.entries()) {
    const source = report.inputs[i].facts;
    assert.equal(facts.format_name, "mpegts");
    assert.deepEqual(facts.streams, source.streams);
    assert.equal(facts.accessUnits, source.accessUnits);
    assert.equal(facts.decoded[0], source.decoded[0]);
    assert.ok(Math.abs(Number(facts.duration) - Number(source.duration)) < 0.05);
  }
  assert.ok(report.outputs.every(o => o.comparison.pcmEqual), "Decoded PCM differs; not a sample-exact batch");
}

export async function checkMediaBatch({ runtime, page, profile, report, samples, drain, baseURL }) {
  const m4a = report.profileId === "mkv-to-m4a", extension = m4a ? "m4a" : "ts";
  const paths = report.inputs.map(item => path.join(runtime.directory, item.name));
  const inspectors = report.inspectors = { created: 0, retired: 0 };
  const codecWorkers = report.codecWorkers = [];
  page.on("worker", worker => {
    if (worker.url().includes("/assets/conversion.worker-")) {
      const lifecycle = { created: Date.now(), closed: null };
      codecWorkers.push(lifecycle);
      worker.on("close", () => { lifecycle.closed = Date.now(); });
    }
    if (!worker.url().includes("media-source-inspection.worker-")) return;
    inspectors.created++;
    worker.on("close", () => inspectors.retired++);
  });
  const selectBatch = async () => selectOwnedLocalBrowserFiles(page, paths, runtime.directory);
  await page.getByTestId("file-input").waitFor();
  assert.equal(await page.evaluate(() => typeof window.__WITHIN_TEST__), "undefined");
  const selection = report.publicSelection = await selectBatch();
  const select = page.getByTestId("format-select");
  await page.getByTestId("mkv-mov-unavailable").waitFor();
  selection.initial = await select.inputValue();
  assert.equal(selection.initial, "", "Never automatically select a transport that loses a declared trim");
  assert.equal(await select.locator('option[value="mkv-to-mov"]').count(), 0);
  assert.match(await page.getByTestId("mkv-mov-unavailable").innerText(), /File 2:.*HEVC/);
  await confirmPlan(page, selection, m4a);
  assert.deepEqual(inspectors, { created: 1, retired: 1 });
  await page.goto(baseURL + "/?test=1&directory=1");
  await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready");
  assert.equal(await page.evaluate(() => crossOriginIsolated), true);
  report.loaded = await settleTree(drain, samples);
  report.directorySelection = await selectBatch();
  await confirmPlan(page, report.directorySelection, m4a);
  const convert = page.getByTestId("convert-button");
  assert.ok(await convert.isEnabled());
  const names = report.inputs.map(i => i.name.replace(/\.mkv$/, "." + extension));
  report.outputs = [];
  await drain();
  report.start = Date.now();
  const firstWorker = codecWorkers.at(-1);
  assert.ok(firstWorker && !firstWorker.closed);
  try {
    await convert.click({ timeout: 10000 });
    let state;
    do {
      await delay(300);
      state = await page.evaluate(() => window.__WITHIN_TEST__.getState());
      report.completedAtLastCheck = state.batchCompleted;
      report.lastMetrics = state.metrics;
      if (["complete", "error", "cancelled"].includes(state.jobState)) report.end = Date.now();
      const prior = samples.length;
      await drain();
      for (const row of samples.slice(prior)) {
        if (row.privateBytes !== null && Date.parse(row.timestamp) >= report.start && Date.parse(row.timestamp) <= (report.end ?? Infinity))
          assert.ok(row.privateBytes - report.blank.privateBytes <= 250 * 1048576, "Full Chrome tree exceeded 250 MiB");
      }
      assert.deepEqual(report.forbiddenRequests, []);
      assert.ok(Date.now() - report.start < 90000);
    } while (!report.end);
    assert.equal(state.jobState, "complete", state.error ?? "Incomplete batch");
    report.conversions = state.batchCompleted;
    assert.equal(report.conversions, 2);
    assert.deepEqual(state.batchOutputNames, names);
    assert.deepEqual(inspectors, { created: 2, retired: 2 });
    await validateOutputs(page, profile, runtime, names, report, extension);
    assert.ok(firstWorker.closed && firstWorker.closed <= report.end);
    const secondWorker = codecWorkers[codecWorkers.indexOf(firstWorker) + 1];
    assert.ok(secondWorker && secondWorker.created >= report.start && secondWorker.created < report.end);
  } finally {
    report.observedUntil = report.end ?? Date.now();
    report.cleanup = await cancelBrowserConversionBeforeCleanup(page);
    for (const name of Object.keys(await inventory(page, extension))) {
      await page.evaluate(async n => (await navigator.storage.getDirectory()).removeEntry(n), name);
    }
    assert.deepEqual(await inventory(page), {});
    report.outputsRemoved = true;
    report.after = await settleTree(drain, samples);
    if (report.end) report.memory = summarizeProtectedWindow(samples, { start: report.start, end: report.end }, report.blank.privateBytes);
    report.cleanupAboveIdleMiB = (report.after.privateBytes - report.loaded.privateBytes) / 1048576;
    assert.ok(report.cleanupAboveIdleMiB <= 96);
  }
}
