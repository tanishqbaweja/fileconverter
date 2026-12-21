// Production picker and lifecycle, no test URL. The headless adapter below
// supplies the destination file handle, never a substitute conversion.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { lstat,open,readFile,statfs } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import path from "node:path";
import { HEVC_MP4_BASE, HEVC_MP4_ID } from "../../lib/mkv-iso-clock-qualification.ts";
import { readBuiltMkvConverterPage,verifyStaticAsset } from "./mkv-static-package.mjs";
import { stageHevcMp4,verifyHevcMp4 } from "./stage-hevc-mp4.mjs";
import { mp4Original,verifyHevcMp4Original } from "./hevc-mp4-original-evidence.mjs";
import { verifyFirstScale } from "./hevc-mp4-scale-evidence.mjs";
import { scale5,rejectPackedWrite,verifyPackedInterruption } from "./check-hevc-mp4-scale-series.mjs";
import { createLargeMkvScalingSource } from "./mkv-large-scaling.mjs";
import { selectExactLocalOriginal } from "./mpeg2-original-gate.mjs";
import { selectOwnedLocalBrowserFile } from "./select-owned-local-browser-file.mjs";
import { bindProtectedMkvOutputValidationBacking,bindScalingMkvOutputValidationBacking,
  assertOpfsOutputValidationBackingUnchanged } from "./opfs-output-validation-backing.mjs";
import { hashLocalFile } from "./linux-mkv-scale.mjs";
import { readMkvMp4TimelineBoxes } from "./mkv-mp4-timeline-boxes.mjs";
import { inspectScaleIndex } from "./mkv-avc-scale.mjs";
import { settleTree } from "./protected-mkv-mov.mjs";
import { inspectStressHostMemory } from "./host-memory-preflight.mjs";
import { checkHevcSlot } from "./check-hevc-mp4.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";
import { observeMkvWorkerLifetimes,workerRole } from "./mkv-worker-lifetimes.mjs";
import { staticKeys,verifyCacheBody } from "./iso-clock-offline.mjs";

const MiB=1048576;
const marker="private-hevc-picker";

async function build(root,runtime,enabled) {
  const env={...runtime.env,WITHIN_LOCAL_MKV_PICKER:enabled?"hevc":"0"};
  await promisify(execFile)(process.execPath,["scripts/run-vinext.mjs","build"],
    {cwd:root,env,windowsHide:true,timeout:180000,maxBuffer:4*MiB});
  const page=await readBuiltMkvConverterPage(root);
  const client=path.join(root,"dist/client");
  const js=await readFile(path.join(client,page.relative),"utf8");
  assert.equal(js.includes(marker),enabled,"Incorrect picked HEVC mode");
  const sw=path.join(client,"sw.js");
  const script=await readFile(sw,"utf8");
  for(const ext of [".mjs",".wasm"]) assert.equal(script.includes(JSON.stringify(HEVC_MP4_BASE+ext)),enabled);
  return {page,sw:await hashLocalFile(sw)};
}

export async function prepareHevcPicker(root,runtime,report,scaled) {
  report.pickedHevc=scaled?"5gb":"original";
  report.scope="Private HEVC/AAC MP4 via the ordinary selected-file UI, headless dialog adapter. No publication or native OS dialog claim.";
  const ref=scaled?scale5:mp4Original;
  const {report:prior}=await (scaled?verifyFirstScale:verifyHevcMp4Original)(ref.file,ref.pin);
  assert.deepEqual(report.browser,prior.browser);
  assert.deepEqual(report.originalBefore,prior.originalBefore);
  report.decodeReference={...ref,bytes:prior.fullJob.metrics.outputBytes,sha256:prior.fullJob.validation.sha256};
  try {
    report.pickedBuild=await build(root,runtime,true);
    report.staged=await stageHevcMp4(root,runtime);
  } finally {
    report.publicBuild=await build(root,runtime,false);
  }
  assert.notEqual(report.pickedBuild.page.sha256,report.publicBuild.page.sha256);
  assert.notEqual(report.pickedBuild.sw,report.publicBuild.sw);
  assert.deepEqual(report.staged.build,prior.staged.build);
  if (scaled) {
    const {file,...fixture}=await createLargeMkvScalingSource(runtime);
    const info=await lstat(file);
    assert.ok(info.isFile() && !info.isSymbolicLink() && info.blocks*512>=info.size);
    assert.equal(info.size,prior.fixture.bytes);
    const sha256=await hashLocalFile(file);
    assert.equal(sha256,prior.fixture.sha256);
    report.fixture={...fixture,sha256};
  }
  report.preLaunch=await inspectStressHostMemory();
  assert.ok(report.preLaunch.safeToStart);
  console.log(JSON.stringify({prepared:report.pickedHevc,bytes:report.fixture?.bytes??report.originalBefore.bytes}));
  return prior.fullJob;
}

