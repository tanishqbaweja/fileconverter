import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import {checkPackedInterruption} from "../scripts/lib/check-avc-packed-scale.mjs";
import {driveOverlap,inspectPackedScale,prefix,renderScaleResult,scaleDecision} from "../scripts/report-avc-packed-scale.mjs";

test("replay pinned AVC packed scale, including interrupted saves in the memory limit", async()=>{
  const result=await inspectPackedScale();
  assert.equal(result.publicApproval,false);
  for(const [ext,body] of Object.entries(renderScaleResult(result)))
    assert.equal(await readFile(new URL("../"+prefix+"."+ext,import.meta.url),"utf8"),body);
  assert.equal(result.advance,result.passed && result.faster);
  const raw=JSON.parse(await readFile(new URL("../"+result.file,import.meta.url)));
  for(const job of raw.jobs.filter(j=>j.emptyOrAbsent)) {
    checkPackedInterruption(job);
    assert.throws(()=>checkPackedInterruption({...job,emptyOrAbsent:false}));
    assert.throws(()=>checkPackedInterruption({...job,metrics:{...job.metrics,peakPendingOperations:2}}));
    assert.throws(()=>checkPackedInterruption({...job,metrics:{...job.metrics,maxReadChunkBytes:262145}}));
    assert.throws(()=>checkPackedInterruption({...job,metrics:{...job.metrics,maxWriteChunkBytes:1048577}}));
    assert.throws(()=>checkPackedInterruption({...job,acknowledged:1,rejectAt:1}));
  }
});

test("fast aggregate times cannot cover an unsafe stop, missing save, or incomplete cleanup",()=>{
  const rows=["fresh","cancel","save","reject","save"].map((action,i)=>({
    action,verified:i%2===0,interrupted:i%2===1,discarded:i%2===1,
    peakMiB:250,cleanupMiB:96,missing:0,storageAfter:0,stopped:true,slotReleased:true,
    removed:true,elapsedMs:1000,writes:5250,
  }));
  const decide=jobs=>scaleDecision(jobs,[1800,2300,2000]);
  assert.deepEqual(decide(rows),{slotMs:2000,packedMs:1000,reductionPercent:50,safe:true,sequence:true,faster:true});
  assert.equal(decide(rows.slice(0,4)).sequence,false);
  assert.equal(decide(rows.map(r=>({...r,writes:20978}))).faster,false);
  assert.equal(decide(rows.map(r=>({...r,elapsedMs:2000}))).faster,false);
  assert.equal(decide(rows.map(r=>({...r,discarded:false}))).sequence,false);
  for(const diff of [{peakMiB:250.01},{cleanupMiB:96.01},{missing:1},{storageAfter:1},{removed:false},
    {stopped:false},{slotReleased:false}]) {
    const changed=rows.map(r=>r.action==="reject"?{...r,...diff}:r);
    assert.equal(decide(changed).safe,false);
  }
});

test("disk counters exclude intervals crossing validation or missing a reading",()=>{
  const row=t=>({t,data:[1048576,2097152,50,0.01,0.02,1]});
  const samples=[row(10000),row(20000),row(30000),row(40000)];
  assert.equal(driveOverlap(samples,15000,25000),null);
  assert.equal(driveOverlap(samples,15000,35000).intervals,1);
  samples[2].data[0]="unavailable";
  assert.equal(driveOverlap(samples,15000,35000),null);
});
