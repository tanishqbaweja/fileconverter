// Encoder qualification only. No conversion of user files or Node encoding.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { build } from "esbuild";
import { copyPrivateMkvSite, verifyStaticAsset } from "./mkv-static-package.mjs";
import { selectOwnedLocalBrowserFile } from "./select-owned-local-browser-file.mjs";
import { bindOpfsOutputValidationBacking, assertOpfsOutputValidationBackingUnchanged } from "./opfs-output-validation-backing.mjs";
import { settleTree } from "./protected-mkv-mov.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";
import { VIDEO_BIT_RATES_BPS } from "../../lib/media-conversion-options.ts";

const input = "within-test-avc.i420", output = "within-test-avc.h264";
const relative = "engines/remux-qualification/within-avc.worker.mjs";
const run = async (runtime, cmd, args) => promisify(execFile)("C:/ffmpeg/bin/" + cmd + ".exe", args,
  { cwd: runtime.directory, env: runtime.env, windowsHide: true, timeout: 60000, maxBuffer: 131072 });
async function digest(file) {
  const hash = createHash("sha256");
  for await (const part of createReadStream(file, { highWaterMark: 262144 })) hash.update(part);
  return hash.digest("hex");
}
export async function stageAvc(root, runtime) {
  const { site, files, snapshotBytes } = await copyPrivateMkvSite(root, runtime.directory);
  const bundle = await build({ entryPoints: [path.join(root, "scripts/lib/avc-frame-feed.worker.mjs")],
    bundle: true, write: false, format: "esm", platform: "browser", target: "es2022" });
  assert.equal(bundle.outputFiles.length, 1);
  const bytes = bundle.outputFiles[0].contents;
  assert.ok(bytes.length <= 65536);
  await writeFile(path.join(site, "client", relative), bytes, { flag: "wx" });
  const file = path.join(runtime.directory, input);
  const pattern = "testsrc2=s=1920x804:r=24:d=3";
  await run(runtime, "ffmpeg", ["-v", "error", "-nostdin", "-n", "-f", "lavfi", "-i", pattern,
    "-threads", "1", "-pix_fmt", "yuv420p", "-f", "rawvideo", file]);
  const sourceBytes = (await lstat(file)).size;
  assert.equal(sourceBytes, 1920 * 804 * 1.5 * 72);
  return { files, snapshotBytes, pattern, sourceBytes, sourceSha256: await digest(file),
    worker: { bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") } };
}
export const verifyAvc = async (base, staged) =>
  [await verifyStaticAsset(base, relative, staged.worker, /^(?:application|text)\/javascript/)];

async function validate(runtime, file, job) {
  const info = await run(runtime, "ffprobe", ["-v", "error", "-f", "h264", "-count_frames", "-show_entries",
    "stream=codec_type,codec_name,profile,width,height,pix_fmt,color_space,color_range,color_transfer,color_primaries,nb_read_frames,r_frame_rate,avg_frame_rate,has_b_frames:format=size",
    "-of", "json", file]);
  assert.equal(info.stderr.trim(), "");
  const parsed = JSON.parse(info.stdout);
  const proof = job.validation = { ...parsed, sha256: await digest(file) };
  assert.equal(parsed.streams.length, 1);
  const [v] = parsed.streams;
  if (job.result.config.codec === "avc1.640028") assert.equal(v.profile, "High");
  assert.deepEqual([v.codec_type, v.codec_name, v.width, v.height, v.pix_fmt, v.has_b_frames, Number(v.nb_read_frames)],
    ["video", "h264", 1920, 804, "yuv420p", 0, 72]);
  assert.equal(Number(parsed.format.size), job.result.outputBytes);
  const result = await run(runtime, "ffmpeg", ["-v", "info", "-nostdin", "-xerror", "-threads", "1",
    "-f", "rawvideo", "-pix_fmt", "yuv420p", "-video_size", "1920x804", "-framerate", "24", "-i", input,
    "-threads", "1", "-f", "h264", "-framerate", "24", "-i", file,
    "-filter_complex", "[0:v]settb=AVTB,setpts=N/(24*TB)[r];[1:v]settb=AVTB,setpts=N/(24*TB)[v];[v][r]ssim=shortest=1[checked]",
    "-map", "[checked]", "-fps_mode", "passthrough", "-threads", "1", "-f", "hash", "-hash", "sha256", "-"]);
  proof.decodedCheck = result.stdout.trim();
  assert.match(proof.decodedCheck, /^SHA256=[0-9a-f]{64}$/);
  proof.ssim = Number(/All:([0-9.]+)/.exec(result.stderr)?.[1]);
  proof.rateBps = job.result.outputBytes * 8 / 3;
  const target = job.result.config.bitrate;
  assert.ok(Number.isFinite(proof.ssim) && proof.ssim >= 0 && proof.ssim <= 1);
  const rateError = Math.abs(proof.rateBps - target) / target;
  proof.quality = { target, actual: proof.rateBps, rateError, rateWithin15Percent: rateError <= 0.15,
    ssimAtLeast098: proof.ssim >= 0.98 };
  proof.standaloneClock = v.r_frame_rate === "24/1" && v.avg_frame_rate === "24/1";
  proof.bt709 = v.color_range === "tv" && [v.color_space, v.color_transfer, v.color_primaries].every(c => c === "bt709");
  // The raw demuxer's aggregate fields are not always consistent with
  // per-packet time. Record both; don't erase a failed aggregate check.
  const packetInfo = await run(runtime, "ffprobe", ["-v", "error", "-f", "h264", "-show_packets",
    "-show_entries", "stream=time_base:packet=duration,size,flags", "-of", "json", file]);
  const { streams, packets } = JSON.parse(packetInfo.stdout);
  const [num, den] = streams[0].time_base.split("/").map(Number);
  assert.equal(packets.length, 72);
  assert.equal(packets.reduce((sum, p) => sum + Number(p.size), 0), job.result.outputBytes);
  proof.packetClock = { timeBase: streams[0].time_base, count: packets.length,
    durations: [...new Set(packets.map(p => p.duration))],
    exact24: packets.every(p => p.duration * num * 24 === den),
    keyframes: packets.flatMap((p, i) => p.flags.startsWith("K") ? [i] : []) };
  const trace = await run(runtime, "ffmpeg", ["-v", "info", "-nostdin", "-f", "h264", "-i", file,
    "-map", "0:v:0", "-frames:v", "1", "-c:v", "copy", "-bsf:v", "trace_headers", "-f", "null", "-"]);
  const fields = ["frame_mbs_only_flag", "num_units_in_tick", "time_scale", "fixed_frame_rate_flag"];
  proof.sps = Object.fromEntries(fields.map(field => {
    const lines = trace.stderr.split("\n").filter(line => line.includes(" " + field + " "));
    const values = new Set(lines.map(line => Number(/= (\d+)\s*$/.exec(line)?.[1])));
    assert.ok(values.size === 1 && Number.isSafeInteger([...values][0]), field);
    return [field, [...values][0]];
  }));
  assert.deepEqual(Object.values(proof.sps), [1, 1, 48, 1]);
  assert.ok(proof.packetClock.exact24);
  assert.deepEqual(proof.packetClock.keyframes, [0, 48]);
}

export async function checkAvc({ page, profile, runtime, report, drain, samples }) {
  report.loaded = await settleTree(drain, samples);
  const job = report.avc = { publicAcceptance: false };
  const picker = await page.getByTestId("file-input").elementHandle();
  assert.ok(picker);
  // The feed accepts only the deterministic raw fixture. Use the real
  // Chromium file picker adapter without adding private raw support to UI.
  await picker.evaluate(input => input.addEventListener("change", e => e.stopImmediatePropagation(), { capture: true, once: true }));
  job.selection = await selectOwnedLocalBrowserFile(page, path.join(runtime.directory, input), runtime.directory);
  assert.equal(job.selection.selectedFileBytes, report.staged.sourceBytes);
  let observerError;
  await drain();
  const timer = setInterval(() => {
    if (!observerError) drain().catch(error => { observerError = error; });
  }, 1500);
  try {
    job.start = Date.now();
    assert.ok(VIDEO_BIT_RATES_BPS.includes(report.avcBitrate));
    job.result = await page.evaluate(async ({ relative, output, latencyMode, bitrate, requestedProfile }) => {
      const file = document.querySelector('[data-testid="file-input"]').files[0];
      const root = await navigator.storage.getDirectory();
      if (!(await root.entries().next()).done) throw new Error("Expected empty test storage");
      const handle = await root.getFileHandle(output, { create: true });
      const worker = new Worker("/" + relative, { type: "module", name: "within-private-avc" });
      let timer;
      try {
        return await new Promise((resolve, reject) => {
          timer = setTimeout(() => reject(new Error("AVC deadline")), 60000);
          worker.onerror = event => reject(new Error(event.message));
          worker.onmessage = event => resolve(event.data);
        worker.postMessage({ file, handle, latencyMode, bitrate, requestedProfile });
        });
      } finally { clearTimeout(timer); worker.terminate(); }
    }, { relative, output, latencyMode: report.avcMode, bitrate: report.avcBitrate, requestedProfile: report.avcProfile });
    job.end = Date.now();
    const m = job.result;
    assert.ok(m.closed && !m.readerReleaseFailed);
    assert.equal(m.config.codec, report.avcProfile === "high" ? "avc1.640028" : "avc1.420028");
    if (!m.encoded) {
      if (report.avcProfile === "high" && /^Error: AVC profile mismatch: expected 100, received \d+$/.test(m.error))
        throw new Error(m.error);
      assert.match(m.error, /NotSupportedError: Requested software AVC configuration unavailable/);
      return;
    }
    report.conversions++;
    assert.equal(m.config.bitrate, report.avcBitrate);
    assert.deepEqual([m.frames, m.inputBytes, m.peakPending, m.pending], [72, report.staged.sourceBytes, 1, 0]);
    assert.deepEqual([m.encoder.accepted, m.encoder.closedFrames, m.encoder.packets], [72, 72, 72]);
    assert.ok(m.encoder.closed && !m.encoder.pending && m.encoder.peakQueue <= 1);
    for (const key of ["maxRead", "maxWrite", "peakQueued"]) assert.ok(m[key] > 0 && m[key] <= 262144);
    const binding = await bindOpfsOutputValidationBacking(page, profile, output, m.outputBytes);
    job.binding = binding.proof;
    try { await validate(runtime, binding.file, job); }
    finally { await assertOpfsOutputValidationBackingUnchanged(binding); }
    assert.equal(await digest(path.join(runtime.directory, input)), report.staged.sourceSha256);
  } finally {
    clearInterval(timer);
    job.removed = await page.evaluate(async name => {
      const dir = await navigator.storage.getDirectory();
      for await (const [entry, handle] of dir.entries()) {
        if (entry !== name || handle.kind !== "file") throw new Error("Unexpected file");
        await dir.removeEntry(entry);
      }
      return (await dir.entries().next()).done;
    }, output);
    assert.ok(job.removed);
    if (observerError) throw observerError;
    job.after = await settleTree(drain, samples);
    job.cleanupMiB = (job.after.privateBytes - report.loaded.privateBytes) / 1048576;
    if (job.end) {
      const valid = samples.filter(s => s.privateBytes && Date.parse(s.timestamp) >= job.start && Date.parse(s.timestamp) <= job.end);
      job.peak = valid.reduce((a, b) => a && a.privateBytes >= b.privateBytes ? a : b, null);
      if (job.peak) {
        job.peakMiB = (job.peak.privateBytes - report.blank.privateBytes) / 1048576;
        job.memory = summarizeProtectedWindow(samples, { start: job.start, end: job.end }, report.blank.privateBytes);
      } else assert.ok(!job.result.encoded, "No active memory readings");
    }
    assert.ok(job.cleanupMiB <= 96);
  }
  assert.ok(job.validation.quality.ssimAtLeast098 && job.validation.quality.rateWithin15Percent &&
    job.validation.standaloneClock && job.validation.bt709, "AVC quality, rate, timing or color did not qualify");
}