export async function verifyPickedHevc(origin,report) {
  const {page}=report.pickedBuild;
  report.pageBinding=await verifyStaticAsset(origin,page.relative,page,/^(?:text|application)\/javascript/);
  return verifyHevcMp4(origin,report.staged);
}

// No access to input or output data; observe only existing control counters.
// Forward the same arguments to the original Worker. Keep one sample only.
export async function observeSelectedFile(name) {
  if (location.hostname!=="127.0.0.1" || location.search || window.__WITHIN_TEST__)
    throw new Error("Expected the isolated picked-file page");
  const dir=await navigator.storage.getDirectory();
  if (!(await dir.entries().next()).done) throw new Error("Expected empty test storage");
  const state=window.__pickedHEVC={calls:0,started:0,current:null};
  Object.defineProperty(window,"showSaveFilePicker",{configurable:true,value:async options=>{
    if (options.suggestedName!==name || ++state.calls>6) throw new Error("Unexpected save request");
    if (state.calls===1) throw new DOMException("Dismissed","AbortError");
    return dir.getFileHandle(name,{create:true});
  }});
  const send=Worker.prototype.postMessage;
  Worker.prototype.postMessage=function(...args){
    const message=args[0];
    if(message?.type==="start" && message.profileId==="mkv-to-mp4-hevc"){
      const {jobId,destination}=message;
      const current=state.current={round:++state.started,state:"running",mode:destination?.mode,
        actualHandle:destination?.handle instanceof FileSystemFileHandle,sourceBytes:message.file.size,
        selected:message.privateIsoClock,progress:0,metrics:null};
      const observe=({data})=>{
        if (data.jobId!==jobId || !data.metrics) return;
        current.metrics=data.metrics;
        if(data.type==="progress"){current.progress++;return;}
        current.state=data.type;
        current.staged=Boolean(data.opfsName);
        if(data.type==="error") current.error=String(data.message).slice(0,400);
        this.removeEventListener("message",observe,true);
      };
      this.addEventListener("message",observe,true);
    }
    return Reflect.apply(send,this,args);
  };
}

async function cleanup(page,name) {
  return page.evaluate(async key=>{
    const dir=await navigator.storage.getDirectory();
    for await (const [entry,handle] of dir.entries()){
      if(handle.kind!=="file" || entry!==key) throw new Error("Unexpected output");
      await dir.removeEntry(entry);
    }
    return (await dir.entries().next()).done;
  },name);
}

async function validatePickedSave({page,profile,report,prior,scaled,name},job) {
  const bytes=report.decodeReference.bytes;
  assert.equal(job.metrics.outputBytes,bytes);
  checkHevcSlot(job.metrics,true);
  const bind=scaled?bindScalingMkvOutputValidationBacking:bindProtectedMkvOutputValidationBacking;
  const binding=await bind(page,profile,name,bytes);
  job.binding=binding.proof;
  try {
    job.sha256=await hashLocalFile(binding.file);
    assert.equal(job.sha256,report.decodeReference.sha256);
    job.timeline=await readMkvMp4TimelineBoxes(binding.file,scaled?{scalingPrefix:true}:{protectedPrefix:true});
    assert.deepEqual(job.timeline,prior.validation.timeline);
    if(scaled) {
      const fd=await open(binding.file,"r");
      try { job.index=await inspectScaleIndex(fd,bytes); } finally { await fd.close(); }
      assert.deepEqual(job.index,prior.validation.index);
    }
    report.conversions++;
  } finally { await assertOpfsOutputValidationBackingUnchanged(binding); }
}

export function assertEmptyFileStorage(snapshot) {
  assert.equal(snapshot.overrideActive,false);
  assert.deepEqual(snapshot.usageBreakdown.filter(d=>d.storageType==="file_systems"),
    [{storageType:"file_systems",usage:0}]);
  for(const d of snapshot.usageBreakdown)
    if (!["cache_storage","service_workers"].includes(d.storageType)) assert.equal(d.usage,0);
}

