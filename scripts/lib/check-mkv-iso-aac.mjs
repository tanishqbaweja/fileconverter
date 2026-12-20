// Exercise the public MKV H.264/AAC packet-copy paths. Decode and inspect
// the finished browser handles in place. No native conversion or extra copy.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, open } from "node:fs/promises";
import { createReadStream } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { setTimeout as pause } from "node:timers/promises";
import { settleTree } from "./protected-mkv-mov.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";
import { selectOwnedLocalBrowserFile } from "./select-owned-local-browser-file.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./cancel-browser-conversion-before-cleanup.mjs";
import { assertOpfsOutputValidationBackingUnchanged, bindOpfsOutputValidationBacking } from "./opfs-output-validation-backing.mjs";
import { readMkvMp4TimelineBoxes } from "./mkv-mp4-timeline-boxes.mjs";
import { boundedNativeLines, parseCompactAacPacket } from "./bounded-native-lines.mjs";
import { compareMkvSustainedAac } from "./mkv-sustained-aac-fidelity.mjs";
import { probeMkvVideoPackets, compareMkvVideoPackets } from "./mkv-streaming-video-fidelity.mjs";

const options = runtime => ({ cwd: runtime.directory, env: runtime.env, windowsHide: true, timeout: 30000, maxBuffer: 131072 });
async function inspect(runtime, input) {
  const run = async (cmd, args) => {
    const { stdout, stderr } = await promisify(execFile)(cmd, ["-v", "error", ...args], options(runtime));
    assert.equal(stderr.trim(), "");
    return stdout.trim();
  };
  const info = JSON.parse(await run("ffprobe", ["-count_packets", "-show_entries",
    "stream=index,codec_name,codec_type,sample_rate,channels,nb_read_packets,start_time,width,height,r_frame_rate:stream_tags=language:stream_side_data=rotation:format=size,duration:format_tags=major_brand",
    "-of", "json", input]));
  const streams = info.streams.filter(s => ["video", "audio"].includes(s.codec_type));
  for (const s of streams) {
    const hash = async codec => {
      const result = await run("ffmpeg", ["-nostdin", "-xerror", "-threads", "1", "-noautorotate", "-i", input,
        "-map", "0:" + s.index, ...(s.codec_type === "video" ? ["-fps_mode", "passthrough"] : []),
        "-c", codec, "-threads", "1", "-f", "hash", "-hash", "sha256", "-"]);
      assert.match(result, /^SHA256=[a-f0-9]{64}$/);
      return result.slice(7);
    };
    if (s.codec_type === "audio") {
      const first = await run("ffprobe", ["-select_streams", String(s.index), "-read_intervals", "%+#1", "-show_packets",
        "-show_entries", "packet=pts_time:packet_side_data=skip_samples", "-of", "json", input]);
      const p = JSON.parse(first).packets[0];
      s.startup = { skip: p.side_data_list?.[0]?.skip_samples ?? 0, pts: Number(p.pts_time) };
      s.aac = await hash("copy");
    }
    s.decoded = await hash(s.codec_type === "audio" ? "pcm_s16le" : "rawvideo");
  }
  return { format: info.format, streams, codecs: info.streams.map(s => s.codec_name) };
}

async function* audioPackets(input, index, opts) {
  const lines = boundedNativeLines("ffprobe", ["-v", "error", "-select_streams", String(index), "-show_packets",
    "-show_entries", "packet=stream_index,pts_time,dts_time,duration_time,data_hash:packet_side_data=side_data_type,skip_samples,discard_padding",
    "-show_data_hash", "sha256", "-of", "compact", input], opts);
  for await (const line of lines) {
    const p = parseCompactAacPacket(line);
    assert.equal(p.streamIndex, index);
    // The shared single-track oracle expects ordinal 1. Match the
    // physical stream on both sides before adapting that one field.
    yield { ...p, streamIndex: 1 };
  }
}

const hashFile = async file => {
  const hash = createHash("sha256");
  for await (const block of createReadStream(file, { highWaterMark: 65536 })) hash.update(block);
  return hash.digest("hex");
};

export async function prepareIsoAac(root, runtime) {
  const inputs = [];
  for (const fixture of ["remux-source", "complex-remux-source", "within-test-h264-bframes"]) {
    const name = "within-test-timing-" + inputs.length + ".mkv";
    const file = path.join(runtime.directory, name);
    await copyFile(path.join(root, "fixtures/media", fixture + ".mkv"), file);
    const facts = await inspect(runtime, file);
    assert.deepEqual(facts.streams.map(s => s.codec_name), inputs.length ? ["h264", "aac", "aac"] : ["h264", "aac"]);
    for (const s of facts.streams.slice(1)) assert.equal(s.startup.skip, 1024);
    inputs.push({ name, fixture, sha256: await hashFile(file), facts });
  }
  return inputs;
}

