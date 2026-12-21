import assert from "node:assert/strict";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { HEVC_MP4_ID } from "../../lib/mkv-iso-clock-qualification.ts";
import { hashLocalFile } from "./linux-mkv-scale.mjs";
import { prepareDualTrack, readAudioPlans, validateDualTrack } from "./mkv-dual-track.mjs";
import { selectOwnedLocalBrowserFile } from "./select-owned-local-browser-file.mjs";
import { bindProtectedMkvOutputValidationBacking, bindSustainedMkvOutputValidationBacking, assertOpfsOutputValidationBackingUnchanged } from "./opfs-output-validation-backing.mjs";
import { checkOriginalVideo } from "./check-mkv-mpeg4-original.mjs";
import { validateOriginalIso } from "./check-original-hevc-mov.mjs";
import { settleTree } from "./protected-mkv-mov.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./cancel-browser-conversion-before-cleanup.mjs";

const sourceName = "within-test-scaled-hevc.mkv", outputName = "within-test-scaled-hevc.mp4";
export function checkHevcMp4Original(context) {
  assert.ok(context.report.staged.hevcMp4 && context.report.control);
  return checkOriginalVideo(context, {
    name: "test.mp4", profileId: HEVC_MP4_ID, quotaGiB: 4, heapMiB: 24,
    audioPlan: /Copy.*AAC|AAC.*copied/is, videoPlan: /HEVC.*copied without decoding/is,
    bind: bindProtectedMkvOutputValidationBacking, validate: validateOriginalIso, checkSlot: checkHevcSlot,
  });
}

export async function prepareHevcMp4Control(root,runtime) {
  const seed = path.join(root,"fixtures/media/within-test-synthetic-hevc-aac.mkv");
  assert.equal(await hashLocalFile(seed),"5b8fdc40c1679299442736984826ff4d01be2e69915906ea4e31c0dde267dedc");
  const target = path.join(runtime.directory,sourceName);
  const info = await prepareDualTrack(runtime,seed,target);
  return {...info,sha256:await hashLocalFile(target)};
}

export function checkHevcSlot(m, packed = false, block = false) {
  assert.deepEqual([m.activeWorkerCount,m.peakWasmMemoryBytes,m.sharedArrayBufferBytes],[1,24*1048576,4]);
  assert.deepEqual([m.peakPendingOperations,m.pendingOperations,m.queuedBytes],[1,0,0]);
  assert.ok(m.maxReadChunkBytes > 0 && m.maxReadChunkBytes <= 262144);
  for (const key of ["maxWriteChunkBytes","peakQueuedBytes"]) assert.ok(m[key]>0 && m[key]<=(packed ? 1048576 : 262144));
  const t = m.mkvOutputTransfer, life=m.mkvInputLifecycle;
  assert.equal(t.strategy,"copy");
  assert.ok(!t.borrowedBytes && !t.slotWorker && life.opened && life.opened===life.released && !life.releaseFailures);
  if (packed) {
    assert.equal(t.avcSlot,undefined);
    assert.deepEqual(t.localPackedSlot,{capacityBytes:1048576,allocations:1,released:true});
    assert.equal(t.packing.discardedBytes,0);
    assert.equal(t.packing.full+t.packing.tails,t.pipeline.completed);
    assert.ok(t.packing.callbacks > t.pipeline.completed && m.maxWriteChunkBytes > 262144);
  } else {
    assert.equal(t.localPackedSlot,undefined);
    assert.deepEqual(t.avcSlot,{capacityBytes:262144,allocations:1,released:true});
  }
  assert.equal(t.pipeline.submitted,t.pipeline.completed);
  assert.equal(t.pipeline.completedBytes,m.outputBytes);
  assert.equal(t.copiedBytes,m.outputBytes);
  assert.ok(t.pipeline.readsDuringWrite>0 && t.minimumReads.calls>0);
  if (block) {
    assert.ok(packed && t.inputBlock.released && t.inputBlock.capacityBytes === 1048576);
    assert.ok(t.inputBlock.callbacks > t.minimumReads.calls && t.inputBlock.cachedCallbacks > 0);
    assert.equal(t.minimumReads.maxBytes,1048576);
  } else {
    assert.ok(t.minimumReads.maxBytes<=262144);
    assert.equal(t.inputBlock,undefined);
  }
  assert.deepEqual([t.minimumReads.allocations,m.audioInputTransport.explicitBufferAllocations,
    m.audioInputTransport.peakInFlight,m.audioInputTransport.inFlight],[1,1,1,0]);
}

