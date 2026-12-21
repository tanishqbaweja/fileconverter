// Check recovery from actual browser events, including the interval
// between an over-budget sample and the destination's final abort.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { checkLateStop } from "./lib/mkv-avc-slot-recovery.mjs";
import { checkWideSource, requireWideSeries, wideReference } from "./lib/avc-wide-reference.mjs";
import { checkWideJob, inspectWide, wideFiles } from "./report-avc-wide.mjs";
import { slotJobFacts, slotTrace } from "./report-mkv-avc-scale.mjs";
import { summarizeProtectedWindow } from "./lib/mkv-protected-repeat-contract.mjs";

const file="evidence/2026-12-21T16-22-50-243Z-mkv-avc-mp4.json";
const pin="c4b661bb54315c22111172b64d39b7eb32aa2327fdec5e686b2d52b0a095fc64";
export const prefix=file.replace("-mkv-avc-mp4.json","-avc-wide-recovery");
const read=name=>readFile(new URL("../"+name,import.meta.url));
const sha=buf=>createHash("sha256").update(buf).digest("hex");
const MiB=1048576;
const actions=["fresh","cancel","save","reject","save"];

export function recoveryAction(job,previous) {
  assert.equal(job.action,actions[job.round-1]);
  assert.equal(job.id,"mkv-to-mp4-avc");
  assert.equal(job.selection.selectedFileBytes,5388722601);
  assert.ok(job.selection.productionInputElementUsed && !job.selection.contentPayloadsSent);
  assert.equal(job.storageBefore.usage,0);
  assert.ok(job.storageBefore.quota>5388722601*1.1);
  assert.ok(job.outputRemoved && job.storageAfter===0);
  assert.match(job.startupNotice,/first 3 H.264 blocks fill the 2 MiB/);
  const m=job.terminalMetrics??job.metrics;
  if (job.stoppedAt) {
    assert.ok(job.liveIncrementMiB>250 && job.stopComplete>=job.stoppedAt);
    assert.ok(job.cleanup.cancellationRequested && job.cleanup.terminalState==="cancelled");
    assert.deepEqual([m.queuedBytes,m.pendingOperations,m.peakPendingOperations],[0,0,1]);
    assert.ok(m.mkvOutputTransfer.avcSlot.released && m.mkvInputLifecycle.opened===m.mkvInputLifecycle.released);
    assert.equal(m.outputBytes,m.mkvOutputTransfer.pipeline.completedBytes);
    assert.ok(!job.validation);
    return "budget stop";
  }
  if (job.action==="cancel" || job.action==="reject") {
    checkLateStop(job);
    assert.ok(!job.validation && m.outputBytes<5389027555);
    return job.action==="cancel"?"cancelled":"write rejected";
  }
  checkWideJob(job,previous,true);
  return "saved";
}

export async function inspectRecovery() {
  const series=await inspectWide();
  assert.ok(series.passed && !series.publicApproval);
  const bytes=await read(file);
  assert.equal(sha(bytes),pin);
  const r=JSON.parse(bytes),ref=await wideReference();
  assert.deepEqual(checkWideSource(r,ref),r.wideReference);
  await requireWideSeries(r);
  assert.ok(!r.publicEngineReplacement && r.staged.privateOnly && !r.staged.trialPolicySha256);
  assert.deepEqual(r.served,JSON.parse(await read(series.receipt)).served);
  return checkRecoveryWindows(r,ref,file,pin,series.receipt,false);
}

