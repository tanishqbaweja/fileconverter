// Exercise the public MKV H.264/AAC packet-copy paths. Decode and inspect
// the finished browser handles in place. No native conversion or extra copy.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, open, readFile, statfs } from "node:fs/promises";
import { createReadStream } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { setTimeout as pause } from "node:timers/promises";
import { settleTree } from "./protected-mkv-mov.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";
import { selectOwnedLocalBrowserFile } from "./select-owned-local-browser-file.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./cancel-browser-conversion-before-cleanup.mjs";
import { assertOpfsOutputValidationBackingUnchanged, bindOpfsOutputValidationBacking, bindLargeAudioOutputValidationBacking, bindScaledAvcOutput, bindNearTenAvcOutput } from "./opfs-output-validation-backing.mjs";
import { generateAvcScale, inspectScaleIndex, nearTenPreflight } from "./mkv-avc-scale.mjs";
import { armLateWrite, checkLateStop, checkSlotReference, slotContent } from "./mkv-avc-slot-recovery.mjs";
import { readMkvMp4TimelineBoxes } from "./mkv-mp4-timeline-boxes.mjs";
import { boundedNativeLines, parseCompactAacPacket } from "./bounded-native-lines.mjs";
import { compareMkvSustainedAac } from "./mkv-sustained-aac-fidelity.mjs";
import { probeMkvVideoPackets, compareMkvVideoPackets } from "./mkv-streaming-video-fidelity.mjs";
import { complexMkvFixture, bframeMkvFixture, positiveBFrameMkvFixture, assertBFrameMkvSource } from "./mkv-complex-fidelity.mjs";
import { compareMkvGapAwareVideoPackets } from "./mkv-gap-aware-video-fidelity.mjs";
import { validateComplexFragmentedTimeline } from "./mkv-complex-presentation-timeline.mjs";
import { isoQuery } from "./stage-mkv-iso-clock.mjs";
import { chapterInput, inspectChapterList, chapterThreshold, armChapterRejection, checkChapterStop } from "./avc-chapter-stress.mjs";