export async function checkHevcMp4Control({page,runtime,report,samples,drain,profile,slotMonitor}) {
  report.loaded=await settleTree(drain,samples);
  await slotMonitor.capture("loaded");
  const input=path.join(runtime.directory,sourceName);
  const job={id:HEVC_MP4_ID,selection:await selectOwnedLocalBrowserFile(page,input,runtime.directory)};
  report.jobs=[job];
  await page.getByTestId("media-inspection-status").getByText(/These stream facts came from bounded local header reads/).waitFor({state:"attached"});
  await page.getByTestId("format-select").selectOption(job.id);
  assert.equal(await page.getByTestId("format-select").inputValue(),job.id);
  job.plan=await page.getByTestId("media-conversion-plan").innerText();
  assert.match(job.plan,/HEVC.*copied without decoding/is);
  job.audioPlans=await readAudioPlans(page);
  const button=page.getByTestId("convert-button");
  assert.ok(await button.isEnabled());
  await drain();
  job.start=Date.now();
  try {
    await button.click({timeout:10000});
    do {
      await pause(80);
      const state=await page.evaluate(()=>window.__WITHIN_TEST__.getState());
      job.metrics=state.metrics;
      job.state=state.jobState;
      job.error=state.error;
      if (["error","complete","cancelled"].includes(job.state)) job.end=Date.now();
      await drain();
      if (!job.end && !job.writing && job.metrics?.outputBytes) {
        job.writing=job.metrics.outputBytes;
        await slotMonitor.capture("1-writing");
      }
      assert.ok(Date.now()-job.start<30000);
    } while (!job.end);
    await slotMonitor.capture("1-terminal");
    assert.equal(job.state,"complete",job.error ?? "Incomplete HEVC copy");
    report.conversions++;
    const binding=await bindSustainedMkvOutputValidationBacking(page,profile,outputName,job.metrics.outputBytes);
    job.binding=binding.proof;
    try {
      job.outputSha256=await hashLocalFile(binding.file);
      await validateDualTrack(runtime,report.dual,binding.file,job);
      assert.equal(await hashLocalFile(input),report.dual.sha256);
      checkHevcSlot(job.metrics, report.packedHevc === "dual");
    } finally { await assertOpfsOutputValidationBackingUnchanged(binding); }
  } finally {
    job.cleanup=await cancelBrowserConversionBeforeCleanup(page);
    job.end ??= Date.now();
    job.outputRemoved=await page.evaluate(async name=>{
      const dir=await navigator.storage.getDirectory();
      for await (const [key,handle] of dir.entries()){
        if (key!==name || handle.kind!=="file") throw new Error("Unexpected destination");
        await dir.removeEntry(key);
      }
      return (await dir.entries().next()).done;
    },outputName);
    assert.ok(job.outputRemoved);
    job.after=await settleTree(drain,samples);
    await slotMonitor.capture("1-cleanup");
    job.cleanupAboveIdleMiB=(job.after.privateBytes-report.loaded.privateBytes)/1048576;
    assert.ok(job.cleanupAboveIdleMiB<=96);
    job.memory=summarizeProtectedWindow(samples,job,report.blank.privateBytes);
    assert.equal(job.memory.unavailableSamples,0);
  }
}