// Replay both the original isolated experiment and production without
// changing either build's admission, duration, memory or cleanup rules.
export async function checkRecoveryWindows(r,ref,file,pin,seriesReceipt,packaged) {
  assert.ok(r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent && r.windowsHide && r.headless);
  assert.ok(r.preLaunch.safeToStart && r.host.safeToStart && r.availableBytes>=24*1024**3);
  assert.ok(r.blank.stable && r.loaded.stable);
  assert.deepEqual([r.pageErrors,r.forbiddenRequests],[[],[]]);
  assert.deepEqual([...new Set(r.engineRequests)].sort(),r.served.map(a=>"/"+a.relative).sort());
  assert.equal(r.archive.file,file.replace(".json","-native.json.gz"));
  const archived=await read(r.archive.file);
  assert.equal(sha(archived),r.archive.sha256);
  const samples=JSON.parse(gunzipSync(archived,{maxOutputLength:128*MiB}));
  assert.equal(samples.length,r.observer.sequence);
  const session=slotTrace(r,samples);
  assert.equal(session.missing,r.memoryDiagnostic.missingSamples);
  const blank=r.blank.privateBytes, idle=r.loaded.privateBytes;
  assert.deepEqual(r.jobs.map(j=>j.action),actions.slice(0,r.jobs.length));
  const rows=r.jobs.map((j,i)=>{
    assert.equal(j.round,i+1);
    const outcome=recoveryAction(j,ref.previous.jobs[0]);
    const verified=outcome==="saved";
    const facts=slotJobFacts(r,j);
    const end=j.end??j.stopComplete;
    const active=samples.filter(s=>Date.parse(s.timestamp)>=j.start && Date.parse(s.timestamp)<=end);
    const valid=active.filter(s=>s.privateBytes!==null && s.processes);
    assert.ok(valid.length && valid.length===active.length);
    const peak=valid.reduce((a,b)=>a.privateBytes>=b.privateBytes?a:b);
    const peakMiB=(peak.privateBytes-blank)/MiB;
    if (j.stoppedAt) assert.ok(peakMiB>250 && peakMiB>=j.liveIncrementMiB);
    else assert.deepEqual(j.memory,summarizeProtectedWindow(samples,{start:j.start,end},blank));
    const cleanupMiB=(j.after.privateBytes-idle)/MiB;
    assert.equal(cleanupMiB,j.cleanupAboveIdleMiB);
    assert.ok(j.after.stable && facts.stopped && facts.storageAfter===0);
    const m=j.terminalMetrics??j.metrics;
    const rss=valid.map(s=>s.rssBytes).filter(Number.isFinite);
    return {round:j.round,action:j.action,verified,outcome,outputBytes:m.outputBytes,wallMs:end-j.start,
      engineMs:verified?m.elapsedMs:null,inputMiBps:verified?m.inputBytes*1000/MiB/m.elapsedMs:null,
      peakMiB,loadedDeltaMiB:(peak.privateBytes-idle)/MiB,peakRssMiB:rss.length?Math.max(...rss)/MiB:null,
      peakSequence:peak.sequence,cleanupMiB,valid:valid.length,unavailable:active.length-valid.length,
      overLimit:active.filter(s=>s.privateBytes>blank+250*MiB).length,peakPending:m.peakPendingOperations,
      bytesAtDecision:j.stoppedAt?j.metrics.outputBytes:null,writeCalls:m.mkvOutputTransfer.pipeline.completed,
      peakQueued:m.peakQueuedBytes,readBytes:m.maxReadChunkBytes,writeBytes:m.maxWriteChunkBytes,
      wasm:m.peakWasmMemoryBytes,sab:m.sharedArrayBufferBytes,workers:m.activeWorkerCount,
      ...facts};
  });
  assert.equal(rows.filter(row=>row.verified).length,r.conversions);
  const passed=rows.length===5 && r.conversions===3 && rows.every(row=>row.peakMiB<=250 && row.cleanupMiB<=96 &&
    row.valid>0 && row.unavailable===0 && row.outcome!=="budget stop") && !r.failures.length;
  assert.equal(r.status,(passed?"passed":"failed")+"-mkv-avc-probe-wide-"+(packaged?"release":"recovery"));
  return {receipt:file,receiptSha256:pin,series:seriesReceipt,passed,publicApproval:false,browser:r.browser.version,
    inputBytes:5388722601,seconds:318,inputSha256:r.wideReference.source,
    verifiedOutputSha256:r.conversions?r.wideReference.output:null,blankMiB:blank/MiB,
    loadedMiB:idle/MiB,rows,session,failures:r.failures};
}

export function recoveryFiles(data) {
  return wideFiles(data,prefix,"recovery");
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  assert.ok(["--write","--check"].includes(process.argv[2]));
  const data=await inspectRecovery();
  for (const [ext,body] of Object.entries(recoveryFiles(data))) {
    const name=prefix+"."+ext;
    if(process.argv[2]==="--write") await writeFile(new URL("../"+name,import.meta.url),body,{flag:"wx"});
    else assert.equal((await read(name)).toString(),body);
  }
  console.log(JSON.stringify({passed:data.passed,jobs:data.rows.map(r=>[r.verified,r.peakMiB,r.cleanupMiB]),session:data.session.peak}));
}