const options = runtime => ({ cwd: runtime.directory, env: runtime.env, windowsHide: true, timeout: 30000, maxBuffer: 131072 });
async function inspect(runtime, input, scaled = false) {
  const run = async (cmd, args) => {
    const opts = options(runtime);
    if (scaled) opts.timeout = 600000;
    const { stdout, stderr } = await promisify(execFile)(cmd, ["-v", "error", ...args], opts);
    assert.equal(stderr.trim(), "");
    return stdout.trim();
  };
  const info = JSON.parse(await run("ffprobe", ["-count_packets", "-show_entries",
    "stream=index,codec_name,codec_type,sample_rate,channels,nb_read_packets,start_time,width,height,r_frame_rate:stream_tags=language:stream_side_data=rotation:format=size,duration:format_tags=major_brand",
    "-of", "json", input]));
  const streams = info.streams.filter(s => ["video", "audio"].includes(s.codec_type));
  for (const s of streams) {
    const hash = async codec => {
      const result = await run("ffmpeg", ["-nostdin", "-xerror", "-threads", scaled && s.codec_type === "video" ? "4" : "1", "-noautorotate", "-i", input,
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

async function stressSource(runtime,chapterSeries) {
  // Deterministic signals only. No native user-file or output conversion.
  const name = "within-test-timing-stress.mkv", file = path.join(runtime.directory, name);
  const recipe = ["-v", "error", "-nostdin", "-n", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=25:duration=72",
    "-f", "lavfi", "-i", "aevalsrc=0.25*sin(440*2*PI*t)|0.4*sin(740*2*PI*t):s=48000:d=72",
    ...(chapterSeries ? await chapterInput(runtime) : []),
    "-c:v", "libx264", "-threads:v", "1", "-preset", "ultrafast", "-bf", "0", "-g", "25", "-sc_threshold", "0",
    "-b:v", "18M", "-minrate", "18M", "-maxrate", "18M", "-bufsize", "36M", "-x264-params", "nal-hrd=cbr:force-cfr=1",
    "-c:a", "aac", "-threads:a", "1", "-b:a", "192k", "-metadata:s:a:0", "language=eng",
    "-fflags", "+bitexact", "-f", "matroska"];
  await promisify(execFile)("ffmpeg", [...recipe, file], { ...options(runtime), timeout: 120000 });
  const facts = await inspect(runtime, file);
  assert.deepEqual(facts.codecs, ["h264", "aac"]);
  assert.equal(facts.streams[1].startup.skip, 1024);
  assert.equal(Number(facts.streams[0].nb_read_packets), 1800);
  assert.ok(Number(facts.format.size) > 147131073 && Number(facts.format.size) <= 256 * 1048576);
  const chapters = chapterSeries ? {chapters:await inspectChapterList(file,options(runtime))} : {};
  return [{ name, recipe, fixture: "synthetic-720p-stereo", sha256: await hashFile(file), facts, stress: true, ...chapters }];
}

export async function prepareScaleAac(runtime, startupOnly = false, slot = false, nearTen = false, chaptered = false, report = null) {
  const input = await generateAvcScale(runtime, startupOnly, slot, nearTen, chaptered);
  if (chaptered) {
    // Keep generation evidence even if the fixture itself is rejected.
    report.chapterPreflight = {bytes:input.chapterFixtureBytes,sha256:input.sha256,seconds:input.seconds};
    const {checkRawChapterFile}=await import("./avc-chapter-stress.mjs");
    const file=path.join(runtime.directory,input.name);
    input.guard=await checkRawChapterFile(file,input.chapterFixtureBytes);
    report.chapterPreflight.guard=input.guard;
    input.chapters=await inspectChapterList(file,{...options(runtime),timeout:600000},false,input.seconds);
    assert.equal(input.guard.chapters.count,input.chapters.count);
    assert.equal(input.guard.chapters.endMs,input.chapters.endMs);
    console.log(JSON.stringify({phase:"chapter-source-verified",...report.chapterPreflight}));
    input.fixture="synthetic-720p-chapters-5gb";
  }
  const facts = await inspect(runtime, path.join(runtime.directory, input.name), true);
  assert.deepEqual(facts.codecs, ["h264", "aac"]);
  const [v, a] = facts.streams;
  assert.deepEqual([v.width, v.height, v.r_frame_rate, Number(v.nb_read_packets)], [1280, 720, "25/1", input.seconds * 25]);
  assert.deepEqual([a.startup.skip, a.channels, a.sample_rate, a.tags.language], [1024, 2, "48000", "eng"]);
  assert.ok(Math.abs(Number(facts.format.duration) - input.seconds) < 0.05);
  return [{ ...input, facts }];
}

export async function prepareIsoAac(root, runtime, variable = false, stress = false, offline = false, avcMp4 = false, chapterSeries = false) {
  assert.ok(!offline || (!variable && !stress));
  assert.ok(!chapterSeries || (stress && avcMp4 && !variable));
  if (stress) return stressSource(runtime,chapterSeries);
  const inputs = [];
  const pinned = [complexMkvFixture, bframeMkvFixture, positiveBFrameMkvFixture];
  if (avcMp4 && variable) {
    const name = "within-test-timing-basic.mkv", file = path.join(runtime.directory, name);
    await copyFile(path.join(root, "fixtures/media/remux-source.mkv"), file);
    const facts = await inspect(runtime, file);
    assert.deepEqual(facts.codecs, ["h264", "aac"]);
    assert.equal(facts.streams[1].startup.skip, 1024);
    inputs.push({ name, fixture: "remux-source", sha256: await hashFile(file), facts, variable: false });
  }
  const fixtures = offline ? ["remux-source"] : variable ? pinned.map(f => path.basename(f.file, ".mkv")) :
    ["remux-source", "complex-remux-source", "within-test-h264-bframes"];
  for (const [ordinal, fixture] of fixtures.entries()) {
    const name = "within-test-timing-" + inputs.length + ".mkv";
    const file = path.join(runtime.directory, name);
    await copyFile(path.join(root, "fixtures/media", fixture + ".mkv"), file);
    const sha256 = await hashFile(file);
    if (variable) assert.equal(sha256, pinned[ordinal].sha256);
    const facts = await inspect(runtime, file);
    assert.deepEqual(facts.streams.map(s => s.codec_name), variable || inputs.length ? ["h264", "aac", "aac"] : ["h264", "aac"]);
    for (const s of facts.streams.slice(1)) assert.equal(s.startup.skip, 1024);
    inputs.push({ name, fixture, sha256, facts, variable });
  }
  return inputs;
}

// Read serialized sizes, not payloads. Every tfra absolute position must
// point to a real moof, including entries for the secondary soundtrack.
async function checkIndexes(file, size, scaled = false, nearTen = false, chaptered = false) {
  const reader = await open(file, "r"), moofs = new Set(), headers = [];
  try {
    if (scaled) return await inspectScaleIndex(reader, size, nearTen, chaptered);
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

async function verifyVariableTimeline(runtime, input, source, file, job) {
  // This separate check is limited to the existing hash-pinned 72-frame
  // two-track audio fixtures. No file-sized buffers or general VFR waiver.
  const v = job.validation;
  const opts = { ...options(runtime), maxBuffer: 512 * 1024 };
  const probe = async (name, args) => JSON.parse((await promisify(execFile)("ffprobe",
    ["-v", "error", ...args, "-of", "json", name], opts)).stdout);
  const facts = f => probe(f, ["-show_format", "-show_streams", "-show_chapters"]);
  const packets = async f => (await probe(f, ["-show_packets", "-show_entries",
    "packet=stream_index,pts_time,dts_time,duration_time,data_hash:packet_side_data=side_data_type,skip_samples,discard_padding",
    "-show_data_hash", "sha256"])).packets.filter(p => p.stream_index < 3);
  const hashes = f => f.streams.map(s => s.index + "," + s.codec_type[0] + ",SHA256=" + s.decoded).join("\n");
  const sourceProbe = await facts(source), outputProbe = await facts(file);
  if (job.chapterTrial) {
    const ranges = probe => probe.chapters.map(c => [c.start_time,c.end_time,c.tags?.title]);
    const original = ranges(sourceProbe);
    const copied = ranges(outputProbe);
    v.chapters = {original,copied,track:outputProbe.streams[3]?.codec_tag_string};
    assert.deepEqual(original,[["0.000000","2.000000","Opening"],["2.000000","4.000000","Closing"]]);
    assert.deepEqual(copied,original);
    assert.equal(v.chapters.track,"text");
    assert.equal(outputProbe.streams[3].codec_type,"data");
    assert.equal(v.timeline.tracks.length,4);
    assert.equal(v.timeline.tracks[3].timeScale,1000);
    assert.equal(v.timeline.tracks[3].firstFragmentDecodeTimeTicks,"0");
    assert.ok(!job.warnings.some(w=>/chapter.*exclu/i.test(w)));
  }
  const sourcePackets = await packets(source), outputPackets = await packets(file);
  if (input.sha256 !== complexMkvFixture.sha256) assertBFrameMkvSource(sourceProbe, sourcePackets);
  assert.equal(sourceProbe.streams[0].has_b_frames, outputProbe.streams[0].has_b_frames);
  v.intervals = await compareMkvGapAwareVideoPackets(probeMkvVideoPackets(source, 0, opts), probeMkvVideoPackets(file, 0, opts),
    { sourceIndex: 0, outputIndex: 0, sourceReorderDepth: sourceProbe.streams[0].has_b_frames });
  v.presentation = validateComplexFragmentedTimeline({
    sourceProbe, outputProbe, sourcePackets, outputPackets, sourceDecodedHashes: hashes(input.facts), outputDecodedHashes: hashes(v),
    serializedTimeline: job.chapterTrial ? {...v.timeline,tracks:v.timeline.tracks.slice(0,3)} : v.timeline,
    requirePositiveStart: input.sha256 === positiveBFrameMkvFixture.sha256,
  });
  for (const k of ["pix_fmt", "display_aspect_ratio", "sample_aspect_ratio", "color_range",
    "color_space", "color_transfer", "color_primaries", "chroma_location"])
    assert.equal(sourceProbe.streams[0][k], outputProbe.streams[0][k]);
  for (const k of job.chapterTrial ? ["subtitle","attachment"] : ["subtitle", "attachment", "chapter"])
    assert.ok(job.warnings.some(w => w.toLowerCase().includes(k)));
  if (!job.chapterTrial) assert.deepEqual(outputProbe.chapters, []);
  assert.deepEqual(outputProbe.streams.slice(1).map(s => s.disposition.default), job.chapterTrial ? [1,0,0] : [1,0]);
  if (job.extension === "mov" || job.extension === "mp4") {
    assert.equal(outputProbe.format.tags.title, "Within complex remux fixture");
    assert.equal(outputProbe.format.tags.comment, "Deterministic multi-stream metadata");
  }
}

async function validate(job, runtime, input, source, file) {
  const v = job.validation = await inspect(runtime, file, input.scaled);
  const expected = input.facts.streams;
  assert.equal(Number(v.format.size), job.metrics.outputBytes);
  const codecs = expected.map(s => s.codec_name);
  if (job.chapterTrial) codecs.push("bin_data");
  assert.deepEqual(v.codecs, codecs);
  assert.match(v.format.tags.major_brand, job.extension === "mov" ? /^qt  $/ :
    job.extension === "mp4" ? /^(?:iso[m2-9]|mp4[12])$/ : /^3g/);
  v.timeline = await readMkvMp4TimelineBoxes(file, input.scaled ? { scalingPrefix: true } : { sustained: Boolean(input.stress) });
  if (input.scaled) {
    assert.equal(v.streams[0].r_frame_rate, expected[0].r_frame_rate);
    assert.ok(Math.abs(job.metrics.outputBytes - Number(input.facts.format.size)) < Number(input.facts.format.size) * 0.01);
  }
  if (input.stress) {
    if (input.probes) assert.ok(job.metrics.outputBytes > 8 * 1048576 && input.seconds === 2);
    else assert.ok(job.metrics.outputBytes > 147131073);
    assert.ok(Math.abs(Number(v.format.duration) - Number(input.facts.format.duration)) < 0.05);
    v.sha256 = await hashFile(file);
  }
  v.index = await checkIndexes(file, Number(v.format.size), input.scaled, input.nearTen, !!input.chapters);
  assert.deepEqual(v.index.tracks.map(t => t.id), v.timeline.tracks.map(t => t.id));
  v.errors = [];
  const opts = options(runtime);
  if (input.chapters) {
    assert.ok(job.chapterTrial && input.stress && !input.variable);
    v.chapters = await inspectChapterList(file,input.scaled ? {...opts,timeout:600000} : opts,true,input.seconds);
    for (const [k,value] of Object.entries(input.chapters)) assert.equal(v.chapters[k],value);
    assert.equal(v.timeline.tracks.length,3);
    assert.equal(v.timeline.tracks[2].kind,"text");
    assert.equal(v.timeline.tracks[2].timeScale,1000);
    assert.equal(v.timeline.tracks[2].firstFragmentDecodeTimeTicks,"0");
    assert.ok(!job.warnings.some(w=>/chapter.*exclu/i.test(w)));
  }
  if (input.variable) await verifyVariableTimeline(runtime, input, source, file, job);
  for (const [label, input] of [["before", source], ["after", file]]) {
    const preview = v[label] = [];
    for await (const { pts, dts, duration } of probeMkvVideoPackets(input, 0, opts)) {
      preview.push([pts, dts, duration]);
      if (preview.length === 8) break;
    }
  }
  for (const [i, before] of expected.entries()) {
    const after = v.streams[i];
    for (const key of ["index", "width", "height", "sample_rate", "channels", "nb_read_packets", "aac", "decoded"])
      if (before[key] !== after[key]) v.errors.push("Stream " + i + ": changed " + key);
    if (before.tags?.language && before.tags.language !== after.tags?.language) v.errors.push("Stream " + i + ": changed language");
    if ((before.side_data_list?.[0]?.rotation ?? 0) !== (after.side_data_list?.[0]?.rotation ?? 0)) v.errors.push("Changed rotation");
    if (i && v.timeline.tracks[i].edits.at(-1)?.mediaTimeTicks !== String(before.startup.skip))
      v.errors.push("Stream " + i + ": missing AAC edit");
    if (i === 0 && input.variable) {
      // The validated physical decode intervals and terminal presentation
      // end above are mandatory. Also retain the nominal-field difference.
      assert.ok(v.presentation && v.intervals.everyOutputIntervalCheckedAgainstAdjacentDts);
      v.nominalDurationDifferenceUs = v.intervals.maximumDefaultDurationDifferenceUs;
      continue;
    }
    try {
      after.packetProof = i ? await compareMkvSustainedAac(audioPackets(source, i, opts), audioPackets(file, i, opts))
        : await compareMkvVideoPackets(probeMkvVideoPackets(source, 0, opts), probeMkvVideoPackets(file, 0, opts), { sourceIndex: 0, outputIndex: 0 });
    } catch (e) { v.errors.push("Stream " + i + ": " + e.message.slice(0, 220)); }
  }
}

async function verifiedStress(report) {
  const { file, digest: expected } = report.referencePin;
  assert.match(file, report.chapterSeries ? /^evidence\/\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-avc-chapters\.json$/ :
    report.avcMp4 ? /^evidence\/\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-mkv-avc-mp4\.json$/ :
    /^evidence\/\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-mkv-iso-aac\.json$/);
  const data = await readFile(new URL("../../" + file, import.meta.url));
  const digest = createHash("sha256").update(data).digest("hex");
  assert.equal(digest, expected);
  const prior = JSON.parse(data);
  if (report.chapterSeries) {
    assert.equal(prior.status,"passed-private-avc-chapters-stress");
    assert.ok(report.avcChapters && prior.avcChapters && prior.avcMp4 && prior.staged.privateOnly);
    assert.deepEqual(report.staged,prior.staged);
    assert.ok(prior.jobs.every(j=>j.chapterTrial && j.validation.chapters.packets===255 &&
      j.memory.incrementalPrivateMiB<=250 && j.memory.unavailableSamples===0 && j.cleanupAboveIdleMiB<=96));
  } else {
    assert.equal(prior.status, report.avcMp4 ? "passed-release-mkv-avc-mp4-stress" : "passed-release-mkv-iso-stress");
    assert.ok(prior.staged.directReleaseAssets);
    if (report.avcMp4) assert.ok(prior.avcMp4 && prior.staged.avcMp4);
  }
  assert.ok(prior.birthCleanup.allObservedBirthsAbsent && prior.ownedRuntimeRemoved);
  assert.deepEqual(prior.forbiddenRequests, []);
  assert.deepEqual(prior.failures, []);
  assert.deepEqual(prior.sourcePins, report.sourcePins);
  assert.equal(prior.jobs.length, report.avcMp4 ? 3 : 6);
  assert.ok(prior.jobs.every(j => j.state === "complete" && !j.validation.errors.length && j.outputRemoved));
  assert.deepEqual(report.inputs, prior.inputs);
  assert.deepEqual(report.staged.build, prior.staged.build);
  assert.deepEqual(report.browser, prior.browser);
  assert.notEqual(report.browserBirth.createdAt, prior.browserBirth.createdAt);
  for (const path of ["workers/conversion.worker.ts", "workers/media-remux.ts", "app/converter/ConverterApp.tsx",
    "lib/media-conversion-plan.ts", "lib/mkv-iso-clock-qualification.ts"])
    assert.equal(report.sourcePins[path], prior.sourcePins[path]);
  report.stressReference = { file, digest };
  return prior.jobs;
}

export async function checkIsoAac({ runtime, page, profile, report, samples, drain, baseURL, offline, slotMonitor }) {
  const reference = report.isoRecovery ? await verifiedStress(report) : null;
  report.loaded = await settleTree(drain, samples);
  const capture = async phase => {
    if (!slotMonitor) return;
    const shot = await slotMonitor.capture(phase);
    shot.storage = await page.evaluate(async () => {
      const {usage,quota} = await navigator.storage.estimate();
      return { usage:usage ?? null, quota:quota ?? null };
    });
    await drain();
  };
  if (slotMonitor) {
    assert.equal(report.inputs.length,1);
    if (report.slotRecovery) {
      assert.deepEqual(report.slotRecovery,slotContent);
      await checkSlotReference(report);
    }
    if (report.wideReference) {
      assert.ok(report.staged.directReleaseAssets && !report.inputs[0].slotControl);
      assert.equal(report.inputs[0].sha256,report.wideReference.source);
      assert.equal(report.probeTrial,"wide-release");
    } else if (report.chapterSeries) {
      assert.ok(report.inputs[0].chapters && report.staged.privateOnly && report.avcChapters);
    } else assert.ok(report.inputs[0].slotControl && report.staged.directReleaseAssets);
    if (report.releaseAdmission || report.wideReference) {
      assert.ok(report.serverLaunch.arguments.includes("dist/server/wrangler.json"));
      assert.ok(!report.staged.privateOnly && !report.staged.trialPolicySha256);
    } else assert.ok(report.staged.privateOnly);
    await capture("loaded");
  }
  report.jobs = [];
  const rounds = report.isoRounds ?? 1;
  const chapterScale = report.chapterSeries==="scale";
  const chapterRecovery = chapterScale || report.chapterSeries==="recovery";
  const lateRecovery = Boolean(report.slotRecovery || report.wideReference || chapterRecovery);
  const threshold = chapterRecovery && !chapterScale ? chapterThreshold : slotContent.threshold;
  assert.ok(rounds === 1 || rounds === 3);
  const sequence = report.writePair ? report.writePair.order.map(() => "save") : offline ? ["online", "offline"] :
    reference || lateRecovery ? ["fresh", "cancel", "save", "reject", "save"] : Array(rounds).fill("save");
  const extensions = report.avcMp4 ? ["mp4"] : ["mov", "3gp"];
  for (const [index, action] of sequence.entries()) for (const input of report.inputs) for (const extension of extensions) {
    const round = index + 1;
    if (slotMonitor) {
      const disk = await statfs(runtime.directory);
      assert.ok(disk.bavail * disk.bsize >= (input.nearTen ? 20 : 12) * 1024 ** 3);
      if (chapterScale) {
        const estimate = await page.evaluate(async () => {
          const {usage,quota}=await navigator.storage.estimate();
          return {usage,quota};
        });
        assert.ok(estimate.usage===0 && estimate.quota>Number(input.facts.format.size)*1.1);
        (report.trialStorage ??= []).push(estimate);
      }
      if (input.nearTen) {
        const estimate = await page.evaluate(async () => {
          const {usage,quota} = await navigator.storage.estimate();
          return {usage,quota};
        });
        (report.trialStorage ??= []).push(nearTenPreflight(estimate,Number(input.facts.format.size)));
      }
      const origin = await page.evaluate(() => performance.timeOrigin);
      report.tabOrigin ??= origin;
      assert.equal(origin, report.tabOrigin);
    }
    if (action === "offline" && extension === extensions[0] && input === report.inputs[0]) await offline.disconnect();
    if (reference && !chapterRecovery && index >= 3 && extension === extensions[0])
      await page.goto(baseURL + isoQuery + (action === "reject" ? "&fault=write" : ""));
    const source = path.join(runtime.directory, input.name);
    const name = input.name.replace(/mkv$/, extension);
    const job = { round, action, fixture: input.fixture, extension, id: report.avcMp4 ? "mkv-to-mp4-avc" : "mkv-to-" + extension };
    if (report.writePair) {
      job.writer = report.writePair.order[index];
      assert.ok(report.avcMp4 && input.stress && !input.scaled && ["slot","current"].includes(job.writer));
      await page.goto(baseURL + isoQuery + (job.writer === "current" ? "&mkv-direct=avc-baseline" : ""));
    }
    report.jobs.push(job);
    await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready");
    if ((input.stress || offline) && report.jobs.length > 1) {
      await page.getByTestId("file-input").evaluate(node => { node.value = ""; });
    }
    job.selection = await selectOwnedLocalBrowserFile(page, source, runtime.directory, offline?.picker);
    if (action === "offline") await offline.checkPhase(extension + " selected");
    await page.getByTestId("media-inspection-status").getByText(/These stream facts came from bounded local header reads/).waitFor({ state: "attached" });
    if ((report.releaseAdmission || report.wideReference) && index===0) {
      await page.waitForFunction(id => document.querySelector('[data-testid="format-select"]')?.value===id,job.id);
      job.automatic = true;
    } else await page.getByTestId("format-select").selectOption(job.id);
    assert.equal(await page.getByTestId("format-select").inputValue(), job.id);
    if (report.probeTrial==="wide-picker" || report.probeTrial==="wide-release") {
      const notice=page.getByTestId("mkv-startup-timing");
      if (input.probes || input.scaled) {
        job.startupNotice=await notice.innerText({timeout:8000});
        assert.match(job.startupNotice,/5 MB.*without re-encoding/);
      } else assert.equal(await notice.count(),0);
    }
    if (report.wideReference) {
      job.startupNotice = await page.getByTestId("mkv-startup-timing").innerText({timeout:8000});
      assert.match(job.startupNotice,/first 3 H.264 blocks fill the 2 MiB timing window/i);
      assert.doesNotMatch(await page.getByTestId("format-select").locator("option:checked").innerText(),/private/i);
      const free = await page.evaluate(async () => {
        const {usage,quota}=await navigator.storage.estimate();
        return {usage,quota};
      });
      assert.ok(free.usage===0 && free.quota-free.usage>Number(input.facts.format.size)*1.1);
      job.storageBefore=free;
    }
    if (report.releaseAdmission || report.wideReference) {
      job.disclosure = await page.getByTestId("mkv-avc-large-copy").innerText();
      assert.match(job.disclosure,/without re-encoding.*background services/is);
    }
    job.plan = await page.getByTestId("media-conversion-plan").innerText();
    assert.match(job.plan, /copy.*AAC/is);
    if (report.avcChapters && (input.variable || input.chapters)) {
      assert.ok(report.staged.privateOnly && extension==="mp4" && report.avcMp4);
      assert.match(job.plan,/private MP4 test.*255 consecutive/is);
      job.chapterTrial = true;
    }
    const button = page.getByTestId("convert-button");
    assert.ok(await button.isEnabled());
    if (lateRecovery && action === "reject")
      job.rejectAt = chapterRecovery ? await armChapterRejection(page,baseURL,chapterScale) : await armLateWrite(page,baseURL);
    if (action === "offline") await offline.checkPhase(extension + " ready");
    await drain();
    let seen = samples.length;
    job.start = Date.now();
    try {
      await button.click({ timeout: 10000 });
      if (action === "cancel" && !lateRecovery) {
        const observed = await page.waitForFunction(() => {
          const s = window.__WITHIN_TEST__.getState();
          const saved = (s.metrics?.outputBytes ?? 0) - (s.metrics?.queuedBytes ?? 0);
          return s.jobState === "running" && saved >= 1048576 ? saved : null;
        }, undefined, { timeout: 10000 });
        job.acknowledged = await observed.jsonValue();
        await observed.dispose();
        await page.getByRole("button", { name: "Cancel safely", exact: true }).click({ timeout: 5000 });
      }
      let state;
      do {
        await pause(300);
        state = await page.evaluate(() => window.__WITHIN_TEST__.getState());
        job.metrics = state.metrics;
        job.state = state.jobState;
        job.error = state.error;
        if (["complete", "error", "cancelled"].includes(job.state)) job.end = Date.now();
        if (slotMonitor && !job.end && !job.writing && job.metrics?.outputBytes > 1048576) {
          job.writing = job.metrics.outputBytes;
          await capture(round+"-writing");
        }
        await drain();
        assert.deepEqual(report.forbiddenRequests, []);
        if (input.scaled || report.chapterSeries) {
          for (; seen < samples.length; ++seen) {
            const row = samples[seen], t = Date.parse(row.timestamp);
            if (t < job.start || t > (job.end ?? Infinity) || row.privateBytes === null) continue;
            if (!job.livePeak || row.privateBytes > job.livePeak.privateBytes) job.livePeak = row;
            job.liveIncrementMiB = (job.livePeak.privateBytes - report.blank.privateBytes) / 1048576;
            if (job.liveIncrementMiB > 250) {
              job.stoppedAt = Date.now();
              throw new Error("Scaled AVC full process tree exceeded 250 MiB");
            }
          }
          if (lateRecovery && action === "cancel" && !job.acknowledged && job.state === "running" &&
              job.metrics?.outputBytes >= threshold) {
            job.acknowledged = job.metrics.outputBytes;
            job.cancelAt = Date.now();
            await page.getByRole("button", { name: "Cancel safely", exact: true }).click({ timeout: 5000 });
          }
        }
        assert.ok(Date.now() - job.start < (input.scaled ? 420000 : 60000));
      } while (!job.end);
      job.warnings = state.warnings;
      if (slotMonitor) await capture(round+"-terminal");
      if (action === "offline") await offline.checkPhase(extension + " terminal");
      if (action === "cancel" || action === "reject") {
        assert.equal(job.state, action === "cancel" ? "cancelled" : "error", job.error ?? "Missing interruption");
        if (action === "reject") assert.match(job.error, /destination rejected a bounded write/i);
        else assert.ok(job.acknowledged >= 1048576);
        assert.deepEqual([job.metrics.queuedBytes, job.metrics.pendingOperations], [0, 0]);
        const life = job.metrics.mkvInputLifecycle;
        assert.ok(life.opened && life.opened === life.released && !life.releaseFailures);
        job.emptyOrAbsent = await page.evaluate(async n => {
          for await (const [entry, handle] of (await navigator.storage.getDirectory()).entries())
            if (entry !== n || handle.kind !== "file" || (await handle.getFile()).size !== 0) return false;
          return true;
        }, name);
        assert.ok(job.emptyOrAbsent);
        if (chapterRecovery) checkChapterStop(job,(reference ?? report.jobs)[0].metrics.outputBytes,chapterScale);
        else if (lateRecovery) checkLateStop(job);
        if (report.wideReference) assert.ok(job.metrics.outputBytes<5389027555);
        continue;
      }
      assert.equal(job.state, "complete", job.error ?? "Conversion incomplete");
      assert.deepEqual(state.batchOutputNames, [name]);
      assert.equal(state.opfsName, null);
      report.conversions++;
      const m = job.metrics;
      if (report.avcMp4) {
        if (job.writer !== "current") {
          const transfer = m.mkvOutputTransfer, pipe = transfer.pipeline;
          assert.deepEqual(transfer.avcSlot, {capacityBytes:262144, allocations:1, released:true});
          assert.equal(transfer.copiedBytes, m.outputBytes);
          assert.equal(pipe.completedBytes, m.outputBytes);
          assert.equal(pipe.submitted, pipe.completed);
          assert.ok(pipe.completed > 0 && !transfer.slotWorker && !transfer.borrowedBytes);
        } else assert.equal(m.mkvOutputTransfer, undefined);
        if (report.writePair) console.log(JSON.stringify({round, writer:job.writer, elapsedMs:m.elapsedMs, bytes:m.outputBytes}));
      }
      if (report.staged) {
        assert.deepEqual([m.peakWasmMemoryBytes, m.activeWorkerCount, m.sharedArrayBufferBytes], [32 * 1048576, 1, 4]);
        const life = m.mkvInputLifecycle;
        assert.ok(life.opened && life.opened === life.released && !life.releaseFailures);
        assert.deepEqual([m.audioInputTransport.peakInFlight, m.audioInputTransport.inFlight], [1, 0]);
      }
      assert.deepEqual([m.peakPendingOperations, m.queuedBytes, m.pendingOperations], [1, 0, 0]);
      for (const k of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"])
        assert.ok(m[k] > 0 && m[k] <= 262144);
      const bind = input.nearTen ? bindNearTenAvcOutput : input.scaled ? bindScaledAvcOutput :
        input.stress ? bindLargeAudioOutputValidationBacking : bindOpfsOutputValidationBacking;
      if (input.scaled) console.log(JSON.stringify({ phase: "saved", round, bytes: m.outputBytes, engineMs: m.elapsedMs }));
      const binding = await bind(page, profile, name, m.outputBytes);
      job.binding = binding.proof;
      const control = reference?.find(j => j.extension === extension) ?? (input.scaled && index > 0 ? report.jobs[0] : null);
      try {
        if (control && action === "save") {
          // Only after a fully decoded fresh run. Check every byte, the edits
          // and all index offsets again without decoding identical bytes.
          assert.equal(m.outputBytes, control.metrics.outputBytes);
          const sha256 = await hashFile(binding.file);
          assert.equal(sha256, control.validation.sha256);
          assert.deepEqual(await readMkvMp4TimelineBoxes(binding.file, input.scaled ? { scalingPrefix: true } : { sustained: true }), control.validation.timeline);
          assert.deepEqual(await checkIndexes(binding.file, m.outputBytes, input.scaled, input.nearTen, !!input.chapters), control.validation.index);
          job.validation = { sha256, identicalToDecodedControl: true, timelineAndIndexVerified: true, errors: [] };
        } else await validate(job, runtime, input, source, binding.file);
        if (offline) {
          job.validation.sha256 = await hashFile(binding.file);
          const first = report.jobs.find(j => j.extension === extension && j.fixture===job.fixture);
          assert.equal(job.validation.sha256, first.validation.sha256);
          if (report.probeTrial==="wide-picker" && input.probes)
            assert.equal(job.validation.sha256,"c148c721fc16a2945edd0f1f39914110544f472496c67fbe4d93c04c7583d312");
        }
        if (reference) assert.equal(job.validation.sha256, control.validation.sha256);
        if (report.wideReference) {
          assert.equal(job.validation.sha256,report.wideReference.output);
          assert.equal(m.outputBytes,5389027555);
        }
        if (report.slotRecovery) assert.equal(job.validation.sha256,slotContent.output);
      }
      finally { await assertOpfsOutputValidationBackingUnchanged(binding); }
      if (input.stress) {
        assert.deepEqual(job.validation.errors, []);
        assert.equal(job.validation.sha256, report.jobs.find(item => item.extension === extension && item.fixture===job.fixture).validation.sha256);
      }
    } finally {
      job.cleanup = await cancelBrowserConversionBeforeCleanup(page);
      if (slotMonitor && !job.end) {
        job.stopComplete = Date.now();
        job.terminalMetrics = await page.evaluate(() => window.__WITHIN_TEST__.getState().metrics);
        await capture(round+"-terminal");
      }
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
      if (slotMonitor) await capture(round+"-cleanup");
      if (report.wideReference || report.chapterSeries) {
        job.storageAfter = await page.evaluate(async ()=>(await navigator.storage.estimate()).usage);
        assert.equal(job.storageAfter,0);
      }
      if (job.end) job.memory = summarizeProtectedWindow(samples, { start: job.start, end: job.end }, report.blank.privateBytes);
      job.cleanupAboveIdleMiB = (job.after.privateBytes - report.loaded.privateBytes) / 1048576;
      assert.ok(job.cleanupAboveIdleMiB <= 96);
      if (job.memory) assert.equal(job.memory.unavailableSamples, 0);
      if (lateRecovery) console.log(JSON.stringify({phase:"cleanup",round,action,state:job.state,
        acknowledged:job.metrics?.outputBytes,peakMiB:job.memory?.incrementalPrivateMiB,cleanupMiB:job.cleanupAboveIdleMiB}));
    }
  }
  const completed = report.jobs.filter(j => j.state === "complete");
  assert.equal(completed.length, (reference || lateRecovery ? 3 : sequence.length) * report.inputs.length * extensions.length);
  assert.deepEqual(completed.flatMap(j => j.validation.errors.map(error => j.fixture + ":" + j.extension + ": " + error)), []);
}
