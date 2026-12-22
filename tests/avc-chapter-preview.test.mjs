import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { replay } from "../scripts/lib/mkv-iso-clock-replay.mjs";
import { verifyChapterBuild } from "../scripts/lib/stage-avc-chapters.mjs";
import { publicProfilesFor } from "../lib/capability-registry.ts";
import { AVC_MP4_ID, privateAvcChapterPreview, requireIsoClock } from "../lib/mkv-iso-clock-qualification.ts";
import { planMediaConversion } from "../lib/media-conversion-plan.ts";

test("only the private selected-handle test can request the chapter engine",()=>{
  for(const host of ["localhost","127.0.0.1","[::1]"])
    assert.equal(requireIsoClock("avc-chapters",host,AVC_MP4_ID,"handle"),"avc-chapters");
  for(const args of [["localhost.bad",AVC_MP4_ID,"handle"],["localhost",AVC_MP4_ID,"opfs-test"],
    ["localhost","mkv-to-mov","handle"],["localhost","mkv-to-mp4-hevc","handle"]])
    assert.throws(()=>requireIsoClock("avc-chapters",...args));
  const published=publicProfilesFor("mkv").find(p=>p.id===AVC_MP4_ID);
  const preview=privateAvcChapterPreview(published);
  assert.equal(preview.public,false);
  assert.equal(preview.maxTestedBytes,null);
  const fixture={container:"Matroska",metadataSignals:["Chapters"],chapters:{kind:"matroska"},
    streams:[{mediaType:"video",codec:"H.264/AVC"},{mediaType:"audio",codec:"AAC"}]};
  assert.equal(planMediaConversion(published,fixture).chapters.action,"exclude");
  assert.equal(planMediaConversion(preview,fixture).chapters.action,"verify");
  assert.equal(planMediaConversion({...preview,public:true},fixture).chapters.action,"exclude");
});

test("private AVC MP4: recheck the two pinned builds and all four actual Chrome outputs",async()=>{
  const r=await replay("evidence/2026-12-22T06-37-43-621Z-avc-chapters.json",
    "61f1139fa741bf0c5a6fdadaef50230acc0f50eee9d4efc7c9148da04695a6c4");
  assert.equal(r.status,"passed-private-avc-chapters");
  assert.ok(r.avcChapters && !r.publicEngineReplacement && r.avcMp4);
  assert.deepEqual([r.pageErrors,r.failures],[[],[]]);
  const {build,pin,archives,jobs}=JSON.parse(await readFile(new URL("../evidence/2026-12-22-avc-chapters-build.json",import.meta.url)));
  assert.deepEqual(r.staged,{build,pin,archives,privateOnly:true});
  assert.equal(createHash("sha256").update(JSON.stringify(build,null,2)+"\n").digest("hex"),pin);
  await verifyChapterBuild(build);
  assert.ok(jobs.length===2 && jobs.every(j=>j[1]==="completed" && j[2]==="success"));
  assert.equal(new Set(archives.map(a=>a[0])).size,2);
  assert.equal(r.served.length,2);
  for(const asset of r.served) {
    assert.ok(asset.securityHeadersVerified);
    assert.deepEqual(build.files[asset.relative.split("/").at(-1)],{bytes:asset.bytes,sha256:asset.sha256});
  }
  assert.deepEqual(r.engineRequests,Array(4).fill(r.served.map(a=>"/"+a.relative)).flat());
  assert.equal(r.conversions,4);
  assert.equal(r.jobs.length,4);
  const expected=[["0.000000","2.000000","Opening"],["2.000000","4.000000","Closing"]];
  for(const [i,j] of r.jobs.entries()){
    const v=j.validation,m=j.metrics;
    assert.equal(j.state,"complete");
    assert.ok(j.memory.validSamples>0 && j.memory.incrementalPrivateMiB<=250);
    assert.deepEqual([m.peakWasmMemoryBytes,m.peakPendingOperations,m.pendingOperations,m.queuedBytes],[33554432,1,0,0]);
    assert.ok(m.peakQueuedBytes<=262144 && m.mkvOutputTransfer.avcSlot.released);
    assert.deepEqual(v.errors,[]);
    assert.deepEqual(v.timeline.tracks.map(t=>t.kind),i?["vide","soun","soun","text"]:["vide","soun"]);
    for(const [k,stream] of v.streams.entries())
      assert.equal(stream.decoded,r.inputs[i].facts.streams[k].decoded);
    if(i===0)continue;
    assert.ok(j.chapterTrial && v.presentation.completeDecodedContentEqual);
    assert.deepEqual(v.chapters,{original:expected,copied:expected,track:"text"});
    assert.equal(v.index.tracks[3].id,4);
    assert.ok(v.index.tracks[3].entries>0);
    assert.ok(v.intervals.packetBytesIdentical && v.presentation.packetIdentityAndClocks.packetBytesIdentical);
    assert.deepEqual(v.presentation.packetIdentityAndClocks.packetCounts,[72,189,189]);
    assert.deepEqual(v.presentation.packetIdentityAndClocks.aac.map(t=>t.initialSkipSamples),[1024,1024]);
  }
  assert.equal(r.jobs[3].validation.intervals.outputMinimumPtsUs,5000000);
});