async function pickedJob(ctx,action,round) {
  const {page,report,origin,samples,drain,watch,name,scaled,runtime}=ctx;
  const disk=await statfs(runtime.directory);
  assert.ok(disk.bavail*disk.bsize>=12*1024**3);
  const job={round,action};
  report.jobs.push(job);
  const button=page.getByTestId("convert-button"), picker=page.locator(".destination-button");
  const storage=()=>page.evaluate(async()=>{
    const {usage,quota}=await navigator.storage.estimate();
    return {usage,quota};
  });
  const sample=()=>page.evaluate(()=>window.__pickedHEVC.current);
  const capture=async suffix=>{
    const snap=await watch.capture(round+"-"+suffix);
    snap.storage=await storage();
    await drain();
    return snap;
  };
  let seen=samples.length;
  try {
    job.beforePicker=await ctx.quota.send("Storage.getUsageAndQuota",{origin});
    assertEmptyFileStorage(job.beforePicker);
    if(round===1){
      assert.ok(await button.isDisabled());
      await picker.click();
      assert.ok(await button.isDisabled());
      report.dismissed=await page.evaluate(async()=>window.__pickedHEVC.calls===1 &&
        (await (await navigator.storage.getDirectory()).entries().next()).done);
      assert.ok(report.dismissed);
    }
    await picker.click();
    await page.waitForFunction(n=>window.__pickedHEVC.calls===n,round+1);
    await picker.filter({hasText:name}).waitFor({timeout:5000});
    await page.waitForFunction(()=>!document.querySelector('[data-testid="convert-button"]').disabled);
    job.storageBefore=await storage();
    assert.ok(job.storageBefore.quota-job.storageBefore.usage>(scaled?6:4)*1024**3);
    assert.equal(await page.evaluate(()=>performance.timeOrigin),report.tabOrigin);
    const fail=action==="reject"?page.waitForEvent("worker",{
      predicate:w=>workerRole(w.url(),origin)==="conversion",timeout:15000
    }).then(w=>w.evaluate(rejectPackedWrite,origin)).then(value=>({value}),error=>({error})):null;
    await drain();
    seen=samples.length;
    job.start=Date.now();
    await button.click({timeout:10000});
    if (fail) {
      const result=await fail;
      if(result.error) throw result.error;
      assert.equal(result.value,2**32);
      job.rejectAt=result.value;
    }
    for(;;){
      await delay(250);
      const current=await sample();
      if(current?.round===round) {
        Object.assign(job,current);
        if(current.state!=="running") job.end=Date.now();
      }
      await drain();
      for(;seen<samples.length;seen++){
        const s=samples[seen],time=Date.parse(s.timestamp);
        if(time<job.start || time>(job.end??Infinity)) continue;
        assert.ok(s.processes && s.privateBytes!==null,"Unavailable active reading");
        const increment=(s.privateBytes-report.blank.privateBytes)/MiB;
        if(increment>250) {
          job.firstOverLimit={sequence:s.sequence,increment,at:Date.now()};
          throw new Error("Full Chrome tree exceeded 250 MiB: "+increment);
        }
      }
      assert.deepEqual(report.pageErrors,[]);
      assert.ok(Date.now()-job.start<420000);
      if(job.end) break;
      const bytes=job.metrics?.outputBytes??0;
      if(bytes>MiB && !job.writing) {
        job.writing=bytes;
        await capture("writing");
      }
      if(action==="cancel" && !job.acknowledged && bytes>=2**32) {
        job.acknowledged=bytes;
        job.cancelAt=Date.now();
        await page.getByRole("button",{name:"Cancel safely",exact:true}).click({timeout:5000});
      }
      if(!job.metrics && Date.now()-job.start>15000 && await page.locator('[role="alert"]').count())
        throw new Error("Picker failed before first worker progress");
    }
    await capture("terminal");
    assert.equal(job.mode,"handle");
    assert.ok(job.actualHandle && !job.staged && job.progress>0 && job.writing);
    assert.equal(job.sourceBytes,report.fixture?.bytes??report.originalBefore.bytes);
    assert.equal(job.selected,"hevc-mp4-packed");
    assert.deepEqual([job.metrics.queuedBytes,job.metrics.pendingOperations],[0,0]);
    if(action==="save"){
      assert.equal(job.state,"complete",job.error??"Missing successful HEVC save");
      await page.getByRole("button",{name:"Convert again",exact:true}).waitFor({timeout:5000});
      console.log(JSON.stringify({phase:"validating",round,ms:job.metrics.elapsedMs,bytes:job.metrics.outputBytes}));
      await validatePickedSave(ctx,job);
    } else {
      job.emptyOrAbsent=await page.evaluate(async name=>{
        for await(const [entry,handle] of (await navigator.storage.getDirectory()).entries())
          if(entry!==name || handle.kind!=="file" || (await handle.getFile()).size!==0) return false;
        return true;
      },name);
      verifyPackedInterruption(job,report.decodeReference.bytes);
    }
  } finally {
    const cancel=page.getByRole("button",{name:"Cancel safely",exact:true});
    if(job.start && !job.end){
      if(await cancel.isVisible()){
        await cancel.click({timeout:5000});
        await cancel.waitFor({state:"hidden",timeout:30000});
      }
      job.end=Date.now();
      const terminal=await sample();
      if(terminal?.round===round) job.terminal=terminal;
      await capture("terminal");
    }
    job.outputRemoved=await cleanup(page,name);
    assert.ok(job.outputRemoved);
    job.after=await settleTree(drain,samples);
    const after=await capture("cleanup");
    job.storageAfter=after.storage;
    job.cleanupAboveIdleMiB=(job.after.privateBytes-report.loaded.privateBytes)/MiB;
    assert.ok(job.cleanupAboveIdleMiB<=96);
    job.afterRemoval=await ctx.quota.send("Storage.getUsageAndQuota",{origin});
    assertEmptyFileStorage(job.afterRemoval);
    if(job.start){
      assert.deepEqual(after.readers,[]);
      assert.ok(after.realms.every(r=>r.type!=="worker"));
      for(const rows of [watch.record.playwright,watch.record.targets]){
        const conversions=rows.filter(w=>w.role==="conversion");
        assert.equal(conversions.length,round);
        assert.ok(conversions.every(w=>w.closed>=w.born && w.closed<=after.startedAt));
      }
      job.memory=summarizeProtectedWindow(samples,{start:job.start,end:job.end},report.blank.privateBytes);
      assert.equal(job.memory.unavailableSamples,0);
      console.log(JSON.stringify({phase:"cleanup",round,action,state:job.state,outputBytes:job.metrics?.outputBytes,
        peakMiB:job.memory.incrementalPrivateMiB,cleanupMiB:job.cleanupAboveIdleMiB}));
    }
  }
}

