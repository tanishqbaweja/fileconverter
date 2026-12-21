import assert from "node:assert/strict";
import test from "node:test";
import { publicProfilesFor,isPublishedProfile } from "../lib/capability-registry.ts";
import { initialMkvCopyProfile,planMediaConversion } from "../lib/media-conversion-plan.ts";
import { withHevcPicker } from "../lib/mkv-picker-qualification.ts";
import { HEVC_MP4_ID } from "../lib/mkv-iso-clock-qualification.ts";
import { assertEmptyFileStorage } from "../scripts/lib/check-hevc-picked-file.mjs";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { inspectPicker,refs,renderPicked,confirmPickedJob } from "../scripts/report-hevc-picked-file.mjs";
import { temporarilyWithheldProfilesFor } from "../lib/capability-registry.ts";
import { hasHevcVideo } from "../lib/media-conversion-plan.ts";

test("hold applies to HEVC video, never AVC, audio, missing or uninspected inputs",()=>{
  assert.equal(hasHevcVideo(null),false);
  assert.equal(hasHevcVideo({streams:[{mediaType:"audio",codec:"HEVC"}]}),false);
  for(const codec of ["HEVC/H.265","H.265","HEVC","H.264/AVC","VP9","AV1"])
    assert.equal(hasHevcVideo({streams:[{mediaType:"video",codec}]}),/HEVC|265/.test(codec));
});

test("first preflight stopped on total PWA usage without writing media",async()=>{
  const b=await readFile("evidence/2026-12-21T18-07-47-388Z-mp4-hevc-picked-original.json");
  assert.equal(createHash("sha256").update(b).digest("hex"),"9cc7b5fd1f209e1d5385a5dd20016dc2ef9fc4bd2a35778f40de8d599537c07a");
  const r=JSON.parse(b);
  assert.ok(r.ownedRuntimeRemoved && r.jobs[0].outputRemoved && !r.jobs[0].start && !r.conversions);
  assert.deepEqual(r.originalAfter,r.originalBefore);
  assert.equal(r.jobs[0].storageAfter.usage,110507);
  assert.deepEqual(r.engineRequests,[]);
});

test("single-file picker job identity, denial on larger recovery and cleanup all replay",async()=>{
  const hold=temporarilyWithheldProfilesFor("mkv").find(p=>p.id==="mkv-to-mp4").publicationHold;
  for(const key of ["original","scale"]){
    const value=await inspectPicker(key);
    const r=JSON.parse(await readFile(refs[key].file));
    assert.ok(hold.evidenceFiles.includes(value.file) && !value.publicApproval);
    for(const [ext,body] of Object.entries(renderPicked(value)))
      assert.equal(await readFile(value.file.replace(".json","-summary."+ext),"utf8"),body);
    assert.equal(value.passed,key==="original");
    assert.ok(value.rows.every(row=>row.fileStorage===0 && row.stopped && row.slotReleased));
    const prior=JSON.parse(await readFile(r.decodeReference.file)).fullJob;
    for(const change of [j=>j.mode="staged-handle",j=>j.actualHandle=false,j=>j.sha256="",
      j=>j.afterRemoval.usageBreakdown.find(d=>d.storageType==="file_systems").usage=1]){
      const job=structuredClone(r.jobs[0]);
      change(job);
      assert.throws(()=>confirmPickedJob(job,prior,key==="scale"));
    }
    if(key==="scale"){
      assert.deepEqual(value.rows.map(row=>row.state),["complete","cancelled","cancelled"]);
      const stop=value.rows.at(-1);
      assert.equal(stop.peakMiB,304.8125);
      assert.ok(stop.overLimit>0 && stop.stop.peakBeforeChildMiB<250 && stop.stop.childMiBAtActivePeak>130);
      assert.ok(hold.reason.includes(stop.peakMiB.toFixed(1)+" MiB"));
    }
  }
});

test("PWA site storage never excuses an orphaned output or missing file counter",()=>{
  const baseline={overrideActive:false,usageBreakdown:[
    {storageType:"cache_storage",usage:110507},{storageType:"service_workers",usage:8192},
    {storageType:"file_systems",usage:0},{storageType:"indexeddb",usage:0}]};
  assertEmptyFileStorage(baseline);
  for(const edit of [s=>s.overrideActive=true,s=>s.usageBreakdown[2].usage++,
    s=>s.usageBreakdown[3].usage++,s=>s.usageBreakdown.splice(2,1),
    s=>s.usageBreakdown.push({storageType:"other",usage:42})]){
    const copy=structuredClone(baseline);
    edit(copy);
    assert.throws(()=>assertEmptyFileStorage(copy));
  }
});

test("HEVC selected file requires inspection, never advertises or inherits the AVC approval",()=>{
  const profiles=publicProfilesFor("mkv");
  const source={streams:[{mediaType:"video",codec:"HEVC"},{mediaType:"audio",codec:"AAC"}],metadataSignals:[]};
  const file={size:5347972392};
  const candidates=withHevcPicker(profiles,[file],[source]);
  const last=candidates.at(-1);
  assert.equal(last.id,HEVC_MP4_ID);
  assert.equal(last.maxTestedBytes,null);
  assert.equal(last.automatedTestStatus,"pending");
  assert.ok(!isPublishedProfile(last) && !last.public);
  assert.equal(initialMkvCopyProfile(candidates,source,file.size),null);
  assert.deepEqual(planMediaConversion(last,source).streams.map(s=>s.action),["copy","copy"]);
  assert.deepEqual(candidates.slice(0,-1),publicProfilesFor("mkv"));
  for (const sources of [null,[],[null],[source,source],...[["H.264","AAC"],["HEVC","Opus"]].map(([v,a])=>
    [{streams:[{mediaType:"video",codec:v},{mediaType:"audio",codec:a}]}])])
    assert.equal(withHevcPicker(profiles,[file],sources),profiles);
  assert.equal(withHevcPicker(profiles,[file,file],[source,source]),profiles);
  assert.equal(withHevcPicker(candidates,[file],[source]),candidates);
  assert.equal(withHevcPicker(profiles,[{size:0}],[source]),profiles);
});
