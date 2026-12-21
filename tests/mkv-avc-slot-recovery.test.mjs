import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { armLateWrite, checkLateStop, checkSlotReference, rejectLateWrite, slotContent } from "../scripts/lib/mkv-avc-slot-recovery.mjs";
import { readFile } from "node:fs/promises";
import { checkReleasePicker, releaseStress, renderScale, scaleProof, slotJobFacts } from "../scripts/report-mkv-avc-scale.mjs";

const origin = "http://127.0.0.1:4893";
const threshold = 2 ** 32;
const pageUrl = origin+"/?test=1&directory=1";

test("the range needs actual production stress, not just the private 5.42 GB exception or the public picker", async()=>{
  const picker = await checkReleasePicker();
  assert.equal(picker.compatibleDefault,"mkv-to-mp4-avc");
  await assert.rejects(releaseStress("evidence/2026-12-21T12-11-01-710Z-mkv-avc-mp4.json","b6e2bcb778dcbc8e0bd1d4ef0e6fcc9bf4aae5029e9e3f80d156c14f2fda23f5"),/proof\.production/);
});

test("the evidence update after publishing cannot authorize a different manifest or worker", async () => {
  const file = new URL("../evidence/2026-12-21T12-57-38-565Z-mkv-avc-mp4.json",import.meta.url);
  const report = JSON.parse(await readFile(file));
  const key = "evidence/public-profile-evidence.json";
  assert.equal(report.sourcePins[key],"724fc2a3d5ea5bf2716c989f9d4ec3669cbd275c899995f39bac05b4665ec336");
  await checkSlotReference(report);
  report.sourcePins[key] = "33a80527fb11c15ca1772dd03318ceaeca248d3c322cd99f31839b917a79bde0";
  await checkSlotReference(report);
  for (const name of [key,"workers/conversion.worker.ts","lib/mkv-iso-clock-qualification.ts"]) {
    const changed = structuredClone(report);
    changed.sourcePins[name] = "0".repeat(64);
    await assert.rejects(checkSlotReference(changed),{name:"AssertionError"});
  }
});

test("normal production range validates all three saves, both interruptions and the entire session",async()=>{
  const base = "evidence/2026-12-21T12-57-38-565Z-mkv-avc-mp4";
  const pin = "3417f4a51802b8ca7f5081c618398629ad80fd29a583758c3ea406dba1551eff";
  const proof = await scaleProof(base+".json",pin);
  assert.ok(proof.passed && proof.publicAcceptance && proof.production);
  assert.equal(proof.session.peak.incrementMiB,348.94921875);
  assert.equal(proof.session.peak.activeRound,null);
  assert.equal(proof.session.sampleCount,13609);
  assert.equal(proof.session.missing,0);
  assert.equal(proof.rows.reduce((n,j)=>n+j.valid,0),8605);
  const stress = await releaseStress(base+".json",pin);
  assert.equal(stress.incrementalPrivateMiB,177.1640625);
  assert.equal(stress.source.bytes,5420421371);
  assert.ok(stress.runs.every(j=>j.sha256===slotContent.output && j.outputBytes===5420812642 && j.storageAfter===0));
  assert.deepEqual(stress.additional.map(j=>j.acknowledgedBytes),[4301230315,4295080088]);
  assert.deepEqual(JSON.parse(await readFile(new URL("../evidence/2026-12-21T12-57-38-565Z-mkv-to-mp4-avc-stress.json",import.meta.url))),stress);
  for(const [ext,data] of Object.entries(renderScale(proof)))
    assert.equal(await readFile(new URL("../"+base+"-scale."+ext,import.meta.url),"utf8"),data);
});

test("a clean 5.42 GB browser session recovered twice and closed all five writers",async()=>{
  const base = "evidence/2026-12-21T12-11-01-710Z-mkv-avc-mp4";
  const proof = await scaleProof(base+".json","b6e2bcb778dcbc8e0bd1d4ef0e6fcc9bf4aae5029e9e3f80d156c14f2fda23f5");
  assert.ok(proof.passed && !proof.publicAcceptance && !proof.recovered);
  assert.deepEqual(proof.rows.map(j=>j.state),["complete","cancelled","complete","error","complete"]);
  assert.deepEqual(proof.rows.map(j=>j.outputBytes),[5420812642,4301230315,5420812642,4295080088,5420812642]);
  assert.ok(proof.rows.every(j=>j.stopped && j.storageAfter===0 && j.slotReleased && j.peakPending===1));
  assert.equal(Math.max(...proof.rows.map(j=>j.peakMiB)),168.046875);
  assert.equal(proof.rows.reduce((n,j)=>n+j.valid,0),9129);
  assert.equal(proof.session.sampleCount,15546);
  assert.equal(proof.session.missing,0);
  assert.equal(proof.session.peak.incrementMiB,337.93359375);
  assert.equal(proof.session.peak.activeRound,null);
  assert.equal(proof.session.bursts[0].activeSamples,0);
  assert.equal(proof.outputSha256,slotContent.output);
  for (const [ext,contents] of Object.entries(renderScale(proof)))
    assert.equal(await readFile(new URL("../"+base+"-scale."+ext,import.meta.url),"utf8"),contents);
});

