import { runInNewContext } from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { scaleInputReference, checkHevcFixture } from "../scripts/lib/check-hevc-mp4-scale.mjs";
import { checkScaleContent, verifyFirstScale } from "../scripts/lib/hevc-mp4-scale-evidence.mjs";
import { scale5, sameScaleSession, verifyPackedInterruption, rejectPackedWrite } from "../scripts/lib/check-hevc-mp4-scale-series.mjs";
import { analyzeScale, renderScale, prefix } from "../scripts/report-hevc-packed-scale.mjs";
import { analyzeReaders, renderReaders, prefix as readerPrefix } from "../scripts/report-hevc-input-pair.mjs";
import { analyzeWriters, decide, renderWriters, prefix as writerPrefix } from "../scripts/report-hevc-writer-pair.mjs";

test("banked writes overlapped the original but cost more time in both directions", async () => {
  const {data,csv}=await analyzeWriters();
  assert.deepEqual(data.rows.map(r=>r.acknowledgedWrites),[2908,5651,5651,2908]);
  assert.ok(data.rows.slice(1,3).every(row=>row.overlapBytes>2960000000));
  assert.ok(data.firstSavingPercent < -14 && data.reverseSavingPercent < -2);
  assert.ok(data.memoryOK && !data.advance && data.bothComplete);
  assert.equal(data.rows.reduce((n,r)=>n+r.activeReadings,0),1279);
  const read = ext=>readFile(new URL("../"+writerPrefix+"."+ext,import.meta.url),"utf8");
  assert.deepEqual(JSON.parse(await read("json")),data);
  assert.equal(await read("csv"),csv);
  assert.equal(await read("html"),renderWriters(data));
  const synthetic=data.rows.map((r,i)=>({...r,workerMs:[100,90,89,100][i]}));
  assert.ok(decide(synthetic).advance);
  assert.equal(decide(synthetic.slice(0,3)).advance,false);
  for (const change of [{workerMs:99},{excessReadings:1},{exactPeakMiB:200},{outcome:"cancelled"}])
    assert.equal(decide(synthetic.with(1,{...synthetic[1],...change})).advance,false);
});

test("a slower full-file reader and an interrupted reverse pair do not qualify as an optimization", async () => {
  const {data,csv} = await analyzeReaders();
  assert.equal(data.advance,false);
  assert.equal(data.reversePairChangePercent,null);
  assert.ok(data.firstPairChangePercent > 24);
  assert.deepEqual(data.rows.map(r=>r.outcome),["saved","saved","saved","over limit"]);
  const stop = data.trace.jobs[3];
  assert.deepEqual([stop.valid,stop.unavailable,stop.overLimitSamples,stop.incrementalMiB],[186,0,7,314.8515625]);
  const [child] = data.trace.children;
  assert.equal(child.role,"on_device_model.mojom.OnDeviceModelService");
  assert.equal(child.activePeak.sequence,stop.peakSequence);
  assert.equal(child.activePeak.processMiB,stop.largestNewChildAtPeakMiB);
  const read = ext=>readFile(new URL("../"+readerPrefix+"."+ext,import.meta.url),"utf8");
  assert.deepEqual(JSON.parse(await read("json")),data);
  assert.equal(await read("csv"),csv);
  assert.equal(await read("html"),renderReaders(data));
});

test("the packed scale rejection counts model-service memory through cancellation and retains both valid outputs as evidence", async () => {
  const { data, csv } = await analyzeScale();
  assert.equal(data.accepted,false);
  assert.equal(data.writeFaultReached,false);
  assert.deepEqual(data.rows.map(r=>r.outcome),["saved","saved","cancelled","over limit"]);
  assert.deepEqual(data.rows.map(r=>r.activeReadings),[581,691,483,876]);
  assert.deepEqual(data.failedWindow,{over:12,first:252.7734375,peak:292.21875,modelAtPeak:164.04296875,beforeBirth:160.1171875});
  assert.deepEqual([data.diagnostics.valid,data.diagnostics.missing],[3054,0]);
  assert.equal(data.rows[2].observedBytes,4321968683);
  assert.equal(data.rows[3].observedBytes,4737129298);
  const read = ext => readFile(new URL("../"+prefix+"."+ext,import.meta.url),"utf8");
  assert.deepEqual(data,JSON.parse(await read("json")));
  assert.equal(renderScale(data),await read("html"));
  assert.equal(csv,await read("csv"));
});

