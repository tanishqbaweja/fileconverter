// Qualification only. Reuse the already decoded input solely after a
// whole-file match. Never substitute its earlier writer's memory or speed.
import assert from "node:assert/strict";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, lstat, open } from "node:fs/promises";
import { largeScalingReference, readLargeScalingReference } from "./mkv-large-scaling-reference.mjs";
import { createLargeMkvScalingSource, assertLargeScalingExtent } from "./mkv-large-scaling.mjs";
import { hashLocalFile } from "./linux-mkv-scale.mjs";
import { replayPackedMp4Series } from "./replay-hevc-mov-series.mjs";
import { checkOriginalVideo } from "./check-mkv-mpeg4-original.mjs";
import { checkHevcSlot } from "./check-hevc-mp4.mjs";
import { bindScalingMkvOutputValidationBacking } from "./opfs-output-validation-backing.mjs";
import { compareMkvGapAwareVideoPackets } from "./mkv-gap-aware-video-fidelity.mjs";
import { probeMkvVideoPackets } from "./mkv-streaming-video-fidelity.mjs";
import { compareMkvSustainedAac, probeMkvSustainedAac } from "./mkv-sustained-aac-fidelity.mjs";
import { readMkvMp4TimelineBoxes } from "./mkv-mp4-timeline-boxes.mjs";
import { inspectScaleIndex } from "./mkv-avc-scale.mjs";
import { hashDecodedMediaStream } from "./streamed-decoded-hash.mjs";

const root = path.resolve(import.meta.dirname,"../..");
const references = [
  ["evidence/2026-12-21T14-21-41-734Z-mkv-hevc-mp4-packed-repeats.json", "87ecbf3fa571b7c25d7f4b376393d298bf058dc068fd2df29018ac285dfa87b8"],
  ["evidence/2026-12-21T14-24-16-882Z-mkv-hevc-mp4-packed-recovery.json", "bc006b407dd6e93092a7a1b3595198682d167a77028cd3a50e1c0a8d2c8ad98d"],
];

export async function requirePackedOriginal(report) {
  const proofs = [];
  for (const [index, [file, pin]] of references.entries()) {
    const {report:r} = await replayPackedMp4Series(file,pin,index===1);
    assert.deepEqual(report.originalBefore,r.originalBefore);
    assert.deepEqual(report.staged.build,r.staged.build);
    assert.deepEqual(report.control,r.control);
    assert.deepEqual(report.browser,r.browser);
    for (const [name, digest] of Object.entries(r.sourcePins))
      if (/^(?:workers|app|lib)\//.test(name) || name === "scripts/lib/windows-census-monitor.mjs")
        assert.equal(report.sourcePins[name],digest,name);
    proofs.push({file,pin,conversions:r.conversions});
  }
  return proofs;
}

export async function scaleInputReference() {
  const data = await readFile(path.join(root,largeScalingReference.file));
  const previous = JSON.parse(data);
  const ref = readLargeScalingReference(data,previous.candidateBuild);
  const proof = previous.arms[0].cases[0].validation;
  return { file:ref.file, pin:ref.sha256, bytes:ref.sourceBytes, sha256:ref.sourceSha256,
    frames:ref.decodedFrames, audioPackets:proof.aac.packets,
    videoSha256:proof.sourceCompleteDecode.decodedVideoSha256, pcmSha256:proof.sourceCompleteDecode.decodedPcmSha256,
    sourceEndUs:proof.video.sourceEndUs,
    roles:proof.outputProbe.streams.map((s,i)=>[previous.fixture.sourceProbe.streams[i].disposition.default,s.disposition.default]) };
}

export async function prepareHevcScale(runtime,report) {
  assert.ok(["5gb","5gb-series"].includes(report.packedHevc));
  report.packedOriginal = await requirePackedOriginal(report);
  const reference = await scaleInputReference();
  const fixture = await createLargeMkvScalingSource(runtime);
  const {file,...info} = fixture;
  const stat = await lstat(file);
  assert.equal(stat.size,reference.bytes);
  assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.blocks * 512 >= stat.size);
  assert.equal(await hashLocalFile(file), reference.sha256);
  report.fixture = {...info,sha256:reference.sha256,reference};
  console.log(JSON.stringify({authenticatedSourceBytes:stat.size,frames:reference.frames}));
}

export function checkHevcFixture(probe,reference) {
  assert.deepEqual(probe.streams.map(s=>s.codec_name),["hevc","aac"]);
  const [video,audio] = probe.streams;
  assert.deepEqual([video.profile,video.width,video.height,video.pix_fmt,video.r_frame_rate],["Main",1280,720,"yuv420p","24/1"]);
  assert.deepEqual([audio.profile,audio.sample_rate,audio.channels],["LC","48000",1]);
  assert.equal(probe.format.format_name,"matroska,webm");
  assert.equal(Number(probe.format.size),reference.bytes);
  assert.ok(Math.abs(Number(probe.format.duration)-reference.sourceEndUs/1e6)<0.05);
  assert.deepEqual(probe.chapters,[]);
}

