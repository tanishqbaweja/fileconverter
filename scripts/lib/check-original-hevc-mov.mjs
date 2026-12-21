// Independent finished-output checks. Only the browser writes media.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { checkOriginalVideo } from "./check-mkv-mpeg4-original.mjs";
import { bindProtectedMovOutputValidationBacking } from "./opfs-output-validation-backing.mjs";
import { assertMkvProtectedOutput, mkvProtectedCopy } from "./mkv-protected-copy-contract.mjs";
import { readMkvMp4TimelineBoxes } from "./mkv-mp4-timeline-boxes.mjs";
import { compareMkvGapAwareVideoPackets } from "./mkv-gap-aware-video-fidelity.mjs";
import { probeMkvVideoPackets } from "./mkv-streaming-video-fidelity.mjs";
import { compareMkvSustainedAac, probeMkvSustainedAac } from "./mkv-sustained-aac-fidelity.mjs";
import { decodeFreshProtectedVideo } from "./mkv-full-video-decode.mjs";
import { protectedCompleteVideoReference } from "./mkv-startup-core-reference.mjs";
import { readPriorCompleteProtectedVideo, canInheritCompleteProtectedVideo } from "./mkv-header-protected-reference.mjs";

export function checkOriginalHevcMov(context) {
  assert.ok(context.report.staged.hevc);
  return checkOriginalVideo(context, {
    name: "test.mov", profileId: "mkv-to-mov", quotaGiB: 4, heapMiB: 24,
    audioPlan: /Copy.*AAC|AAC.*copied/is, videoPlan: /HEVC.*copied without decoding/is,
    bind: bindProtectedMovOutputValidationBacking, validate: validateOriginalIso,
  });
}

// Keep source metadata private. Only record whether the represented
// values agree, not original titles, dates or user-entered text.
export function compareMovTags(source, out) {
  const tag = (s, key) => Object.entries(s.tags ?? {}).find(([k]) => k.toLowerCase() === key)?.[1];
  const same = (a, b, key) => tag(a, key) === undefined ? null : tag(a, key) === tag(b, key);
  const seconds = f => Math.floor(Date.parse(tag(f, "creation_time")) / 1000);
  return {
    title: same(source.format, out.format, "title"),
    creationTimeToSecond: seconds(source.format) === seconds(out.format),
    website: same(source.format, out.format, "website"),
    streamTitles: out.streams.map((s, i) => same(source.streams[i], s, "title")),
    roles: out.streams.map((s, i) => ({
      original: [source.streams[i].disposition.default, source.streams[i].disposition.forced],
      written: [s.disposition.default, s.disposition.forced],
    })),
  };
}

export async function validateOriginalIso(runtime, original, source, file, job) {
  const mp4 = job.profileId === "mkv-to-mp4-hevc";
  const options = { cwd: runtime.directory, env: runtime.env, windowsHide: true,
    timeout: 600000, timeoutMs: 600000, maxBuffer: 1048576 };
  const run = async (app, args) => {
    const { stdout, stderr } = await promisify(execFile)(app, ["-v", "error", ...args], options);
    assert.equal(stderr.trim(), "");
    return stdout.trim();
  };
  const out = JSON.parse(await run("ffprobe", ["-show_format", "-show_streams", "-show_chapters",
    "-show_data_hash", "sha256", "-of", "json", file]));
  const proof = job.validation = {
    brand: out.format.tags?.major_brand, seconds: Number(out.format.duration),
    tags: compareMovTags(source, out),
    streams: out.streams.map(s => ({ codec: s.codec_name, start: s.start_time, duration: s.duration,
      language: s.tags?.language ?? null, configuration: s.extradata_hash, frameRate: s.r_frame_rate })),
  };
  assert.equal(proof.brand, mp4 ? "iso5" : "qt  ");
  proof.timeline = await readMkvMp4TimelineBoxes(file, { protectedPrefix: true });
  const bytes = job.metrics.outputBytes;
  const failures = proof.failures = [];
  const check = async (name, fn) => {
    try { await fn(); }
    catch (error) { failures.push(name + ": " + error.message.slice(0, 380)); }
  };
  await check("structure", async () => {
    proof.structure = assertMkvProtectedOutput(source, out, job.warnings, bytes);
    assert.ok(proof.structure.durationDeltaSeconds < 0.05);
    assert.equal(out.streams[0].has_b_frames, source.streams[0].has_b_frames);
    const config = JSON.parse(await run("ffprobe", ["-show_streams", "-show_data_hash", "sha256",
      "-show_entries", "stream=index,extradata_hash:stream_tags=:stream_disposition=", "-of", "json", original]));
    for (const [index, s] of proof.streams.entries()) {
      assert.match(s.configuration, /^SHA256:[a-f0-9]{64}$/);
      assert.equal(s.configuration, config.streams[index].extradata_hash, "Codec initialization changed");
    }
  });
  await check("video", async () => {
    proof.video = await compareMkvGapAwareVideoPackets(probeMkvVideoPackets(original, 0, options),
      probeMkvVideoPackets(file, 0, options),
      { sourceIndex: 0, outputIndex: 0, sourceReorderDepth: source.streams[0].has_b_frames });
    assert.equal(proof.video.packets, mkvProtectedCopy.videoPackets);
    assert.ok(proof.video.maximumDefaultDurationDifferenceUs <= 1000);
    assert.equal(proof.video.maximumPtsDeltaUs, 0);
    assert.equal(proof.video.maximumDtsDeltaUs, 0);
  });
  await check("audio", async () => {
    proof.audio = await compareMkvSustainedAac(probeMkvSustainedAac(original, options), probeMkvSustainedAac(file, options));
    assert.equal(proof.audio.packets, 289221);
    assert.equal(proof.audio.initialSkipSamples, mkvProtectedCopy.primingSamples);
    assert.equal(proof.timeline.tracks[1].edits[0].mediaTimeTicks, "5058");
  });
  console.log(JSON.stringify({ fullIsoBytes: bytes, videoPackets: proof.video?.packets,
    audioPackets: proof.audio?.packets, firstSkip: proof.audio?.initialSkipSamples, tags: proof.tags, failures }));
  assert.deepEqual(failures, []);
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file, { highWaterMark: 262144 })) hash.update(chunk);
  proof.sha256 = hash.digest("hex");
  proof.pcm = await run("ffmpeg", ["-nostdin", "-xerror", "-threads", "1", "-i", file,
    "-map", "0:a:0", "-c:a", "pcm_s16le", "-f", "hash", "-hash", "sha256", "-"]);
  assert.equal(proof.pcm, "SHA256=fb471aa05453872ec23aa688a15c4bc79657826a08edb26b7f42aea311286f43");
  if (mp4) {
    const prior = readPriorCompleteProtectedVideo(await readFile(new URL("../../" + protectedCompleteVideoReference.file, import.meta.url)));
    if (canInheritCompleteProtectedVideo(prior, bytes, proof.sha256)) {
      proof.inheritedVideo = prior;
      proof.passed = true;
      console.log("PCM matches. Entire MP4 matches previously decoded file byte for byte.");
      return;
    }
  }
  console.log("Audio PCM matches. Starting complete independent HEVC decode.");
  try {
    proof.completeVideo = await decodeFreshProtectedVideo(file, {
      cwd: process.cwd(), env: runtime.env, expectedOutputBytes: bytes,
      onProgress: step => console.log(JSON.stringify(step)),
    });
  } catch (error) {
    proof.completeVideo = error.mkvFullDecodeEvidence ?? { status: "incomplete" };
    throw error;
  }
  proof.passed = true;
}
