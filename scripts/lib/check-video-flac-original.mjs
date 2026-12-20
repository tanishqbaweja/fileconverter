// One full-size private browser save. Independent tools only inspect the
// existing original and the finished OPFS backing. Never create a second file.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { gunzipSync } from "node:zlib";
import { checkOriginalVideo } from "./check-mkv-mpeg4-original.mjs";
import { verifyAudioClock, verifyCopiedPictures } from "./check-video-flac.mjs";
import { compareSubtitlePackets } from "./check-original-subrip.mjs";
import { boundedNativeLines } from "./bounded-native-lines.mjs";
import { mkvProtectedCopy, assertMkvProtectedSource } from "./mkv-protected-copy-contract.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";
import { probeMkvVideoPackets } from "./mkv-streaming-video-fidelity.mjs";
import { bindProtectedVideoFlac } from "./opfs-output-validation-backing.mjs";

const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const read = name => readFile(new URL("../../" + name, import.meta.url));

export async function requireVideoFlacRecovery(report) {
  const file = "evidence/2026-12-20T18-20-17-022Z-video-flac.json";
  const data = await read(file), sha256 = sha(data);
  assert.equal(sha256, "b5eaa2329e49304c0fdc4622dc3645a728314980a4dd1d0113e596b1e62b1bed");
  const prior = JSON.parse(data);
  assert.equal(prior.status, "passed-private-video-flac-recovery");
  assert.deepEqual(prior.originalAfter, report.originalBefore);
  assert.deepEqual(prior.browser, report.browser);
  assert.deepEqual(prior.staged.build, report.staged.build);
  assert.equal(prior.staged.build.heapBytes, 32 * 1048576);
  assert.ok(prior.headless && prior.ownedRuntimeRemoved && prior.birthCleanup.allObservedBirthsAbsent);
  assert.deepEqual(prior.forbiddenRequests, []);
  for (const [path, digest] of Object.entries(prior.sourcePins)) {
    if (path === "scripts/check-mkv-publication-hold.mjs" || path === "scripts/lib/opfs-output-validation-backing.mjs") continue;
    assert.equal(report.sourcePins[path], digest, path);
  }
  const raw = await read(prior.archive.file);
  assert.equal(sha(raw), prior.archive.sha256);
  const samples = JSON.parse(gunzipSync(raw, { maxOutputLength: 16 * 1048576 }));
  assert.deepEqual(prior.jobs.map(j => j.state), ["cancelled", "complete", "error", "complete"]);
  for (const j of prior.jobs) {
    assert.deepEqual(summarizeProtectedWindow(samples, { start: j.start, end: j.end }, prior.blank.privateBytes), j.memory);
    assert.ok(j.memory.unavailableSamples === 0 && j.cleanupAboveIdleMiB <= 96 && j.outputRemoved);
    if (j.protectedOriginal) assert.ok(j.emptyOrAbsent);
    else assert.ok(j.validation.pcm.exact && j.validation.video.identicalVideoPayloads);
  }
  assert.ok(prior.jobs[0].acknowledged >= 1048576);
  assert.match(prior.jobs[2].error, /destination rejected a bounded write/i);
  report.recovery = { file, sha256 };
}

const folded = tags => Object.fromEntries(Object.entries(tags ?? {}).map(([k, v]) => [k.toLowerCase(), v]));

export function checkPreservation(before, after, bytes) {
  assertMkvProtectedSource(before);
  assert.equal(after.format.format_name, "matroska,webm");
  assert.equal(Number(after.format.size), bytes);
  assert.ok(bytes > 2_700_000_000 && bytes <= 12 * 1024 ** 3);
  assert.deepEqual(after.streams.map(s => s.codec_name), ["hevc", "flac", "subrip", "png"]);
  assert.equal(Number(after.streams[1].bits_per_raw_sample), 16);
  assert.deepEqual(after.chapters, before.chapters);
  const changes = [];
  const fields = [["profile", "width", "height", "pix_fmt", "r_frame_rate", "avg_frame_rate", "sample_aspect_ratio",
    "display_aspect_ratio", "color_space", "color_range", "color_transfer", "color_primaries", "chroma_location",
    "field_order", "extradata_size", "time_base", "start_time"],
  ["sample_rate", "channels", "channel_layout", "start_time"], ["time_base"], ["width", "height", "pix_fmt"]];
  for (const [i, list] of fields.entries()) {
    const a = before.streams[i], b = after.streams[i];
    for (const key of list) if (a[key] !== b[key]) changes.push(i + ":" + key);
    for (const [key, flag] of Object.entries(a.disposition))
      if (flag !== b.disposition[key]) changes.push(i + ":disposition:" + key);
    const tags = folded(b.tags);
    for (const [key, value] of Object.entries(folded(a.tags)))
      if (!(i === 3 && key === "filename") && tags[key] !== value) changes.push(i + ":tag:" + key);
    if (JSON.stringify(a.side_data_list ?? []) !== JSON.stringify(b.side_data_list ?? [])) changes.push(i + ":side_data");
  }
  const tags = folded(after.format.tags);
  for (const [key, value] of Object.entries(folded(before.format.tags)))
    if (key !== "encoder" && tags[key] !== value) changes.push("container:" + key);
  assert.equal(after.streams[3].tags.filename, "cover.png");
  return { bytes, changes, chapterCount: after.chapters.length, normalizedCoverName: true,
    outputDuration: after.format.duration ?? null, writerTagReplaced: tags.encoder !== folded(before.format.tags).encoder };
}