test("replacement worker and unavailable readings are distinct from a closed writer and zero storage", () => {
  const worker = {id:1,role:"conversion",born:5,closed:60};
  const after = {phase:"1-cleanup",readers:[3],completedAt:80,storage:{usage:0}};
  const r = {slotWorkers:{phases:[{phase:"1-writing",readers:[1],startedAt:10},after],playwright:[worker]}};
  const j = {action:"cancel",round:1,metrics:{},cancelAt:40,end:50};
  const shot = slotJobFacts(r,j);
  assert.equal(shot.storageAfter,0);
  assert.equal(shot.workerHeap,null);
  assert.equal(shot.cancelLatencyMs,10);
  assert.equal(shot.stopped,true);
  after.readers.push(1);
  assert.equal(slotJobFacts(r,j).stopped,false);
  after.readers.pop();
  worker.closed = null;
  delete after.storage;
  assert.equal(slotJobFacts(r,j).stopped,false);
  assert.equal(slotJobFacts(r,j).storageAfter,null);
});

test("the late failure is confined to a single disposable loopback converter worker", async () => {
  const calls = [];
  class Stream {
    async write(op) { calls.push(op); }
  }
  const stream = new Stream(), original = stream.write;
  const inWorker = fn => runInNewContext("("+fn.toString()+")", {
    location:{origin}, FileSystemWritableFileStream:Stream, Uint8Array,
  });
  const worker = {url:()=>origin+"/assets/conversion.worker-wFx_e27.js",evaluate:(fn,arg)=>inWorker(fn)(arg)};
  const page = {workers:()=>[worker],url:()=>pageUrl};
  await assert.rejects(armLateWrite({...page,url:()=>origin+"/"},origin));
  await assert.rejects(armLateWrite({...page,workers:()=>[worker,worker]},origin));
  assert.throws(()=>inWorker(rejectLateWrite)({origin,threshold:1}));
  assert.throws(()=>inWorker(rejectLateWrite)({origin:"http://example.com",threshold}));
  assert.equal(stream.write,original);
  assert.equal(await armLateWrite(page,origin),threshold);
  const data = new Uint8Array(262144);
  const first = {type:"write",position:threshold-262145,data};
  await stream.write(first);
  await stream.write(data);
  await assert.rejects(stream.write(data),/rejected a bounded write at byte 4295229439\./);
  assert.equal(calls.length,2);
  assert.equal(calls[0],first);
  assert.equal(calls[1],data);
  assert.equal(stream.write,original);
});

test("interruption receipts reject a missing slot release, false acknowledgement, partial file or early fault", () => {
  const bytes = threshold+2000;
  const m = {activeWorkerCount:1,peakWasmMemoryBytes:33554432,sharedArrayBufferBytes:4,
    peakPendingOperations:1,pendingOperations:0,queuedBytes:0,maxReadChunkBytes:262144,
    maxWriteChunkBytes:262144,peakQueuedBytes:262144,outputBytes:bytes,
    mkvInputLifecycle:{opened:1,released:1,releaseFailures:0},
    mkvOutputTransfer:{copiedBytes:bytes+128,borrowedBytes:0,
      avcSlot:{capacityBytes:262144,allocations:1,released:true},
      pipeline:{completedBytes:bytes,submitted:17001,completed:17000}}};
  const j = {state:"error",action:"reject",metrics:m,emptyOrAbsent:true,rejectAt:slotContent.threshold,
    error:"The destination rejected a bounded write at byte "+bytes+"."};
  checkLateStop(j);
  for (const change of [{error:"write refused"},{emptyOrAbsent:false},{rejectAt:1048576}])
    assert.throws(()=>checkLateStop({...j,...change}));
  m.mkvOutputTransfer.pipeline.completed++;
  assert.throws(()=>checkLateStop(j));
  m.mkvOutputTransfer.copiedBytes = bytes;
  const cancelled = {...j,action:"cancel",state:"cancelled",acknowledged:threshold};
  checkLateStop(cancelled);
  assert.throws(()=>checkLateStop({...cancelled,acknowledged:threshold-1}));
  m.mkvOutputTransfer.avcSlot.released = false;
  assert.throws(()=>checkLateStop(cancelled));
});