async function validateScale(runtime, input, source, file, job, reference) {
  const bytes = job.metrics.outputBytes;
  assertLargeScalingExtent(bytes);
  const options = {cwd:root, env:runtime.env, windowsHide:true, timeoutMs:600000, timeout:600000, maxBuffer:1048576};
  const proof = job.validation = { bytes, sha256:await hashLocalFile(file) };
  const probe = async target => JSON.parse((await promisify(execFile)("ffprobe",
    ["-v","error","-show_format","-show_streams","-show_chapters","-show_data_hash","sha256","-of","json",target],options)).stdout);
  const out = await probe(file);
  assert.equal(Number(out.format.size),bytes);
  assert.equal(out.format.tags.major_brand,"iso5");
  assert.match(out.format.format_name,/mp4/);
  assert.deepEqual(out.chapters,source.chapters);
  assert.equal(out.streams.length,2);
  proof.durationDelta = Math.abs(Number(out.format.duration)-Number(source.format.duration));
  assert.ok(proof.durationDelta < 0.05);
  const config = await probe(input);
  proof.streams = out.streams.map((s,i)=>{
    for (const key of ["codec_name","profile","width","height","pix_fmt","sample_aspect_ratio","color_space","color_range",
      "color_transfer","color_primaries","channels","channel_layout","sample_rate","extradata_size","extradata_hash"])
      assert.equal(s[key],config.streams[i][key],key);
    // Pin both sides to the independently inspected single-track-per-kind
    // fixture. MKV has no defaults; MP4 enables both tracks by default.
    const defaults = [source.streams[i].disposition.default,s.disposition.default];
    assert.deepEqual(defaults,reference.roles[i]);
    assert.equal(s.disposition.forced,source.streams[i].disposition.forced);
    assert.equal(s.tags?.language ?? "und",source.streams[i].tags?.language ?? "und");
    assert.match(s.extradata_hash,/^SHA256:[a-f0-9]{64}$/);
    return {codec:s.codec_name,profile:s.profile,defaults,extradata:s.extradata_hash};
  });

  proof.timeline = await readMkvMp4TimelineBoxes(file,{scalingPrefix:true});
  assert.deepEqual(proof.timeline.tracks.map(t=>t.kind),["vide","soun"]);
  assert.ok(proof.timeline.tracks.every(t=>t.editListPresent && t.firstFragmentDecodeTimeTicks==="0"));
  const audio = proof.timeline.tracks[1];
  assert.equal(audio.timeScale,48000);
  assert.deepEqual(audio.edits.map(e=>e.mediaTimeTicks),["1024"]);
  const reader = await open(file,"r");
  try { proof.index = await inspectScaleIndex(reader,bytes); }
  finally { await reader.close(); }
  console.log(JSON.stringify({saved:bytes,sha256:proof.sha256,fragments:proof.index.fragments,
    seekEntriesBeyond4GiB:proof.index.tracks.map(t=>t.above4GiB)}));
  proof.video = await compareMkvGapAwareVideoPackets(probeMkvVideoPackets(input,0,options),
    probeMkvVideoPackets(file,0,options),{sourceIndex:0,outputIndex:0,sourceReorderDepth:source.streams[0].has_b_frames});
  const video = proof.video;
  assert.deepEqual([video.packets,video.outputEndUs,video.maximumPtsDeltaUs,video.maximumDtsDeltaUs,video.maximumIntervalErrorUs],
    [reference.frames,reference.sourceEndUs,0,0,0]);
  proof.aac = await compareMkvSustainedAac(probeMkvSustainedAac(input,options),probeMkvSustainedAac(file,options));
  assert.deepEqual([proof.aac.packets,proof.aac.initialSkipSamples,proof.aac.trailingDiscardSamples],[reference.audioPackets,1024,0]);
  console.log(JSON.stringify({videoPackets:video.packets,audioPackets:proof.aac.packets,validatingDecodedBytes:true}));
  const decode = {cwd:root, env:runtime.env, expectedFrames:video.packets, expectedSeconds:video.outputEndUs/1e6};
  proof.decodedVideo = await hashDecodedMediaStream(file,{...decode,kind:"video-1280x720-yuv420p",
    onProgress:p=>console.log(JSON.stringify({frames:p.frames,remainingSeconds:Math.round(p.elapsedMs/1000*(video.packets/p.frames-1))}))});
  assert.equal(proof.decodedVideo.sha256,reference.videoSha256);
  proof.decodedAudio = await hashDecodedMediaStream(file,{...decode,kind:"audio-48000-mono-s16le",
    expectedAudioSamples:proof.aac.packets*1024-1024});
  assert.equal(proof.decodedAudio.sha256,reference.pcmSha256);
  assert.equal(await hashLocalFile(input),reference.sha256);
  proof.passed = true;
}

export async function checkHevcScale(context) {
  const {runtime,report} = context, ref = report.fixture.reference;
  const input = path.join(runtime.directory,"within-test-scaled-hevc.mkv");
  return checkOriginalVideo({...context,original:input},{
    name:"within-test-scaled-hevc.mp4",profileId:"mkv-to-mp4-hevc",quotaGiB:6,heapMiB:24,
    checkSource:source=>checkHevcFixture(source,ref),checkSlot:m=>checkHevcSlot(m,true),
    audioPlan:/Copy.*AAC|AAC.*copied/is,videoPlan:/HEVC.*copied without decoding/is,
    bind:bindScalingMkvOutputValidationBacking,validate:(...args)=>validateScale(...args,ref),
  });
}
