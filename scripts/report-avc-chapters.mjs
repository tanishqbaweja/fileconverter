// Independent, media-free replay of the private chapter stress sessions.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { replay } from "./lib/mkv-iso-clock-replay.mjs";
import { checkChapterStop } from "./lib/avc-chapter-stress.mjs";
import { verifyChapterBuild } from "./lib/stage-avc-chapters.mjs";
import { slotJobFacts, slotTrace } from "./report-mkv-avc-scale.mjs";
import { wideFiles } from "./report-avc-wide.mjs";

const MiB=1048576;
const url=file=>new URL("../"+file,import.meta.url);
export const sessions=[
  ["evidence/2026-12-22T06-46-13-747Z-avc-chapters.json","d6add6939af0b3ca11f660b00ede44d9610d5bae4b0886fed6a2265fc78d1a9b"],
  ["evidence/2026-12-22T06-49-54-978Z-avc-chapters.json","82fc7c55a8718d24dc37f851a88dd0bad9dd3354ed926353490213ce599f5cb6"],
];

export async function chapterResults([receipt,pin],prior=null){
  let session;
  const r=await replay(receipt,pin,(report,samples)=>{session=slotTrace(report,samples);});
  const kind=prior ? "recovery" : "stress";
  assert.equal(r.status,"passed-private-avc-chapters-"+kind);
  assert.equal(r.chapterSeries,kind);
  assert.ok(r.avcChapters && r.avcMp4 && !r.publicEngineReplacement && !r.wholeGoalComplete);
  assert.deepEqual(r.failures,[]);
  assert.deepEqual(r.pageErrors,[]);
  const {build,pin:buildPin,archives}=JSON.parse(await readFile(url("evidence/2026-12-22-avc-chapters-build.json")));
  assert.deepEqual(r.staged,{build,pin:buildPin,archives,privateOnly:true});
  await verifyChapterBuild(build);
  assert.equal(r.served.length,2);
  for(const asset of r.served){
    assert.ok(asset.securityHeadersVerified);
    assert.deepEqual(build.files[asset.relative.split("/").at(-1)],{bytes:asset.bytes,sha256:asset.sha256});
  }
  assert.deepEqual([...new Set(r.engineRequests)].sort(),r.served.map(a=>"/"+a.relative).sort());
  assert.deepEqual(r.jobs.map(j=>j.action),prior ? ["fresh","cancel","save","reject","save"] : ["save","save","save"]);
  assert.equal(r.inputs.length,1);
  const input=r.inputs[0], inputBytes=Number(input.facts.format.size);
  assert.ok(inputBytes>147131073 && inputBytes<=256*MiB);
  assert.equal(input.chapters.count,255);
  assert.equal(input.chapters.maxTitleBytes,255);
  assert.equal(input.chapters.endMs,72000);
  assert.equal(r.conversions,3);
  const first=r.jobs[0].validation;
  if(prior){
    assert.deepEqual(r.referencePin,{file:prior.receipt,digest:prior.pin});
    assert.notEqual(r.browserBirth.createdAt,prior.createdAt);
    assert.equal(input.sha256,prior.inputSha256);
    assert.equal(first.sha256,prior.outputSha256);
    assert.equal(r.browser.version,prior.browser);
  }
  const rows=r.jobs.map(j=>{
    const facts=slotJobFacts(r,j),m=j.metrics;
    assert.ok(j.selection.productionInputElementUsed && !j.selection.contentPayloadsSent && !j.selection.nodeFileContentsRead);
    assert.ok(j.chapterTrial && facts.stopped && j.storageAfter===0 && facts.storageAfter===0);
    assert.ok(m.peakQueuedBytes>0 && m.peakQueuedBytes<=262144);
    assert.equal(m.peakPendingOperations,1);
    assert.equal(m.peakWasmMemoryBytes,33554432);
    assert.equal(m.mkvOutputTransfer.pipeline.completedBytes,m.outputBytes);
    assert.ok(m.mkvOutputTransfer.avcSlot.released && !m.mkvInputLifecycle.releaseFailures);
    assert.ok(j.memory.validSamples>0 && j.memory.incrementalPrivateMiB<=250);
    if(facts.interruption){
      checkChapterStop(j,r.jobs[0].metrics.outputBytes);
    } else {
      assert.equal(j.state,"complete");
      const v=j.validation;
      assert.deepEqual(v.errors,[]);
      assert.equal(v.sha256,first.sha256);
      assert.match(v.sha256,/^[a-f0-9]{64}$/);
      assert.equal(m.outputBytes,Number(first.format.size));
      if(v.identicalToDecodedControl){
        assert.ok(prior && j.round>1 && v.timelineAndIndexVerified);
      } else {
        assert.equal(m.outputBytes,Number(v.format.size));
        assert.deepEqual(v.codecs,["h264","aac","bin_data"]);
        assert.deepEqual(v.timeline.tracks.map(t=>t.kind),["vide","soun","text"]);
        assert.deepEqual(v.index.tracks.map(t=>t.id),[1,2,3]);
        assert.equal(v.chapters.packets,255);
        assert.equal(v.chapters.sha256,input.chapters.sha256);
        assert.equal(v.chapters.sampleSha256,first.chapters.sampleSha256);
        assert.deepEqual(v.streams.map(s=>s.decoded),input.facts.streams.map(s=>s.decoded));
        assert.deepEqual(v.streams.map(s=>s.packetProof.packets),[1800,3376]);
        assert.ok(v.streams.every(s=>s.packetProof.packetBytesIdentical));
        assert.equal(v.streams[1].packetProof.initialSkipSamples,1024);
      }
    }
    return {...facts,round:j.round,outputBytes:m.outputBytes,verified:!facts.interruption,
      outcome:j.action==="reject"?"write rejected":j.state,engineMs:m.elapsedMs,
      inputMiBps:facts.interruption?null:inputBytes/MiB*1000/m.elapsedMs,
      peakMiB:j.memory.incrementalPrivateMiB,cleanupMiB:j.cleanupAboveIdleMiB,
      valid:j.memory.validSamples,unavailable:j.memory.unavailableSamples};
  });
  return {receipt,pin,kind,createdAt:r.browserBirth.createdAt,passed:true,publicAcceptance:false,
    inputBytes,inputSha256:input.sha256,outputSha256:first.sha256,chapters:first.chapters,
    browser:r.browser.version,blankMiB:r.blank.privateBytes/MiB,loadedMiB:r.loaded.privateBytes/MiB,rows,session};
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  assert.ok(["--write","--check"].includes(process.argv[2]));
  let prior=null;
  for(const ref of sessions){
    const data=await chapterResults(ref,prior);
    const stem=ref[0].replace(".json","-summary");
    const files=wideFiles(data,stem,data.kind,true);
    for(const [ext,body] of Object.entries(files)){
      const target=url(stem+"."+ext);
      if(process.argv[2]==="--write") {
        try { await writeFile(target,body,{flag:"wx"}); }
        catch(error) { if(error.code!=="EEXIST") throw error; }
      }
      assert.equal(await readFile(target,"utf8"),body);
    }
    console.log(JSON.stringify({kind:data.kind,peak:data.session.peak.incrementMiB,
      jobs:data.rows.map(j=>[j.outcome,j.engineMs,j.peakMiB,j.cleanupMiB])}));
    prior=data;
  }
}
