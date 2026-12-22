// Verify the actual browser receipts without regenerating any media.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { replay } from "./lib/mkv-iso-clock-replay.mjs";

const pin="c9fec8b3f22a15753d96bd4e5ede97131f3f85df2fbc9a97bc6d5af8e00edb35";
export const refs=[
  ["evidence/2026-12-21T18-40-40-140Z-webm-vp9-mp4.json","bec25943f99be3406e6708af42e64c778b0e5ff8d7f4c9a8f53f71c925a90f31","evidence/2026-12-21-webm-vp9-mp4-build.json"],
  ["evidence/2026-12-21T18-47-11-309Z-webm-vp9-mp4.json","3341d51dbe820e394857f613a6c2c2d1b15788e95aaa02a3cc819a37ca5f3a68","evidence/2026-12-21-webm-vp9-mp4-superframe-build.json"],
  ["evidence/2026-12-22T06-17-37-073Z-webm-vp9-mp4.json","9469dcbd35157acdcd65b01740d182054d6d71871f580bfd3a222eddd57a9f97","evidence/2026-12-22-webm-vp9-alac-build.json"]
];

export async function readControl([file,digest,ci]){
  const r=await replay(file,digest);
  const {build,pin:buildPin,archives,jobs}=JSON.parse(await readFile(new URL("../"+ci,import.meta.url)));
  assert.deepEqual(r.staged,{build,pin:buildPin,archives,privateOnly:true});
  assert.equal(createHash("sha256").update(JSON.stringify(build,null,2)+"\n").digest("hex"),buildPin);
  assert.ok(jobs.length===2 && jobs.every(j=>j[1]==="success"));
  assert.equal(new Set(archives.map(a=>a[0])).size,2);
  assert.equal(build.heapBytes,33554432);
  assert.ok(!build.publicAcceptance && !r.publicEngineReplacement && r.host.safeToStart);
  assert.deepEqual(r.engineRequests,r.served.map(a=>"/"+a.relative));
  assert.equal(r.served.length,2);
  for(const asset of r.served) {
    assert.ok(asset.securityHeadersVerified);
    assert.deepEqual(build.files[asset.relative.split("/").at(-1)],{bytes:asset.bytes,sha256:asset.sha256});
  }
  assert.deepEqual(r.pageErrors,[]);
  assert.equal(r.jobs.length,1);
  assert.equal(r.source.sha256,pin);
  assert.equal(r.fixture.bytes,95150);
  assert.deepEqual(r.source.packets,[48,101]);
  assert.equal(r.source.audioStart.side_data_list[0].skip_samples,312);
  assert.equal(r.source.audioEnd.side_data_list[0].discard_padding,648);
  const [j]=r.jobs;
  assert.ok(j.selection.productionInputElementUsed && !j.selection.contentPayloadsSent && !j.selection.nodeFileContentsRead);
  const m=j.metrics;
  assert.deepEqual([m.peakPendingOperations,m.pendingOperations,m.queuedBytes],[1,0,0]);
  assert.deepEqual([m.activeWorkerCount,m.peakWasmMemoryBytes,m.sharedArrayBufferBytes],[1,33554432,4]);
  for(const k of ["maxReadChunkBytes","maxWriteChunkBytes","peakQueuedBytes"])assert.ok(m[k]>0&&m[k]<=262144);
  return r;
}

export async function auditControls() {
  const reports=await Promise.all(refs.map(readControl));
  const [first,second,third]=reports;
  for (const r of reports) assert.deepEqual(r.source,first.source);
  assert.equal(first.jobs[0].state,"error");
  assert.equal(first.jobs[0].metrics.outputBytes,27665);
  assert.match(first.jobs[0].error,/timed VP9/);
  const j=second.jobs[0];
  assert.equal(second.status,"failed-private-webm-vp9-mp4");
  assert.equal(j.state,"complete");
  assert.equal(j.validation.hashes[0],second.source.hashes[0]);
  assert.notEqual(j.validation.hashes[1],second.source.hashes[1]);
  assert.equal(j.validation.hashes[1],"1,a,SHA256=4328fc17bad1e892b0d9c51a7e09c56d71b24077eab03f6f1be67402f5702ffd");
  assert.equal(j.timeline.tracks[1].edits[0].mediaTimeTicks,"312");
  assert.equal(j.timeline.tracks[1].edits[0].segmentDurationTicks,"96000");
  assert.ok(!j.verified);
  const a=third.jobs[0];
  assert.equal(third.status,"failed-private-webm-vp9-mp4");
  assert.equal(a.state,"complete");
  assert.equal(a.metrics.outputBytes,123076);
  assert.deepEqual(a.validation.packets,[48,24]);
  assert.equal(a.validation.hashes[0],third.source.hashes[0]);
  assert.equal(a.validation.streams[1].codec_name,"alac");
  assert.equal(a.validation.streams[1].tags.language,third.source.streams[1].tags.language);
  assert.deepEqual(a.timeline.movie,{timeScale:48000,durationTicks:"96000"});
  const track=a.timeline.tracks[1];
  assert.equal(track.timeScale,48000);
  assert.deepEqual(track.edits,[{segmentDurationTicks:"96000",mediaTimeTicks:"0",mediaRateInteger:1,mediaRateFraction:0}]);
  assert.equal(third.source.hashes[1],"1,a,SHA256=f53efc4527ad5a6d60a090808dd63ca4de73a4bbb04f92fa0e833516d1a93af0");
  assert.equal(a.validation.hashes[1],"1,a,SHA256=5a677ce930d335071a0617437cfe1997afbad3b98a00c823f2bc558ecc73dfb5");
  assert.notEqual(a.validation.hashes[1],third.source.hashes[1]);
  return reports.map(r=>{
    const [job]=r.jobs;
    assert.ok(!job.verified && r.failures.length && job.memory.incrementalPrivateMiB<=250);
    return {build:r.staged.build.run,state:job.state,bytes:job.metrics.outputBytes,
      peakMiB:job.memory.incrementalPrivateMiB,verified:false};
  });
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
  console.log(JSON.stringify({rejected:await auditControls()}));
