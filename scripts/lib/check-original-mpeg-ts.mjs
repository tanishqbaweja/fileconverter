import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { setTimeout as pause } from "node:timers/promises";
import { promisify } from "node:util";
import { selectExactLocalOriginal } from "./mpeg2-original-gate.mjs";
import { settleTree } from "./protected-mkv-mov.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./cancel-browser-conversion-before-cleanup.mjs";
import { deriveScalingRepeatWindow } from "./mkv-large-scaling-repeat-report.mjs";
import { mkvProtectedCopy } from "./mkv-protected-copy-contract.mjs";
import { bindProtectedTransportStream, assertOpfsOutputValidationBackingUnchanged } from "./opfs-output-validation-backing.mjs";

const MiB = 1048576;

// Read-only validators: the only native sink is a pair of short text digests.
// Keep parameter sets and SEI. Remove transport AUDs and ADTS framing, not
// payload or priming samples. Compressed equality alone is not PCM equality.
export async function describeTransportPayloads(runtime, file, transport) {
  const run = async (app, args) => {
    const { stdout, stderr } = await promisify(execFile)("C:/ffmpeg/bin/" + app + ".exe", ["-v", "error", ...args],
      { env: runtime.env, cwd: runtime.directory, windowsHide: true, maxBuffer: 65536, timeout: 240000 });
    assert.equal(stderr.trim(), "");
    return stdout.trim();
  };
  const first = JSON.parse(await run("ffprobe", ["-select_streams", "a:0", "-read_intervals", "%+#1",
    "-show_entries", "packet=pts_time:packet_side_data=side_data_type,skip_samples", "-of", "json", file])).packets[0];
  const skipSamples = first.side_data_list?.find(s => s.side_data_type === "Skip Samples")?.skip_samples ?? 0;
  const data = JSON.parse(await run("ffprobe", ["-count_packets", "-show_entries",
    "stream=codec_name,profile,width,height,pix_fmt,r_frame_rate,sample_rate,channels,channel_layout,nb_read_packets,start_time:stream_tags=language:format=format_name,size,duration:chapter=id",
    "-of", "json", file]));
  const hashes = await run("ffmpeg", ["-nostdin", "-xerror", "-threads", "1", "-i", file,
    "-map", "0:v:0", "-map", "0:a:0", "-c", "copy",
    "-bsf:v", (transport ? "" : "hevc_mp4toannexb,") + "filter_units=remove_types=35",
    ...(transport ? ["-bsf:a", "aac_adtstoasc"] : []), "-f", "streamhash", "-hash", "sha256", "-"]);
  const [hevc, aac] = hashes.split(/\r?\n/);
  assert.match(hevc, /^0,v,SHA256=[a-f0-9]{64}$/);
  assert.match(aac, /^1,a,SHA256=[a-f0-9]{64}$/);
  return { streams: data.streams, format: data.format, chapters: data.chapters, hevc, aac, skipSamples, firstAudioPts: first.pts_time };
}

export function verifyTransportCopy(source, output, bytes) {
  assert.deepEqual([source.format.format_name, Number(source.format.size)], ["matroska,webm", mkvProtectedCopy.bytes]);
  assert.deepEqual([output.format.format_name, Number(output.format.size), bytes % 188], ["mpegts", bytes, 0]);
  assert.ok(Math.abs(Number(output.format.duration) - mkvProtectedCopy.seconds) < 0.2);
  assert.deepEqual(output.streams.map(s => s.codec_name), ["hevc", "aac"]);
  assert.deepEqual(output.chapters, []);
  for (const { streams: [v, a] } of [source, output]) {
    assert.deepEqual([v.codec_name, v.profile, v.width, v.height, v.pix_fmt, v.r_frame_rate, Number(v.nb_read_packets)],
      ["hevc", "Main", 1920, 804, "yuv420p", "24/1", mkvProtectedCopy.videoPackets]);
    assert.deepEqual([a.codec_name, a.profile, a.sample_rate, a.channels, a.channel_layout, Number(a.nb_read_packets)],
      ["aac", "HE-AAC", "48000", 6, "5.1", 289221]);
  }
  assert.equal(output.hevc, source.hevc);
  assert.equal(output.aac, source.aac);
  assert.deepEqual([source.skipSamples, output.skipSamples], [mkvProtectedCopy.primingSamples, 0]);
  return { hevcAndAacPayloadsEqual: true, droppedPrimingMs: source.skipSamples / 48, playbackEquivalenceClaimed: false };
}

