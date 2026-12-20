// Real, deterministic large VP8 + Opus Matroska. Only Chromium writes WebM.
// The sole temporary seed is an independently encoded, one-second GOP.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, open, statfs, unlink } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { setTimeout as pause } from "node:timers/promises";
import { boundedNativeLines } from "./bounded-native-lines.mjs";
import { settleTree } from "./protected-mkv-mov.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";
import { selectOwnedLocalBrowserFile } from "./select-owned-local-browser-file.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./cancel-browser-conversion-before-cleanup.mjs";
import { assertOpfsOutputValidationBackingUnchanged, bindScaledWebmOutput } from "./opfs-output-validation-backing.mjs";

const source = "within-test-scale-vp8.mkv", target = "within-test-scale-vp8.webm";
const MiB = 1048576;
const run = async (runtime, cmd, args) => {
  const { stdout, stderr } = await promisify(execFile)(cmd, ["-v", "error", ...args], {
    cwd: runtime.directory, env: runtime.env, windowsHide: true, timeout: 600000, maxBuffer: 65536,
  });
  assert.equal(stderr.trim(), "");
  return stdout.trim();
};
async function hash(file) {
  const h = createHash("sha256");
  for await (const chunk of createReadStream(file, { highWaterMark: 262144 })) h.update(chunk);
  return h.digest("hex");
}

export async function prepareWebmScale(runtime, scale) {
  const disk = await statfs(runtime.directory);
  const minimum = scale === "5gb" ? 5350000000 : 245000000;
  assert.ok(disk.bsize * disk.bavail > minimum * 3 + 4 * 1024 ** 3);
  const seed = path.join(runtime.directory, "within-test-gop.mkv");
  const file = path.join(runtime.directory, source);
  await run(runtime, "ffmpeg", ["-nostdin", "-n", "-f", "lavfi", "-i",
    "testsrc2=s=1280x720:r=25:d=1,noise=alls=65:allf=t+u:all_seed=3721",
    "-c:v", "libvpx", "-g", "25", "-auto-alt-ref", "0", "-threads", "1", "-deadline", "realtime",
    "-cpu-used", "8", "-b:v", "180M", "-qmin", "4", "-qmax", "12", "-fflags", "+bitexact", seed]);
  const seedBytes = (await lstat(seed)).size;
  assert.ok(seedBytes > MiB && seedBytes < 64 * MiB);
  const seconds = Math.ceil(minimum / seedBytes) + 1;
  await run(runtime, "ffmpeg", ["-nostdin", "-n", "-stream_loop", String(seconds - 1), "-i", seed,
    "-f", "lavfi", "-i", "sine=frequency=659:sample_rate=48000:duration=" + seconds,
    "-map", "0:v", "-map", "1:a", "-map_metadata", "-1", "-c:v", "copy",
    "-c:a", "libopus", "-b:a", "96k", "-metadata:s:a:0", "language=eng", "-disposition:a:0", "default",
    "-fflags", "+bitexact", "-f", "matroska", file]);
  await unlink(seed);
  const bytes = (await lstat(file)).size;
  assert.ok(bytes >= minimum && bytes < minimum + 160 * MiB, "Unexpected fixture size " + bytes);
  console.log(JSON.stringify({ phase: "reference", scale, seconds, bytes }));
  const reference = await inspect(runtime, file, "matroska", seconds);
  assert.equal(reference.bytes, bytes);
  return { scale, seconds, seedBytes, reference };
}