export function checkAudioProof(v) {
  const perChannel = 289221 * 2048 - mkvProtectedCopy.primingSamples;
  for (const clock of [v.sourceClock, v.outputClock]) {
    assert.equal(clock.samples, perChannel);
    assert.equal(clock.firstUs, 0);
    assert.ok(clock.maxDriftUs <= 1000);
  }
  assert.match(v.sourcePcm, /^SHA256=[a-f0-9]{64}$/);
  assert.equal(v.outputPcm, v.sourcePcm, "FLAC changed decoded signed-16 samples");
  return { exact: true, rate: 48000, channels: 6, samplesPerChannel: perChannel,
    pcmBytes: perChannel * 12, reference: "native scalar signed-16 LE, untrimmed decoder output" };
}

async function validate(runtime, original, source, file, job) {
  const options = { cwd: runtime.directory, env: runtime.env, timeoutMs: 7200000 };
  const native = async (bin, args) => {
    const { stdout, stderr } = await promisify(execFile)(bin, ["-v", "error", ...args],
      { cwd: options.cwd, env: options.env, timeout: options.timeoutMs, windowsHide: true, maxBuffer: 262144 });
    assert.equal(stderr.trim(), "", "Independent validator emitted errors");
    return stdout.trim();
  };
  const lines = (input, args) => boundedNativeLines("ffprobe", ["-v", "error", ...args, "-of", "compact", input], options);
  const subtitles = input => lines(input, ["-select_streams", "s:0", "-show_packets", "-show_entries",
    "packet=pts_time,duration_time,size,data_hash", "-show_data_hash", "sha256"]);
  const cover = input => native("ffprobe", ["-select_streams", "3", "-read_intervals", "%+#1", "-show_packets",
    "-show_entries", "packet=size,data_hash", "-show_data_hash", "sha256", "-of", "compact", input]);
  const clock = input => verifyAudioClock(lines(input, ["-select_streams", "a:0", "-show_frames",
    "-show_entries", "frame=pts_time,nb_samples"]), 48000);
  const pcm = input => native("ffmpeg", ["-nostdin", "-xerror", "-cpuflags", "0", "-threads", "1", "-i", input,
    "-map", "0:a:0", "-c:a", "pcm_s16le", "-f", "hash", "-hash", "sha256", "-"]);
  const v = job.validation = {};
  const out = JSON.parse(await native("ffprobe", ["-show_format", "-show_streams", "-show_chapters", "-of", "json", file]));
  v.structure = checkPreservation(source, out, job.metrics.outputBytes);
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(file, { highWaterMark: 262144 })) digest.update(chunk);
  v.outputSha256 = digest.digest("hex");
  v.cover = await cover(file);
  assert.match(v.cover, /^packet\|size=25923\|data_hash=SHA256:[a-f0-9]{64}$/);
  assert.equal(v.cover, await cover(original));
  v.subtitles = await compareSubtitlePackets(subtitles(original), subtitles(file));
  assert.equal(v.subtitles.count, 2590);
  console.log("Verified cover and subtitle payloads; comparing the video packet stream");
  v.video = await verifyCopiedPictures(probeMkvVideoPackets(original, 0, options), probeMkvVideoPackets(file, 0, options));
  assert.equal(v.video.packets, mkvProtectedCopy.videoPackets);
  assert.equal(v.video.leadingMissing, 2);
  assert.equal(Math.max(v.video.maxPtsUs, v.video.maxDtsUs, v.video.maxDurationUs), 0);
  console.log("Verified compressed video; checking decoded timestamps and six-channel PCM");
  v.sourceClock = await clock(original);
  v.outputClock = await clock(file);
  v.sourcePcm = await pcm(original);
  v.outputPcm = await pcm(file);
  v.audio = checkAudioProof(v);
  console.log("Verified decoded audio; checking the entire HEVC and PNG decode");
  await native("ffmpeg", ["-nostdin", "-xerror", "-threads", "2", "-i", file, "-map", "0:v:0", "-map", "0:v:1",
    "-fps_mode", "passthrough", "-threads", "1", "-f", "null", "-"]);
  v.fullVideoDecode = true;
  assert.deepEqual(v.structure.changes, [], "Source metadata changes");
  v.passed = true;
}

export function checkStorage(page, origin) {
  for (const { quota, usage } of [page, origin])
    assert.ok(Number.isSafeInteger(quota) && Number.isSafeInteger(usage) && usage >= 0 && quota > usage);
  assert.equal(origin.overrideActive, false, "Test storage quota must not be overridden");
  const requiredOriginBytes = 12 * 1024 ** 3;
  assert.ok(origin.quota - origin.usage > requiredOriginBytes, "Insufficient origin quota");
  // Budget the entire original (including its old AAC) plus the entire
  // decoded PCM and a further 512 MiB of block/container headroom.
  const pcmBytes = (289221 * 2048 - mkvProtectedCopy.primingSamples) * 6 * 2;
  const maximumOutputBytes = mkvProtectedCopy.bytes + pcmBytes + 512 * 1048576;
  assert.ok(page.quota - page.usage > maximumOutputBytes, "Insufficient page storage estimate");
  return { requiredOriginBytes, pcmBytes, maximumOutputBytes };
}

export function checkOriginalVideoFlac(context) {
  return checkOriginalVideo(context, {
    name: "test-flac.mkv", profileId: "mkv-to-mkv-flac", quotaGiB: 12, heapMiB: 32,
    audioPlan: /Decode AAC and encode 16-bit FLAC/,
    videoPlan: /Copy HEVC video packets.*Copy SubRip subtitle packets/s,
    bind: bindProtectedVideoFlac, validate, checkStorage,
  });
}