export async function checkOriginalTransportStream(args) {
  const { page, report, baseURL, transportRecovery } = args;
  report.loaded = await settleTree(args.drain, args.samples);
  if (transportRecovery) {
    report.interruptions = [];
    for (const fault of ["write", "cancel"]) {
      await page.goto(baseURL + "/?test=1&directory=1" + (fault === "write" ? "&fault=write" : ""));
      const job = { fault };
      report.interruptions.push(job);
      await runTransport(args, job);
      checkWindow(job);
    }
  }
  // Same page and normal replacement after cancellation, no reload or GC.
  if (args.transportRepeats) report.repeats = [];
  for (let i = 0; i < (args.transportRepeats ? 3 : 1); i++) {
    const job = {};
    if (args.transportRepeats) report.repeats.push(job);
    else report.transport = job;
    await runTransport(args, job);
    checkWindow(job);
    if (i > 0) assert.equal(job.sha256, report.repeats[0].sha256);
    console.log(JSON.stringify({ savedAndRemoved: i + 1, elapsedMs: job.metrics.elapsedMs,
      peakMiB: job.memory.incrementalPrivateMiB, cleanupMiB: job.cleanupAboveIdleMiB }));
  }
}

async function runTransport({ runtime, page, profile, report, samples, drain, original }, job) {
  await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready");
  job.selection = await selectExactLocalOriginal(page, original);
  await page.getByTestId("media-inspection-status").getByText(/These stream facts came from bounded local header reads/).waitFor({ state: "attached" });
  await page.getByTestId("format-select").selectOption("mkv-to-mpeg-ts");
  job.plan = await page.getByTestId("media-conversion-plan").innerText();
  assert.match(job.plan, /copy.*HEVC/is);
  assert.match(job.plan, /copy.*AAC/is);
  assert.match(job.plan, /skip 105\.375 ms/);
  assert.match(job.plan, /exclude.*PNG/is);
  const button = page.getByTestId("convert-button");
  assert.ok(await button.isEnabled());
  await drain();
  job.start = Date.now();
  try {
    await button.click({ timeout: 10000 });
    if (job.fault === "cancel") {
      const progress = await page.waitForFunction(() => {
        const s = window.__WITHIN_TEST__.getState(), bytes = s.metrics?.transportWrites?.acknowledgedBytes;
        return s.jobState === "running" && bytes >= 8 * 1048576 ? bytes : null;
      }, undefined, { timeout: 15000 });
      job.savedBeforeCancel = await progress.jsonValue();
      await progress.dispose();
      await page.getByRole("button", { name: "Cancel safely", exact: true }).click();
    }
    let state;
    do {
      await pause(500);
      state = await page.evaluate(() => window.__WITHIN_TEST__.getState());
      job.state = state.jobState;
      job.metrics = state.metrics;
      job.error = state.error;
      if (["complete", "error", "cancelled"].includes(job.state)) job.end = Date.now();
      const before = samples.length;
      await drain();
      for (const row of samples.slice(before)) {
        const time = Date.parse(row.timestamp);
        if (time < job.start || time > (job.end ?? Infinity)) continue;
        assert.ok(Number.isFinite(row.privateBytes), "Missing active sample");
        assert.ok(row.privateBytes - report.blank.privateBytes <= 250 * MiB, "Chrome process tree exceeded 250 MiB");
      }
      assert.ok(Date.now() - job.start < 600000);
      assert.deepEqual(report.forbiddenRequests, []);
    } while (!job.end);
    const { mkvInputLifecycle: life, transportWrites: writes, audioInputTransport: reader } = job.metrics;
    assert.ok(life.opened > 0 && life.opened === life.released && !life.releaseFailures);
    assert.deepEqual([reader.explicitBufferAllocations, reader.peakInFlight, reader.inFlight], [1, 1, 0]);
    assert.deepEqual([writes.capacityBytes, job.metrics.pendingOperations, job.metrics.queuedBytes], [262144, 0, 0]);
    if (job.fault) {
      assert.equal(job.state, job.fault === "cancel" ? "cancelled" : "error");
      if (job.fault === "write") assert.match(job.error, /destination rejected a bounded write/i);
      job.emptyOrAbsent = await page.evaluate(async () => {
        const dir = await navigator.storage.getDirectory();
        for await (const [name, handle] of dir.entries())
          if (name !== "test.ts" || handle.kind !== "file" || (await handle.getFile()).size !== 0) return false;
        return true;
      });
      assert.ok(job.emptyOrAbsent);
      return;
    }
    assert.equal(job.state, "complete", job.error ?? "Incomplete transport stream");
    assert.equal(writes.acknowledgedBytes, job.metrics.outputBytes);
    if (report.privateBuild?.native) {
      assert.equal(job.metrics.peakWasmMemoryBytes, 24 * MiB);
      assert.ok(job.metrics.sharedArrayBufferBytes > 0 && job.metrics.sharedArrayBufferBytes < MiB);
    }
    if (report.privateBuild?.native?.arm === "buffered") {
      // Full AVIO blocks followed by one tail. No extra short data flushes,
      // and no JS batching benefit required when the native side does it.
      const blocks = Math.ceil(job.metrics.outputBytes / 262144);
      assert.ok(blocks > 1);
      assert.deepEqual([writes.nativeWrites, writes.destinationWrites], [blocks, blocks]);
    } else assert.ok(writes.destinationWrites > 0 && writes.nativeWrites > writes.destinationWrites);
    assert.deepEqual(state.batchOutputNames, ["test.ts"]);
    assert.equal(state.opfsName, null);
    job.warnings = state.warnings;
    const m = job.metrics;
    assert.deepEqual([m.peakPendingOperations, m.pendingOperations, m.queuedBytes], [1, 0, 0]);
    for (const k of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"])
      assert.ok(m[k] > 0 && m[k] <= 262144, k);
    const binding = await bindProtectedTransportStream(page, profile, "test.ts", m.outputBytes);
    job.binding = binding.proof;
    console.log(JSON.stringify({ status: "validating HEVC and AAC", bytes: m.outputBytes, ms: m.elapsedMs }));
    let observerFailure, pending;
    const timer = setInterval(() => {
      if (!pending && !observerFailure)
        pending = drain().catch(e => { observerFailure = e; }).finally(() => { pending = null; });
    }, 2000);
    try {
      const hash = createHash("sha256");
      for await (const chunk of createReadStream(binding.file, { highWaterMark: 262144 })) hash.update(chunk);
      job.sha256 = hash.digest("hex");
      job.output = await describeTransportPayloads(runtime, binding.file, true);
      job.comparison = verifyTransportCopy(report.source, job.output, m.outputBytes);
      assert.equal(job.output.streams[1].tags?.language, report.source.streams[1].tags?.language);
      assert.deepEqual([job.output.streams[0].start_time, job.output.firstAudioPts], ["0.105000", "0.000000"]);
    } finally {
      clearInterval(timer);
      await pending;
      await assertOpfsOutputValidationBackingUnchanged(binding);
    }
    if (observerFailure) throw observerFailure;
    report.conversions++;
  } finally {
    job.cleanup = await cancelBrowserConversionBeforeCleanup(page);
    job.end ??= Date.now();
    if (job.cleanup.cancellationRequested)
      job.terminalMetrics = await page.evaluate(() => window.__WITHIN_TEST__.getState().metrics);
    job.outputRemoved = await page.evaluate(async () => {
      const dir = await navigator.storage.getDirectory();
      for await (const [name, handle] of dir.entries()) {
        if (name !== "test.ts" || handle.kind !== "file") throw new Error("Unexpected output in owned directory");
        await dir.removeEntry(name);
      }
      return (await dir.entries().next()).done;
    });
    assert.ok(job.outputRemoved);
    await drain();
    job.memory = deriveScalingRepeatWindow(samples, { start: job.start, end: job.end }, report.blank.privateBytes);
    job.after = await settleTree(drain, samples);
    job.cleanupAboveIdleMiB = (job.after.privateBytes - report.loaded.privateBytes) / MiB;
  }
}

function checkWindow(job) {
  assert.ok(job.memory && !job.memory.unavailableSamples && job.memory.incrementalPrivateMiB <= 250);
  assert.ok(job.cleanupAboveIdleMiB <= 96);
}