async function inspect(runtime, file, kind, seconds) {
  const handle = await open(file, "r");
  try {
    const header = Buffer.alloc(64);
    assert.equal((await handle.read(header)).bytesRead, 64);
    assert.equal(header.readUInt32BE(0), 0x1a45dfa3);
    assert.ok(header.includes(Buffer.concat([Buffer.from([0x42, 0x82, 0x80 | kind.length]), Buffer.from(kind)])));
  } finally { await handle.close(); }
  const info = JSON.parse(await run(runtime, "ffprobe", ["-show_chapters", "-show_entries",
    "stream=codec_type,codec_name,width,height,sample_rate,channels,time_base,avg_frame_rate,r_frame_rate,start_time:stream_tags=language:stream_disposition=default:format=size,duration:chapter=id",
    "-of", "json", file]));
  assert.deepEqual(info.streams.map(s => s.codec_name), ["vp8", "opus"]);
  const [v, a] = info.streams;
  assert.deepEqual([v.width, v.height, v.r_frame_rate, a.sample_rate, a.channels, a.tags?.language],
    [1280, 720, "25/1", "48000", 1, "eng"]);
  assert.deepEqual(info.chapters, []);
  if (kind === "matroska") assert.ok(Math.abs(Number(info.format.duration) - seconds) < 0.02);
  const tracks = [0, 1].map(() => ({ count: 0, bytes: 0, payload: createHash("sha256"), clock: createHash("sha256") }));
  for await (const line of boundedNativeLines("ffprobe", ["-v", "error", "-show_packets", "-show_entries",
    "packet=stream_index,pts,dts,duration,size,flags,data_hash:packet_side_data=skip_samples,discard_padding",
    "-show_data_hash", "sha256", "-of", "compact=p=0:nk=0", file], { cwd: runtime.directory, env: runtime.env })) {
    const m = /^stream_index=([01])\|pts=(-?\d+)\|dts=(-?\d+)\|duration=(\d+)\|size=(\d+)\|flags=([K_]+)\|data_hash=SHA256:([0-9a-f]{64})(.*)$/.exec(line);
    assert.ok(m, "Missing timestamp, corrupt flag or missing packet digest");
    const t = tracks[Number(m[1])];
    t.count++; t.bytes += Number(m[5]);
    t.payload.update(m[7]);
    t.clock.update(line + "\n");
    t.first ??= m[2]; t.last = m[2];
  }
  assert.deepEqual(tracks.map(t => t.count), [seconds * 25, seconds * 50 + 1]);
  const packets = tracks.map(({ payload, clock, ...facts }) =>
    ({ ...facts, payload: payload.digest("hex"), clock: clock.digest("hex") }));
  const decoded = (await run(runtime, "ffmpeg", ["-nostdin", "-xerror", "-threads", "4", "-i", file,
    "-map", "0:v:0", "-map", "0:a:0", "-fps_mode", "passthrough", "-threads", "1", "-f", "streamhash", "-hash", "sha256", "-"])).split(/\r?\n/);
  assert.equal(decoded.length, 2);
  assert.match(decoded[0], /^0,v,SHA256=[0-9a-f]{64}$/);
  assert.match(decoded[1], /^1,a,SHA256=[0-9a-f]{64}$/);
  return { ...info, kind, bytes: Number(info.format.size), packets, decoded, sha256: await hash(file) };
}

// FFprobe emits tags:{} when other (unrequested) tag keys exist, but
// omits the object when there are no keys at all. Every reported value,
// including each language, is still required to be exactly the same.
export function compareWebmTracks(output, reference) {
  const tracks = x => x.streams.map(({ tags = {}, ...track }) => ({ ...track, tags }));
  assert.notEqual(output.sha256, reference.sha256);
  assert.deepEqual(output.decoded, reference.decoded);
  assert.deepEqual(output.packets, reference.packets);
  assert.deepEqual(tracks(output), tracks(reference));
}

