import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import test from "node:test";
import { pickerFile, pickerSha } from "../scripts/lib/check-avc-wide-release.mjs";
import { summarizeProtectedWindow } from "../scripts/lib/mkv-protected-repeat-contract.mjs";
import { avcProbeSource } from "../scripts/lib/mkv-avc-mp4-build.mjs";
import { AVC_MP4_ID, AVC_MP4_BASE, AVC_WIDE_BASE } from "../lib/mkv-iso-clock-qualification.ts";

const sha=b=>createHash("sha256").update(b).digest("hex");
const asset=name=>readFile("public/engines/mkv-avc-mp4/"+name);

test("public high-rate binary is the tested 5 MB probe, shares glue and matches a fresh CPU build",async()=>{
  const manifest=JSON.parse(await asset("wide-manifest.json"));
  const base=await asset("build-manifest.json");
  assert.equal(sha(base),manifest.baseManifestSha256);
  assert.equal(manifest.profile,AVC_MP4_ID);
  assert.equal(AVC_WIDE_BASE+".wasm","/engines/mkv-avc-mp4/"+manifest.wasm);
  assert.equal(AVC_MP4_BASE+".mjs","/engines/mkv-avc-mp4/"+manifest.module);
  assert.deepEqual([manifest.probeBytes,manifest.analysisSeconds,manifest.heapBytes,manifest.shared,manifest.growth],
    [5000000,2,33554432,false,false]);
  const source=f=>readFile("media/ffmpeg/"+f,"utf8");
  assert.equal(sha(avcProbeSource(await source("within_remux.c"),await source("h264-startup-prefix.inc"))),manifest.wrapper);
  const {build}=JSON.parse(await readFile("evidence/2026-12-21-avc-probe-build.json"));
  assert.equal(build.wrapper,manifest.wrapper);
  assert.equal(sha(await asset(manifest.wasm)),manifest.sha256);
  assert.notEqual(manifest.sha256,JSON.parse(base).files["within-mkv-avc-mp4.wasm"].sha256);
  assert.deepEqual(build.files["within-mkv-avc-mp4.wasm"],{sha256:manifest.sha256,bytes:manifest.bytes});
  assert.equal(sha(await asset(manifest.module)),build.files[manifest.module].sha256);
  const {run,job,comparison}=JSON.parse(await readFile("evidence/2026-12-21-avc-wide-ci.json"));
  assert.equal(run,50848965414);
  assert.equal(job.head_sha,"59ba6a95b0b66e1f8c6eb9149f6649c35f08e11a");
  assert.equal(job.conclusion,"success");
  assert.equal(job.steps.find(s=>s.name==="Rebuild pinned engine").conclusion,"success");
  assert.equal(job.steps.find(s=>s.name.startsWith("Compare fresh native")).conclusion,"success");
  assert.equal(comparison.expectedCommit,job.head_sha);
  assert.ok(comparison.rebuiltTreeMatchesCommit && comparison.publishedTreeMatchesCommit && !comparison.dockerUsed);
  assert.deepEqual([comparison.files,comparison.wasmFiles,comparison.treeSha256],
    [7,2,"fbc22635fe37a8c696ffe17de44e8ec43d848d105b5d5d23c931a123b5cc6154"]);
});

test("normal picker handles a mixed batch; online and server-stopped outputs match per input",async()=>{
  const raw=await readFile(pickerFile);
  assert.equal(sha(raw),pickerSha);
  const r=JSON.parse(raw);
  assert.equal(r.status,"passed-mkv-avc-probe-wide-picker");
  assert.deepEqual([r.pageErrors,r.failures,r.forbiddenRequests],[[],[],[]]);
  assert.ok(r.headless && r.windowsHide && r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  assert.ok(r.staged.directReleaseAssets && !r.staged.privateOnly && !r.publicEngineReplacement);
  assert.deepEqual(r.picker.map(p=>p.selected.selectedLocalPathCount),[1,2,1]);
  assert.ok(r.picker.every(p=>p.id===AVC_MP4_ID && p.selected.contentPayloadsSent===0));
  assert.match(r.picker[0].notice,/first 3 H.264 blocks.*5 MB.*without re-encoding/);
  assert.equal(r.picker[1].notice,"File 2: "+r.picker[0].notice);
  assert.equal(r.picker[2].notice,null);
  const offline=r.offline;
  assert.ok(offline.serverStopped && offline.offline && offline.pickerDetached);
  assert.equal(offline.onlineRequests,r.requests);
  assert.ok(offline.checkpoints.length>=8 && offline.checkpoints.every(p=>!p.online && !p.events.includes("online")));
  assert.deepEqual(offline.after,offline.warm);
  const expected=[AVC_MP4_BASE+".mjs",AVC_WIDE_BASE+".wasm",AVC_MP4_BASE+".wasm"];
  assert.deepEqual([...new Set(r.engineRequests)].sort(),[...expected].sort());
  assert.deepEqual(offline.cacheBodies.map(a=>"/"+a.relative),expected);
  for(const item of offline.cacheBodies) {
    assert.equal(sha(await readFile("public/"+item.relative)),item.sha256);
    assert.ok(item.maxRead<=65536);
  }
  const compressed=await readFile(r.archive.file);
  assert.equal(sha(compressed),r.archive.sha256);
  const samples=JSON.parse(gunzipSync(compressed,{maxOutputLength:32*1048576}));
  assert.equal(samples.length,r.observer.sequence);
  assert.deepEqual(r.jobs.map(j=>j.action),["online","online","offline","offline"]);
  assert.notEqual(r.jobs[0].validation.sha256,r.jobs[1].validation.sha256);
  for (const [n,j] of r.jobs.entries()) {
    assert.equal(j.state,"complete");
    assert.deepEqual(j.memory,summarizeProtectedWindow(samples,{start:j.start,end:j.end},r.blank.privateBytes));
    assert.ok(j.memory.validSamples>0 && !j.memory.unavailableSamples && j.cleanupAboveIdleMiB<=96);
    assert.ok(j.outputRemoved && j.binding.uniquePhysicalMatch && !j.binding.nativeConversionUsed && !j.binding.convertedCopyCreated);
    assert.equal(j.validation.sha256,r.jobs[n%2].validation.sha256);
    assert.deepEqual(j.validation.errors,[]);
    assert.deepEqual(j.validation.streams.map(s=>s.decoded),r.inputs[n%2].facts.streams.map(s=>s.decoded));
    assert.ok(j.validation.streams.every(s=>s.packetProof.packetBytesIdentical));
  }
});
