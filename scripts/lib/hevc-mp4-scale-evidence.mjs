// Replay native measurements and the exact full decode before any new
// session can compare another browser save to this one by file identity.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { requirePackedOriginal, scaleInputReference } from "./check-hevc-mp4-scale.mjs";
import { checkHevcSlot } from "./check-hevc-mp4.mjs";
import { replayOriginalVideoJournal } from "./replay-original-video-journal.mjs";
import { mkvProtectedCopy } from "./mkv-protected-copy-contract.mjs";

const url = file => new URL("../../" + file, import.meta.url);
const MiB = 1048576;

export function checkScaleContent(v, ref) {
  assert.ok(v.passed);
  assert.match(v.sha256,/^[a-f0-9]{64}$/);
  assert.ok(v.bytes > 2**32 && v.durationDelta >= 0 && v.durationDelta < 0.05);
  assert.deepEqual(v.streams.map(s=>s.codec),["hevc","aac"]);
  assert.deepEqual(v.streams.map(s=>s.defaults),ref.roles);
  assert.ok(v.streams.every(s=>/^SHA256:[a-f0-9]{64}$/.test(s.extradata)));
  assert.deepEqual(v.timeline.tracks.map(t=>t.kind),["vide","soun"]);
  assert.ok(v.timeline.tracks.every(t=>t.editListPresent && t.firstFragmentDecodeTimeTicks === "0"));
  assert.equal(v.timeline.tracks[1].timeScale,48000);
  assert.deepEqual(v.timeline.tracks[1].edits.map(e=>e.mediaTimeTicks),["1024"]);
  assert.deepEqual(v.index.tracks.map(t=>t.id),[1,2]);
  assert.ok(v.index.tracks.every(t=>t.above4GiB>0 && t.entries<=v.index.fragments && t.last>2**32 && t.last<v.bytes));
  const { video, aac, decodedVideo, decodedAudio } = v;
  assert.ok(video.packetBytesIdentical && video.generatedStartupDtsValidated && video.everyOutputIntervalCheckedAgainstAdjacentDts);
  assert.deepEqual([video.packets,video.sourceEndUs,video.outputEndUs,video.maximumPtsDeltaUs,video.maximumDtsDeltaUs,
    video.maximumIntervalErrorUs],[ref.frames,ref.sourceEndUs,ref.sourceEndUs,0,0,0]);
  assert.ok(aac.packetBytesIdentical);
  assert.deepEqual([aac.packets,aac.initialSkipSamples,aac.trailingDiscardSamples],[ref.audioPackets,1024,0]);
  for (const error of [aac.maximumPtsErrorSeconds,aac.maximumDtsErrorSeconds,aac.maximumDurationErrorSeconds])
    assert.ok(error>=0 && error<=0.001+1e-12);
  assert.deepEqual([decodedVideo.decodedFrames,decodedVideo.droppedFrames,decodedVideo.duplicateFrames],[ref.frames,0,0]);
  assert.deepEqual([decodedVideo.sha256,decodedAudio.sha256],[ref.videoSha256,ref.pcmSha256]);
  assert.equal(decodedVideo.bytes,ref.frames * 1280 * 720 * 1.5);
  assert.equal(decodedAudio.bytes,(ref.audioPackets-1)*1024*2);
  for (const d of [decodedVideo,decodedAudio]) {
    assert.ok(d.maximumChunkBytes > 0 && d.maximumChunkBytes <= 262144);
    assert.equal(d.maximumRetainedDecodedChunks,1);
    assert.deepEqual([d.decodedFileCreated,d.nativeToolUsedForConversion,d.fullMediaBufferCreated],[false,false,false]);
    assert.ok(Math.abs(d.finalOutputTimeSeconds-ref.sourceEndUs/1e6)<=1/24);
  }
}

export async function verifyScaleSession(file, pin, savedFailure = false) {
  const bytes = await readFile(url(file));
  assert.equal(createHash("sha256").update(bytes).digest("hex"),pin);
  const r = JSON.parse(bytes);
  assert.ok(r.headless && r.windowsHide && !r.publicEngineReplacement && r.staged.privateOnly && !r.staged.publicAcceptance);
  assert.ok(r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  assert.deepEqual([r.forbiddenRequests,r.pageErrors],[[],[]]);
  if (savedFailure) {
    assert.equal(r.failures.length,1);
    assert.equal(r.status,"failed-private-hevc-mp4-packed-5gb-series");
    assert.match(r.failures[0],/Protected job exceeded unchanged 250 MiB gate/);
  } else assert.deepEqual(r.failures,[]);
  assert.deepEqual(r.originalBefore,{bytes:mkvProtectedCopy.bytes,sha256:mkvProtectedCopy.sha256});
  assert.deepEqual(r.originalAfter,r.originalBefore);
  assert.deepEqual(r.packedOriginal,await requirePackedOriginal(r));
  const ref = await scaleInputReference();
  assert.deepEqual(r.fixture.reference,ref);
  assert.equal(r.fixture.bytes,ref.bytes);
  assert.equal(r.fixture.sha256,ref.sha256);
  assert.ok(r.fixture.diskPreflight.availableBytes >= r.fixture.requiredDiskBytes);
  assert.ok(r.fixture.validMediaNotSparse && r.fixture.nativeToolUsedOnlyForFixtureGeneration);
  assert.deepEqual([...new Set(r.engineRequests)].sort(), r.served.map(a=>"/"+a.relative).sort());
  return r;
}

export function checkScaleSave(j, r) {
  assert.equal(j.state,"complete");
  assert.ok(j.selection.fileMetadataUnchanged && j.selection.productionInputElementUsed);
  assert.equal(j.selection.selectedFileBytes,r.fixture.reference.bytes);
  assert.equal(j.selection.contentPayloadsSent,0);
  assert.equal(j.selection.nodeFileContentsRead,false);
  assert.ok(j.outputRemoved && j.workerClosedAt >= j.start && j.after.stable);
  assert.equal(j.storageAfter.usage,0);
  assert.equal(j.cleanupAboveIdleMiB,(j.after.privateBytes-r.loaded.privateBytes)/MiB);
  assert.ok(j.cleanupAboveIdleMiB <= 96);
  assert.ok(j.binding.uniquePhysicalMatch && !j.binding.convertedCopyCreated && !j.binding.nativeConversionUsed);
  assert.equal(j.binding.logicalBytes,j.metrics.outputBytes);
  assert.equal(j.metrics.inputBytes,Math.min(j.metrics.mediaReadBytes,r.fixture.bytes));
  checkHevcSlot(j.metrics,true);
}

export async function verifyFirstScale(file, pin) {
  const report = await verifyScaleSession(file,pin);
  assert.equal(report.status,"passed-private-hevc-mp4-packed-5gb");
  assert.equal(report.packedHevc,"5gb");
  assert.equal(report.conversions,1);
  const j = report.fullJob;
  checkScaleSave(j,report);
  assert.equal(j.profileId,"mkv-to-mp4-hevc");
  assert.equal(j.metrics.outputBytes,j.validation.bytes);
  assert.equal(j.metrics.inputBytes,report.fixture.bytes);
  checkScaleContent(j.validation,report.fixture.reference);
  assert.equal(report.archive.file,file.replace(".json","-native.ndjson.gz"));
  const replay = await replayOriginalVideoJournal(report,url(report.archive.file));
  assert.ok(replay.count>0 && !replay.missing && !replay.exceeded);
  return {report,replay};
}