export async function checkWebmScale({ runtime, page, profile, report, samples, drain }) {
  const { seconds, reference } = report.fixture;
  report.loaded = await settleTree(drain, samples);
  const job = report.webm = { id: "mkv-to-webm-av1", publicAcceptance: false };
  const file = path.join(runtime.directory, source);
  job.selection = await selectOwnedLocalBrowserFile(page, file, runtime.directory);
  const select = page.getByTestId("format-select"), button = page.getByTestId("convert-button");
  await page.getByTestId("media-inspection-status").getByText(/These stream facts came from bounded local header reads/).waitFor({ state: "attached" });
  await select.selectOption("mkv-to-webm");
  job.sizeNotice = await page.getByTestId("automatic-route-notice").innerText({ timeout: 5000 });
  assert.match(job.sizeNotice, /not been verified at this file size/);
  assert.equal(await select.inputValue(), "mkv-to-webm");
  assert.ok(await button.isDisabled());
  await select.selectOption(job.id);
  assert.equal(await select.inputValue(), job.id);
  job.plan = await page.getByTestId("media-conversion-plan").innerText();
  assert.match(job.plan, /copy.*VP8.*copy.*Opus/is);
  assert.ok(await button.isEnabled());
  await drain();
  const state = () => page.evaluate(() => window.__WITHIN_TEST__.getState());
  const startSample = samples.length;
  let seen = startSample;
  job.start = Date.now();
  report.conversions++;
  try {
    await button.click({ timeout: 10000 });
    let current;
    do {
      await pause(350);
      current = await state();
      job.state = current.jobState;
      job.metrics = current.metrics;
      job.error = current.error;
      if (["complete", "cancelled", "error"].includes(job.state)) job.end = Date.now();
      await drain();
      for (; seen < samples.length; seen++) {
        const row = samples[seen], t = Date.parse(row.timestamp);
        if (t < job.start || t > (job.end ?? Infinity) || row.privateBytes === null) continue;
        if (!job.peak || job.peak.privateBytes < row.privateBytes) job.peak = row;
        job.incrementalPrivateMiB = (job.peak.privateBytes - report.blank.privateBytes) / MiB;
        assert.ok(job.incrementalPrivateMiB <= 250, "Full browser tree exceeded 250 MiB");
      }
      assert.deepEqual(report.forbiddenRequests, []);
      assert.ok(Date.now() - job.start < 420000);
    } while (!job.end);
    job.warnings = current.warnings;
    assert.equal(job.state, "complete", job.error ?? "Incomplete WebM conversion");
    assert.deepEqual(current.batchOutputNames, [target]);
    assert.equal(current.opfsName, null);
    const m = job.metrics;
    assert.ok(Math.abs(m.outputBytes - reference.bytes) < reference.bytes * 0.01);
    assert.deepEqual([m.peakPendingOperations, m.queuedBytes, m.pendingOperations], [1, 0, 0]);
    for (const key of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"])
      assert.ok(m[key] > 0 && m[key] <= 262144);
    console.log(JSON.stringify({ phase: "saved", output: m.outputBytes, workerMs: m.elapsedMs }));
    const binding = await bindScaledWebmOutput(page, profile, target, m.outputBytes);
    job.binding = binding.proof;
    let inFlight, observerError;
    const timer = setInterval(() => {
      if (!observerError && !inFlight)
        inFlight = drain().catch(error => { observerError = error; }).finally(() => { inFlight = null; });
    }, 2000);
    try {
      const output = job.validation = await inspect(runtime, binding.file, "webm", seconds);
      assert.equal(output.bytes, m.outputBytes);
      compareWebmTracks(output, reference);
    } finally {
      clearInterval(timer);
      await inFlight;
      await assertOpfsOutputValidationBackingUnchanged(binding);
    }
    if (observerError) throw observerError;
  } finally {
    job.cleanup = await cancelBrowserConversionBeforeCleanup(page);
    job.outputRemoved = await page.evaluate(async name => {
      const dir = await navigator.storage.getDirectory();
      for await (const [entry, handle] of dir.entries()) {
        if (entry !== name || handle.kind !== "file") throw new Error("Unexpected entry");
        await dir.removeEntry(entry);
      }
      return (await dir.entries().next()).done;
    }, target);
    assert.ok(job.outputRemoved);
    job.after = await settleTree(drain, samples);
    job.cleanupAboveIdleMiB = (job.after.privateBytes - report.loaded.privateBytes) / MiB;
    if (job.end) job.memory = summarizeProtectedWindow(samples, job, report.blank.privateBytes);
    assert.ok(job.cleanupAboveIdleMiB <= 96);
    if (job.memory) assert.equal(job.memory.unavailableSamples, 0);
  }
}