test("scale uses the exact real 5.35 GB MKV and requires an independent decode of the new output", async () => {
  const ref = await scaleInputReference();
  assert.equal(ref.bytes,5347972392);
  const data = JSON.parse(await readFile(new URL("../"+ref.file,import.meta.url)));
  assert.throws(()=>checkHevcFixture(data.fixture.sourceProbe,ref)); // older probe omits chapters
  const source = {...data.fixture.sourceProbe,chapters:[]};
  checkHevcFixture(source,ref);
  assert.throws(()=>checkHevcFixture({...source,chapters:[{}]},ref));
  assert.throws(()=>checkHevcFixture({...source,streams:source.streams.slice(0,1)},ref));
  const { report, replay } = await verifyFirstScale(scale5.file,scale5.pin);
  const job = report.fullJob, proof = job.validation;
  assert.equal(proof.bytes,5350648662);
  assert.equal(proof.sha256,"3259af18df50e3e8961c3ada37bb3db82d94b4d86bed49bed72ee0e4cd1f0786");
  assert.notEqual(proof.sha256,data.arms[0].cases[0].validation.outputSha256);
  assert.deepEqual(proof.index.tracks.map(t=>t.above4GiB),[1065,1065]);
  assert.equal(proof.index.fragments,5400);
  assert.ok(replay.count > 0 && replay.missing===0 && replay.exceeded===0);
  assert.ok(job.memory.incrementalPrivateMiB <= 250);
  for (const mutate of [
    copy=>copy.decodedVideo.sha256 = "wrong", copy=>copy.decodedAudio.bytes--,
    copy=>copy.video.maximumDtsDeltaUs++, copy=>copy.aac.initialSkipSamples = 0,
    copy=>copy.index.tracks[1].above4GiB = 0, copy=>copy.timeline.tracks[1].edits[0].mediaTimeTicks = "0",
    copy=>copy.streams[0].defaults.reverse(),
  ]) {
    const copy = structuredClone(proof);
    mutate(copy);
    assert.throws(()=>checkScaleContent(copy,ref));
  }
  const session = {...report,browserBirth:{createdAt:"another session"}};
  sameScaleSession(report,session);
  assert.throws(()=>sameScaleSession(report,report));
  assert.throws(()=>sameScaleSession(report,{...session,sourcePins:{}}));
});

test("packed rejection applies to the first real write at or above 4 GiB, then restores the API", async () => {
  const origin = "http://127.0.0.1:19001";
  let calls = 0;
  class Sink { async write() { calls++; } }
  const scope = {location:{origin},FileSystemWritableFileStream:Sink};
  const inject = runInNewContext("("+rejectPackedWrite.toString()+")",{...scope,Uint8Array});
  assert.throws(()=>inject("https://remote.invalid"));
  const original = Sink.prototype.write;
  assert.equal(inject(origin),2**32);
  const sink = new Sink(), chunk = new Uint8Array(1048576);
  for(let i=0;i<4096;i++) await sink.write(chunk);
  await assert.rejects(sink.write(chunk),/at byte 4294967296/);
  assert.equal(calls,4096);
  assert.equal(Sink.prototype.write,original);
});

test("do not certify a stop below 4 GiB, a committed failed write, or a retained slot", () => {
  const n = 2**32;
  const metrics = {outputBytes:n,peakPendingOperations:1,pendingOperations:0,queuedBytes:0,peakQueuedBytes:1048576,
    peakWasmMemoryBytes:25165824,sharedArrayBufferBytes:4,activeWorkerCount:1,maxReadChunkBytes:262144,maxWriteChunkBytes:1048576,
    mkvInputLifecycle:{opened:1,released:1,releaseFailures:0},
    mkvOutputTransfer:{strategy:"copy",copiedBytes:n+1048576,borrowedBytes:0,localPackedSlot:{capacityBytes:1048576,allocations:1,released:true},
      pipeline:{submitted:4097,completed:4096,completedBytes:n}}};
  const j = {action:"reject",metrics,emptyOrAbsent:true,state:"error",rejectAt:n,
    error:"The destination rejected a bounded write at byte 4294967296."};
  verifyPackedInterruption(j,5350648662);
  for(const mutate of [copy=>copy.metrics.outputBytes--,copy=>copy.emptyOrAbsent=false,
    copy=>copy.metrics.mkvOutputTransfer.localPackedSlot.released=false,
    copy=>copy.metrics.mkvOutputTransfer.pipeline.completed++]) {
    const copy = structuredClone(j);
    mutate(copy);
    assert.throws(()=>verifyPackedInterruption(copy,5350648662));
  }
});
