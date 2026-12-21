// Recompute memory and compare the on-disk MP4 to an independently decoded
// reference by whole-file SHA-256, track edits and (at scale) both indexes.
import assert from "node:assert/strict";
import { readFile,writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { verifyHevcMp4Original,mp4Original } from "./lib/hevc-mp4-original-evidence.mjs";
import { verifyFirstScale } from "./lib/hevc-mp4-scale-evidence.mjs";
import { scale5,verifyPackedInterruption } from "./lib/check-hevc-mp4-scale-series.mjs";
import { checkHevcSlot } from "./lib/check-hevc-mp4.mjs";
import { assertEmptyFileStorage } from "./lib/check-hevc-picked-file.mjs";
import { slotJobFacts,slotTrace } from "./report-mkv-avc-scale.mjs";
import { summarizeProtectedWindow } from "./lib/mkv-protected-repeat-contract.mjs";

const MiB=1048576;
const read=name=>readFile(new URL("../"+name,import.meta.url));
async function pinned(file,hash) {
  const bytes=await read(file);
  assert.equal(createHash("sha256").update(bytes).digest("hex"),hash);
  return bytes;
}
export const refs={
  "original": {
    "file": "evidence/2026-12-21T18-10-44-356Z-mp4-hevc-picked-original.json",
    "pin": "db794dd39bead0865503c5939a1c0b589e30ba70e88271e991d94690368560b7"
  },
  "scale": {
    "file": "evidence/2026-12-21T18-13-21-519Z-mp4-hevc-picked-5gb.json",
    "pin": "2e73385a353b906f6e70f3dc33ed5801ac4dac983d138d63a891e9301e0f04a1"
  }
};

export function confirmPickedJob(job,control,scaled) {
  assert.deepEqual([job.mode,job.actualHandle,job.selected,job.staged],["handle",true,"hevc-mp4-packed",false]);
  assert.ok(job.progress>0 && job.writing && job.outputRemoved);
  assertEmptyFileStorage(job.beforePicker);
  assertEmptyFileStorage(job.afterRemoval);
  if (job.action!=="save") {
    assert.ok(scaled);
    verifyPackedInterruption(job,control.metrics.outputBytes);
    return;
  }
  assert.equal(job.state,"complete");
  checkHevcSlot(job.metrics,true);
  assert.ok(job.binding.uniquePhysicalMatch && !job.binding.nativeConversionUsed && !job.binding.convertedCopyCreated);
  assert.equal(job.metrics.outputBytes,control.metrics.outputBytes);
  assert.equal(job.binding.logicalBytes,job.metrics.outputBytes);
  assert.equal(job.sha256,control.validation.sha256);
  assert.deepEqual(job.timeline,control.validation.timeline);
  if (scaled) assert.deepEqual(job.index,control.validation.index);
}

export async function inspectPicker(which) {
  const {file,pin}=refs[which];
  const scaled=which==="scale";
  const r=JSON.parse(await pinned(file,pin));
  const prior=scaled?scale5:mp4Original;
  const {report:reference}=await (scaled?verifyFirstScale:verifyHevcMp4Original)(prior.file,prior.pin);
  const control=reference.fullJob;
  assert.deepEqual(r.decodeReference,{...prior,bytes:control.metrics.outputBytes,sha256:control.validation.sha256});
  assert.deepEqual(r.originalBefore,reference.originalBefore);
  assert.deepEqual(r.originalAfter,r.originalBefore);
  assert.deepEqual(r.browser,reference.browser);
  assert.notEqual(r.browserBirth.createdAt,reference.browserBirth.createdAt);
  assert.deepEqual(r.staged.build,reference.staged.build);
  assert.ok(r.staged.privateOnly && !r.staged.publicAcceptance && !r.publicEngineReplacement);
  assert.ok(r.headless && r.windowsHide && r.host.safeToStart && r.preLaunch.safeToStart && r.availableBytes>=24*1024**3);
  assert.ok(r.blank.stable && r.loaded.stable && r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  assert.equal(r.observer.processNameOrSandboxExclusions,false);
  assert.equal(r.observer.memoryFormulaChanged,false);
  assert.ok(r.dismissed && r.initial!=="mkv-to-mp4-hevc");
  assert.match(r.plan,/HEVC.*copied without decoding/is);
  assert.match(r.plan,scaled?/21\.333 ms/:/105\.375 ms/);
  assert.match(r.limits,/directly to the selected file/);
  assert.deepEqual([r.pageErrors,r.forbiddenRequests,r.pageTraffic.unexpected],[[],[],0]);
  assert.notEqual(r.pickedBuild.sw,r.publicBuild.sw);
  assert.notEqual(r.pickedBuild.page.sha256,r.publicBuild.page.sha256);
  assert.equal(r.pageBinding.sha256,r.pickedBuild.page.sha256);
  assert.ok(r.pageBinding.securityHeadersVerified);
  assert.equal(r.archive.file,file.replace(".json","-native.json.gz"));
  const samples=JSON.parse(gunzipSync(await pinned(r.archive.file,r.archive.sha256),{maxOutputLength:128*MiB}));
  const {timeline,...session}=slotTrace(r,samples);
  assert.equal(samples.length,r.observer.sequence);
  assert.equal(samples.length,r.memoryDiagnostic.samples);
  assert.equal(session.missing,r.memoryDiagnostic.missingSamples);
  if (scaled) {
    assert.equal(r.fixture.sha256,reference.fixture.sha256);
    assert.equal(r.sourceAfter,r.fixture.sha256);
    assert.equal(r.fixture.bytes,5347972392);
    assert.ok(r.selection.productionInputElementUsed && !r.selection.contentPayloadsSent && !r.selection.nodeFileContentsRead);
    assert.equal(r.selection.selectedFileBytes,r.fixture.bytes);
    const original=JSON.parse(await pinned(refs.original.file,refs.original.pin));
    assert.deepEqual(r.pickedBuild,original.pickedBuild);
    assert.deepEqual(r.publicBuild,original.publicBuild);
    assert.deepEqual(r.sourcePins,original.sourcePins);
    assert.notEqual(r.browserBirth.createdAt,original.browserBirth.createdAt);
  } else {
    assert.ok(r.selection.completeOriginalSelected && !r.selection.remotePlaywrightUpload &&
      !r.selection.sourceCopyCreated && !r.selection.alternateConversionPath);
  }
  const actions=scaled?["save","cancel","save","reject","save"]:["save"];
  assert.deepEqual(r.jobs.map(j=>j.action),actions.slice(0,r.jobs.length));
  const sourceBytes=scaled?r.fixture.bytes:r.originalBefore.bytes;
  const rows=r.jobs.map((j,i)=>{
    const active=samples.filter(s=>Date.parse(s.timestamp)>=j.start && Date.parse(s.timestamp)<=j.end);
    assert.ok(active.length && active.every(s=>s.processes && Number.isFinite(s.privateBytes)));
    const peak=active.reduce((a,b)=>a.privateBytes>=b.privateBytes?a:b);
    const m=j.terminal?.metrics??j.metrics;
    const increment=(peak.privateBytes-r.blank.privateBytes)/MiB;
    const f=slotJobFacts(r,j);
    assert.equal(j.round,i+1);
    assert.equal(j.cleanupAboveIdleMiB,(j.after.privateBytes-r.loaded.privateBytes)/MiB);
    assert.ok(j.outputRemoved && j.after.stable && j.cleanupAboveIdleMiB<=96);
    assertEmptyFileStorage(j.beforePicker);
    assertEmptyFileStorage(j.afterRemoval);
    const fileStorage=j.afterRemoval.usageBreakdown.find(x=>x.storageType==="file_systems").usage;
    const {storageAfter:siteBytes,...facts}=f;
    const verified=!!j.sha256 && j.sha256===control.validation.sha256;
    let stop=null;
    if(j.memory){
      assert.deepEqual(j.memory,summarizeProtectedWindow(samples,{start:j.start,end:j.end},r.blank.privateBytes));
      assert.equal(j.sourceBytes,sourceBytes);
      confirmPickedJob(j,control,scaled);
    } else {
      assert.ok(scaled && i===2 && r.jobs.length===3 && r.failures.length===1);
      assert.match(r.failures[0],/Protected job exceeded unchanged 250 MiB gate/);
      assert.equal(j.terminal.state,"cancelled");
      assert.ok(j.terminal.actualHandle && j.terminal.mode==="handle" && j.terminal.selected==="hevc-mp4-packed");
      assert.ok(j.state==="running" && j.end>=j.firstOverLimit.at);
      const first=active.find(s=>s.privateBytes-r.blank.privateBytes>250*MiB);
      assert.equal(first.sequence,j.firstOverLimit.sequence);
      assert.equal((first.privateBytes-r.blank.privateBytes)/MiB,j.firstOverLimit.increment);
      assert.ok(increment>250 && m.outputBytes>=j.metrics.outputBytes && m.outputBytes<control.metrics.outputBytes);
      assert.deepEqual([m.peakPendingOperations,m.pendingOperations,m.queuedBytes],[1,0,0]);
      assert.equal(m.mkvInputLifecycle.opened,m.mkvInputLifecycle.released);
      assert.ok(!m.mkvInputLifecycle.releaseFailures && m.mkvOutputTransfer.localPackedSlot.released);
      assert.equal(m.mkvOutputTransfer.pipeline.completedBytes,m.outputBytes);
      const burst=session.bursts.find(b=>b.activeSamples>0 && b.role==="on_device_model.mojom.OnDeviceModelService");
      const child=s=>s.processes.find(p=>p.pid===burst.pid && p.creationFileTime===burst.creationFileTime);
      assert.ok(burst && child(peak) && child(first));
      const before=active.filter(s=>!child(s) && s.sequence<first.sequence);
      assert.ok(before.length>0);
      stop={role:burst.role,childMiBAtActivePeak:child(peak).privateBytes/MiB,decisionMiB:j.firstOverLimit.increment,
        peakBeforeChildMiB:(Math.max(...before.map(s=>s.privateBytes))-r.blank.privateBytes)/MiB,
        observedAtDecision:j.metrics.outputBytes,cleanupAcknowledged:m.outputBytes,abortMs:j.end-j.firstOverLimit.at};
    }
    assert.ok(f.stopped && f.workerHeap>0 && f.pageHeap>0);
    const rss=active.map(s=>s.rssBytes).filter(Number.isFinite);
    return {...facts,stop,siteBytes,fileStorage,round:j.round,state:j.terminal?.state??j.state,
      verified,observedBytes:m.outputBytes,wallMs:j.end-j.start,engineMs:m.elapsedMs,
      MiBps:verified?sourceBytes/MiB*1000/m.elapsedMs:null,activeSamples:active.length,
      peakMiB:increment,peakSequence:peak.sequence,overLimit:active.filter(s=>s.privateBytes-r.blank.privateBytes>250*MiB).length,
      deltaFromLoadedMiB:(peak.privateBytes-r.loaded.privateBytes)/MiB,peakRssMiB:rss.length?Math.max(...rss)/MiB:null,
      cleanupMiB:j.cleanupAboveIdleMiB,wasm:m.peakWasmMemoryBytes,sab:m.sharedArrayBufferBytes,
      peakQueued:m.peakQueuedBytes,peakPending:m.peakPendingOperations,reads:m.mkvOutputTransfer.minimumReads.calls,
      maxRead:m.maxReadChunkBytes,maxWrite:m.maxWriteChunkBytes,writes:m.mkvOutputTransfer.pipeline.completed,
      slotReleased:m.mkvOutputTransfer.localPackedSlot.released};
  });
  assert.equal(r.conversions,rows.filter(row=>row.verified).length);
  const passed=!r.failures.length && rows.length===actions.length && r.jobs.every(j=>!!j.memory) &&
    rows.every(row=>!row.overLimit && row.fileStorage===0 && row.slotReleased && (row.verified || row.interruption));
  assert.equal(r.status,(passed?"passed":"failed")+"-private-mp4-hevc-picked-"+(scaled?"5gb":"original"));
  if(passed) {
    assert.ok(!session.missing && r.pageTraffic.controlledEngineResponses>=2);
    assert.equal(r.slotWorkers.phases.length,3*rows.length+1);
    for (const list of [r.slotWorkers.playwright,r.slotWorkers.targets]) {
      assert.equal(list.filter(w=>w.role==="conversion").length,rows.length);
      assert.ok(list.every(w=>w.closed>=w.born && w.role!=="mkv-transfer"));
    }
    assert.equal(r.cacheBodies.length,2);
    for(const asset of r.served){
      assert.ok(asset.securityHeadersVerified && r.cached.includes("/"+asset.relative));
      const body=r.cacheBodies.find(b=>b.relative===asset.relative);
      assert.deepEqual([body.bytes,body.sha256],[asset.bytes,asset.sha256]);
      assert.ok(body.maxRead<=65536);
    }
  }
  return {file,pin,passed,publicApproval:false,sourceBytes,sha256:scaled?r.fixture.sha256:r.originalBefore.sha256,
    output:r.decodeReference,browser:r.browser.version,blankMiB:r.blank.privateBytes/MiB,loadedMiB:r.loaded.privateBytes/MiB,
    session,rows,failures:r.failures,timeline};
}

export function renderPicked(result){
  const {timeline,...r}=result;
  const name=r.file.slice(9).replace(".json","-summary");
  const columns=Object.keys(r.rows[0]).filter(k=>k!=="stop");
  const csv=[columns.join(","),...r.rows.map(row=>columns.map(k=>row[k]??"").join(","))].join("\n")+"\n";
  const width=960/timeline.length;
  const max=Math.max(300,Math.ceil(r.session.peak.incrementMiB/50)*50);
  const y=n=>220*Math.max(n,0)/max;
  const bars=k=>timeline.map((v,i)=>v[k]===null?"":`<rect x="${width*i}" y="${220-y(v[k])}" width="${width}" height="${y(v[k])}"/>`).join("");
  const html=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>HEVC selected file · ${r.sourceBytes} B</title>
<style>body{max-width:68rem;margin:3rem auto;padding:0 1rem;color:#183041;font:16px/1.55 system-ui}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}td,th{padding:9px;text-align:left;border-bottom:1px solid #acbdc6}
a{color:#076963}div{overflow:auto}svg{width:100%;background:#f5f9fa}</style><main>
<h1>HEVC + AAC to MP4 · ${r.passed?"private picker passed":"private picker stopped"}</h1>
<p>Headless Windows Chrome ${r.browser}. Single-file picker with adapted OS dialog; no test bridge.
${r.sourceBytes.toLocaleString("en-US")} input bytes. Verified outputs match the independently decoded
MP4 by SHA-256 and timeline. Packet copy, not re-encoding. No public approval.</p>
${r.passed?"":`<p>The first recovery save stopped after exceeding +250 MiB.
The active peak included ${r.rows.at(-1).stop.childMiBAtActivePeak.toFixed(2)} MiB from Chrome's on-device model service.
The later session peak of +${r.session.peak.incrementMiB.toFixed(2)} MiB was outside the conversion.
No child excluded. Both later actions remain untested. Partial data discarded.</p>`}
<div><table><thead><tr><th>Action</th><th>State</th><th>Acknowledged bytes</th>
<th>Engine s</th><th>Peak Δ MiB</th><th>Cleanup Δ MiB</th><th>OPFS left (B)</th></tr></thead>
<tbody>${r.rows.map(row=>`<tr><td>${row.action}</td><td>${row.state}</td>
<td>${row.observedBytes}</td><td>${(row.engineMs/1000).toFixed(2)}</td><td>${row.peakMiB.toFixed(2)}</td>
<td>${row.cleanupMiB.toFixed(2)}</td><td>${row.fileStorage}</td></tr>`).join("")}</tbody></table></div>
<h2>All Chrome processes above stable blank</h2>
<p>Teal: active jobs. Grey: whole session. Red: +250 MiB. Blank: ${r.blankMiB.toFixed(2)} MiB.
Loaded idle: ${r.loadedMiB.toFixed(2)} MiB. Cleanup cap: +96 MiB over loaded idle.
${r.session.sampleCount} readings; ${r.session.missing} missing.</p>
<svg role="img" aria-label="One-second peaks, zero to ${max} MiB" viewBox="0 0 960 220">
<g fill="#bdcdd9">${bars("peakMiB")}</g><g fill="#09786c">${bars("activeMiB")}</g>
<path stroke="#b33228" stroke-width="2" d="M0 ${220-y(250)}h960"/></svg>
<p>File storage is measured separately from the service worker and static app cache.
<a href="${r.file.slice(9)}">Receipt</a> · <a href="${name}.json">Data</a> ·
<a href="${name}.csv">Jobs</a></p></main></html>\n`;
  return {html,csv,json:JSON.stringify(r,null,2)+"\n"};
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  assert.ok(["--write","--check"].includes(process.argv[2]));
  for(const key of Object.keys(refs)){
    const result=await inspectPicker(key);
    for(const [ext,body] of Object.entries(renderPicked(result))){
      const file=result.file.replace(".json","-summary."+ext);
      if(process.argv[2]==="--write") await writeFile(new URL("../"+file,import.meta.url),body,{flag:"wx"});
      else assert.equal((await read(file)).toString(),body);
    }
    console.log(JSON.stringify({key,passed:result.passed,jobs:result.rows.length,session:result.session.peak,
      maxPeak:Math.max(...result.rows.map(r=>r.peakMiB)),maxCleanup:Math.max(...result.rows.map(r=>r.cleanupMiB))}));
  }
}
