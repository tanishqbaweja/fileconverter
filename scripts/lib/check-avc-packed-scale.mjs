import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { inspectComparison } from "../report-avc-packed-comparison.mjs";
import { releaseStress } from "../report-mkv-avc-scale.mjs";
import { slotContent } from "./mkv-avc-slot-recovery.mjs";
import { workerRole } from "./mkv-worker-lifetimes.mjs";
import { groupedQuery } from "./avc-packed-output.mjs";
import { rejectPackedWrite } from "./check-hevc-mp4-scale-series.mjs";

export const controlFile="evidence/2026-12-21T12-57-38-565Z-mkv-avc-mp4.json";
export const controlPin="3417f4a51802b8ca7f5081c618398629ad80fd29a583758c3ea406dba1551eff";
const checked=async (file,digest)=>{
  const raw=await readFile(new URL("../../"+file,import.meta.url));
  assert.equal(createHash("sha256").update(raw).digest("hex"),digest);
  return JSON.parse(raw);
};

export async function packedReference(r) {
  const [pair,proof,prior]=await Promise.all([inspectComparison(),releaseStress(controlFile,controlPin),checked(controlFile,controlPin)]);
  assert.ok(pair.advance && proof.passed && !pair.publicApproval);
  const matched=await checked(pair.file,pair.digest);
  for(const [file,digest] of Object.entries(matched.sourcePins))
    if (/^(app|lib|workers|public)\//.test(file)) assert.equal(r.sourcePins[file],digest,file);
  assert.deepEqual(r.browser,prior.browser);
  assert.deepEqual(r.staged,prior.staged);
  assert.deepEqual(r.inputs,prior.inputs);
  assert.equal(r.inputs[0].sha256,slotContent.input);
  assert.ok(!r.publicEngineReplacement && !r.staged.privateOnly && r.staged.directReleaseAssets);
  assert.equal(r.probeTrial,"packed-5gb");
  return {controlFile,controlPin,screen:pair.file,digest:pair.digest};
}

export async function armPackedWrite(page,baseURL) {
  const origin=new URL(baseURL).origin;
  assert.equal(page.url(),origin+"/?test=1&directory=1"+groupedQuery);
  const workers=page.workers().filter(w=>workerRole(w.url(),origin)==="conversion");
  assert.equal(workers.length,1);
  const threshold=await workers[0].evaluate(rejectPackedWrite,origin);
  assert.equal(threshold,slotContent.threshold);
  return threshold;
}

export function checkPackedInterruption(job,bytes=5420812642) {
  const m=job.metrics,t=m.mkvOutputTransfer,p=t.pipeline;
  assert.equal(job.writer,"packed");
  assert.ok(job.emptyOrAbsent && m.outputBytes>=slotContent.threshold && m.outputBytes<bytes);
  assert.equal(p.completedBytes,m.outputBytes);
  assert.ok(p.completed>0 && t.packing.callbacks>p.completed && !t.avcSlot && !t.borrowedBytes && !t.slotWorker && !t.minimumReads);
  assert.deepEqual(t.localPackedSlot,{capacityBytes:1048576,allocations:1,released:true});
  assert.deepEqual([m.peakPendingOperations,m.pendingOperations,m.queuedBytes],[1,0,0]);
  assert.deepEqual([m.peakWasmMemoryBytes,m.sharedArrayBufferBytes,m.activeWorkerCount],[33554432,4,1]);
  assert.ok(m.maxReadChunkBytes>0 && m.maxReadChunkBytes<=262144);
  for (const key of ["maxWriteChunkBytes","peakQueuedBytes"]) assert.ok(m[key]>262144 && m[key]<=1048576);
  const life=m.mkvInputLifecycle;
  assert.ok(life.opened && life.opened===life.released && !life.releaseFailures);
  if(job.action==="reject") {
    assert.equal(job.state,"error");
    assert.equal(job.rejectAt,slotContent.threshold);
    assert.equal(job.error,"The destination rejected a bounded write at byte "+m.outputBytes+".");
    assert.ok(m.outputBytes<job.rejectAt+1048576);
    assert.equal(p.submitted,p.completed+1);
    assert.ok(t.copiedBytes>m.outputBytes && t.copiedBytes<=m.outputBytes+1048576);
  } else {
    assert.equal(job.action,"cancel");
    assert.equal(job.state,"cancelled");
    assert.ok(job.acknowledged>=slotContent.threshold && job.acknowledged<=m.outputBytes);
    assert.equal(p.submitted,p.completed);
    assert.equal(t.copiedBytes,m.outputBytes);
  }
}