export async function checkPickedHevc(ctx) {
  const {page,profile,browser,debugPort,origin,report,runtime,original,drain,samples}=ctx;
  const scaled=report.pickedHevc==="5gb";
  const name=scaled?"within-test-scaled-hevc.mp4":"test.mp4";
  const source=scaled?path.join(runtime.directory,"within-test-scaled-hevc.mkv"):original;
  const debugPath=(await readFile(path.join(profile,"DevToolsActivePort"),"utf8")).trim().split(/\r?\n/)[1];
  assert.match(debugPath,/^\/devtools\/browser\/[a-f0-9-]+$/);
  const watch=await observeMkvWorkerLifetimes({page,browser,origin,socketUrl:"ws://127.0.0.1:"+debugPort+debugPath});
  report.slotWorkers=watch.record;
  const quota=await page.context().newCDPSession(page);
  try {
    report.jobs=[];
    await page.goto(origin+"/");
    assert.equal(page.url(),origin+"/");
    await page.locator(".readiness.ready").filter({hasText:/^Ready$/}).waitFor({state:"attached",timeout:15000});
    await page.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL===location.origin+"/sw.js",undefined,{timeout:15000});
    assert.ok(await page.evaluate(()=>crossOriginIsolated && !window.__WITHIN_TEST__));
    await page.evaluate(observeSelectedFile,name);
    report.tabOrigin=await page.evaluate(()=>performance.timeOrigin);
    report.loaded=await settleTree(drain,samples);
    await watch.capture("loaded");
    report.selection=scaled?await selectOwnedLocalBrowserFile(page,source,runtime.directory):await selectExactLocalOriginal(page,source);
    await page.getByTestId("private-hevc-picker").waitFor({timeout:15000});
    const select=page.getByTestId("format-select");
    report.initial=await select.inputValue();
    assert.notEqual(report.initial,HEVC_MP4_ID);
    await select.selectOption(HEVC_MP4_ID);
    report.plan=await page.getByTestId("media-conversion-plan").innerText();
    assert.match(report.plan,/HEVC.*copied without decoding/is);
    assert.match(report.plan,scaled?/21\.333 ms/:/105\.375 ms/);
    report.limits=await page.locator(".limitations").textContent();
    assert.match(report.limits,/directly to the selected file/);
    const actions=scaled?["save","cancel","save","reject","save"]:["save"];
    for(const [i,action] of actions.entries())
      await pickedJob({...ctx,scaled,name,watch,quota},action,i+1);
    assert.equal(report.conversions,scaled?3:1);
    assert.equal(report.pageTraffic.unexpected,0);
    assert.ok(report.pageTraffic.controlledEngineResponses>=2);
    assert.deepEqual(report.pageErrors,[]);
    assert.equal(await page.evaluate(()=>window.__pickedHEVC.started),actions.length);
    assert.equal(await page.evaluate(()=>performance.timeOrigin),report.tabOrigin);
    report.cached=await staticKeys(page,ctx.assets,origin,report.served.map(a=>"/"+a.relative));
    report.cacheBodies=[];
    for(const a of report.served) report.cacheBodies.push(await verifyCacheBody(page,a,origin));
  } finally {
    try { await quota.detach(); } finally { await watch.close(); }
    if(scaled) {
      report.sourceAfter=await hashLocalFile(source);
      assert.equal(report.sourceAfter,report.fixture.sha256);
    }
  }
}