// Read serialized sizes, not payloads. Every tfra absolute position must
// point to a real moof, including entries for the secondary soundtrack.
async function checkIndexes(file, size) {
  const reader = await open(file, "r"), moofs = new Set(), headers = [];
  try {
    const data = Buffer.alloc(8);
    for (let at = 0; at < size;) {
      assert.ok(headers.length < 512);
      assert.equal((await reader.read(data, 0, 8, at)).bytesRead, 8);
      const type = data.toString("ascii", 4), length = data.readUInt32BE();
      assert.ok(length >= 8 && length <= size - at);
      headers.push({ type, at, length });
      if (type === "moof") moofs.add(at);
      at += length;
    }
    const last = headers.at(-1);
    assert.ok(last.type === "mfra" && last.length <= 131072);
    const trailer = Buffer.alloc(last.length);
    assert.equal((await reader.read(trailer, 0, trailer.length, last.at)).bytesRead, trailer.length);
    const tracks = [];
    for (let at = 8; at < trailer.length - 16;) {
      const n = trailer.readUInt32BE(at + 20);
      assert.equal(trailer.toString("ascii", at + 4, at + 8), "tfra");
      assert.equal(trailer.readUInt32BE(at), 24 + n * 19);
      assert.ok(n && n <= moofs.size);
      for (let i = 0; i < n; i++) assert.ok(moofs.has(Number(trailer.readBigUInt64BE(at + 32 + i * 19))));
      tracks.push({ id: trailer.readUInt32BE(at + 12), entries: n });
      at += 24 + n * 19;
    }
    return { tracks, headers };
  } finally { await reader.close(); }
}

async function validate(job, runtime, input, source, file) {
  const v = job.validation = await inspect(runtime, file);
  const expected = input.facts.streams;
  assert.equal(Number(v.format.size), job.metrics.outputBytes);
  assert.deepEqual(v.codecs, expected.map(s => s.codec_name));
  assert.match(v.format.tags.major_brand, job.extension === "mov" ? /^qt  $/ : /^3g/);
  v.timeline = await readMkvMp4TimelineBoxes(file);
  v.index = await checkIndexes(file, Number(v.format.size));
  assert.deepEqual(v.index.tracks.map(t => t.id), v.timeline.tracks.map(t => t.id));
  v.errors = [];
  const opts = options(runtime);
  for (const [i, before] of expected.entries()) {
    const after = v.streams[i];
    for (const key of ["index", "width", "height", "sample_rate", "channels", "nb_read_packets", "aac", "decoded"])
      if (before[key] !== after[key]) v.errors.push("Stream " + i + ": changed " + key);
    if (before.tags?.language && before.tags.language !== after.tags?.language) v.errors.push("Stream " + i + ": changed language");
    if ((before.side_data_list?.[0]?.rotation ?? 0) !== (after.side_data_list?.[0]?.rotation ?? 0)) v.errors.push("Changed rotation");
    if (i && v.timeline.tracks[i].edits.at(-1)?.mediaTimeTicks !== String(before.startup.skip))
      v.errors.push("Stream " + i + ": missing AAC edit");
    try {
      after.packetProof = i ? await compareMkvSustainedAac(audioPackets(source, i, opts), audioPackets(file, i, opts))
        : await compareMkvVideoPackets(probeMkvVideoPackets(source, 0, opts), probeMkvVideoPackets(file, 0, opts), { sourceIndex: 0, outputIndex: 0 });
    } catch (e) { v.errors.push("Stream " + i + ": " + e.message.slice(0, 220)); }
  }
}

export async function checkIsoAac({ runtime, page, profile, report, samples, drain }) {
  report.loaded = await settleTree(drain, samples);
  report.jobs = [];
  for (const input of report.inputs) for (const extension of ["mov", "3gp"]) {
    const source = path.join(runtime.directory, input.name);
    const name = input.name.replace(/mkv$/, extension);
    const job = { fixture: input.fixture, extension, id: "mkv-to-" + extension };
    report.jobs.push(job);
    await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready");
    job.selection = await selectOwnedLocalBrowserFile(page, source, runtime.directory);
    await page.getByTestId("media-inspection-status").getByText(/These stream facts came from bounded local header reads/).waitFor({ state: "attached" });
    await page.getByTestId("format-select").selectOption(job.id);
    assert.equal(await page.getByTestId("format-select").inputValue(), job.id);
    job.plan = await page.getByTestId("media-conversion-plan").innerText();
    assert.match(job.plan, /copy.*AAC/is);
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
        await drain();
        assert.deepEqual(report.forbiddenRequests, []);
        assert.ok(Date.now() - job.start < 60000);
      } while (!job.end);
      job.warnings = state.warnings;
      assert.equal(job.state, "complete", job.error ?? "Conversion incomplete");
      assert.deepEqual(state.batchOutputNames, [name]);
      assert.equal(state.opfsName, null);
      report.conversions++;
      const m = job.metrics;
      assert.deepEqual([m.peakPendingOperations, m.queuedBytes, m.pendingOperations], [1, 0, 0]);
      for (const k of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"])
        assert.ok(m[k] > 0 && m[k] <= 262144);
      const binding = await bindOpfsOutputValidationBacking(page, profile, name, m.outputBytes);
      job.binding = binding.proof;
      try { await validate(job, runtime, input, source, binding.file); }
      finally { await assertOpfsOutputValidationBackingUnchanged(binding); }
    } finally {
      job.cleanup = await cancelBrowserConversionBeforeCleanup(page);
      job.outputRemoved = await page.evaluate(async name => {
        const dir = await navigator.storage.getDirectory();
        for await (const [entry, handle] of dir.entries()) {
          if (entry !== name || handle.kind !== "file") throw new Error("Unexpected test output");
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
  assert.deepEqual(report.jobs.flatMap(j => j.validation.errors.map(error => j.fixture + ":" + j.extension + ": " + error)), []);
}
