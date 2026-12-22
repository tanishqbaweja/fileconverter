// Offline replay only. The only link between old and new content results
// is the hash of every byte, never a claim that the old repeat passed.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { wideReference, checkWideSource } from "./lib/avc-wide-reference.mjs";
import { summarizeProtectedWindow } from "./lib/mkv-protected-repeat-contract.mjs";
import { slotJobFacts, slotTrace } from "./report-mkv-avc-scale.mjs";

const MiB = 1048576;
const sha = value => createHash("sha256").update(value).digest("hex");
const read = path => readFile(new URL("../"+path,import.meta.url));
const file = "evidence/2026-12-21T16-08-46-352Z-mkv-avc-mp4.json";
export const prefix = file.replace("-mkv-avc-mp4.json","-avc-wide");
const pin = "4e08fdca58cd8852859306f5af8da6a2aeb4fb5f35b9ba7edef34f06948e34e0";

export function checkWideJob(job, previous, freshSession=false) {
  const m=job.terminalMetrics ?? job.metrics;
  const input=m.audioInputTransport, output=m.mkvOutputTransfer;
  assert.equal(job.id,"mkv-to-mp4-avc");
  assert.equal(job.action,freshSession && job.round===1 ? "fresh" : "save");
  assert.match(job.startupNotice,/first 3 H.264 blocks fill the 2 MiB/);
  assert.ok(job.selection.productionInputElementUsed && !job.selection.contentPayloadsSent);
  assert.equal(job.selection.selectedFileBytes,5388722601);
  assert.ok(job.outputRemoved && job.storageBefore.usage===0 && job.storageAfter===0);
  assert.deepEqual([m.peakWasmMemoryBytes,m.sharedArrayBufferBytes,m.activeWorkerCount],[32*MiB,4,1]);
  assert.deepEqual([m.pendingOperations,m.queuedBytes,m.peakPendingOperations],[0,0,1]);
  assert.deepEqual([input.peakInFlight,input.inFlight],[1,0]);
  assert.ok(m.mkvInputLifecycle.opened && m.mkvInputLifecycle.opened===m.mkvInputLifecycle.released &&
    !m.mkvInputLifecycle.releaseFailures);
  for (const key of ["maxReadChunkBytes","maxWriteChunkBytes","peakQueuedBytes"])
    assert.ok(m[key]>0 && m[key]<=262144,key);
  assert.deepEqual(output.avcSlot,{capacityBytes:262144,allocations:1,released:true});
  assert.equal(output.pipeline.completedBytes,m.outputBytes);
  assert.equal(output.pipeline.completed,output.pipeline.submitted);
  assert.ok(!output.slotWorker && output.pipeline.readsDuringWrite>0);
  if (job.stoppedAt) {
    assert.ok(job.stopComplete>=job.stoppedAt && job.liveIncrementMiB>250);
    assert.equal(job.cleanup.terminalState,"cancelled");
    assert.ok(job.cleanup.cancellationRequested && !job.validation);
    return false;
  }
  const v=job.validation;
  assert.equal(job.state,"complete");
  assert.equal(output.copiedBytes,m.outputBytes);
  assert.equal(m.inputBytes,5388722601);
  assert.equal(m.outputBytes,5389027555);
  assert.ok(job.binding.uniquePhysicalMatch && !job.binding.nativeConversionUsed && !job.binding.convertedCopyCreated);
  assert.deepEqual(v.errors,[]);
  assert.equal(v.sha256,previous.validation.sha256);
  if(job.round===1) assert.deepEqual(v,previous.validation);
  else assert.ok(v.identicalToDecodedControl && v.timelineAndIndexVerified);
  return true;
}

export async function inspectWide() {
  const ref=await wideReference();
  const bytes=await read(file);
  assert.equal(sha(bytes),pin);
  const r=JSON.parse(bytes);
  assert.deepEqual(checkWideSource(r,ref),r.wideReference);
  assert.notEqual(r.browserBirth.createdAt,ref.control.browserBirth.createdAt);
  assert.notEqual(r.browserBirth.createdAt,ref.previous.browserBirth.createdAt);
  assert.ok(!r.publicEngineReplacement && r.staged.privateOnly && !r.staged.trialPolicySha256);
  assert.ok(r.host.safeToStart && r.preLaunch.safeToStart && r.availableBytes>=24*1024**3);
  assert.ok(r.windowsHide && r.headless && r.blank.stable && r.loaded.stable);
  assert.ok(r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  assert.deepEqual([r.pageErrors,r.forbiddenRequests],[[],[]]);
  assert.equal(r.served.length,2);
  for (const asset of r.served) {
    assert.match(asset.relative,/^engines\/remux-qualification\/within-mkv-avc-mp4\.(mjs|wasm)$/);
    assert.ok(asset.securityHeadersVerified);
    assert.deepEqual(r.staged.build.files[asset.relative.split("/").pop()],{bytes:asset.bytes,sha256:asset.sha256});
  }
  assert.deepEqual([...new Set(r.engineRequests)].sort(),r.served.map(a=>"/"+a.relative).sort());
  assert.equal(r.archive.file,file.replace(".json","-native.json.gz"));
  const archive=await read(r.archive.file);
  assert.equal(sha(archive),r.archive.sha256);
  const samples=JSON.parse(gunzipSync(archive,{maxOutputLength:128*MiB}));
  assert.equal(samples.length,r.observer.sequence);
  const session=slotTrace(r,samples);
  assert.equal(session.missing,r.memoryDiagnostic.missingSamples);
  const blank=r.blank.privateBytes, idle=r.loaded.privateBytes;
  const rows=r.jobs.map((j,i)=>{
    assert.equal(j.round,i+1);
    const verified=checkWideJob(j,ref.previous.jobs[0]);
    const end=j.end??j.stopComplete;
    const active=samples.filter(s=>Date.parse(s.timestamp)>=j.start && Date.parse(s.timestamp)<=end);
    // summarizeProtectedWindow throws on a breach; retain every reading
    // of a breach through terminal cancellation rather than clipping it.
    const valid=active.filter(s=>s.privateBytes!==null && Array.isArray(s.processes));
    assert.ok(valid.length && valid.length===active.length);
    const peak=valid.reduce((a,b)=>a.privateBytes>=b.privateBytes?a:b);
    const incremental=(peak.privateBytes-blank)/MiB;
    if (j.stoppedAt) assert.ok(incremental>250 && j.liveIncrementMiB<=incremental);
    else assert.deepEqual(j.memory,summarizeProtectedWindow(samples,{start:j.start,end},blank));
    const cleanup=(j.after.privateBytes-idle)/MiB;
    assert.equal(cleanup,j.cleanupAboveIdleMiB);
    const facts=slotJobFacts(r,j);
    assert.ok(j.after.stable && facts.stopped && facts.storageAfter===0);
    const m=j.terminalMetrics??j.metrics;
    const rss=active.map(s=>s.rssBytes).filter(Number.isFinite);
    return {round:j.round,verified,state:j.cleanup.terminalState??j.state,outputBytes:m.outputBytes,
      engineMs:verified?m.elapsedMs:null,wallMs:end-j.start,
      inputMiBps:verified?1000*m.inputBytes/MiB/m.elapsedMs:null,
      peakMiB:incremental,loadedDeltaMiB:(peak.privateBytes-idle)/MiB,
      peakRssMiB:rss.length?Math.max(...rss)/MiB:null,peakSequence:peak.sequence,cleanupMiB:cleanup,
      valid:valid.length,unavailable:active.length-valid.length,
      overLimit:active.filter(s=>s.privateBytes>blank+250*MiB).length,peakPending:m.peakPendingOperations,
      bytesAtDecision:j.stoppedAt?j.metrics.outputBytes:null,writeCalls:m.mkvOutputTransfer.pipeline.completed,
      peakQueued:m.peakQueuedBytes,readBytes:m.maxReadChunkBytes,writeBytes:m.maxWriteChunkBytes,
      wasm:m.peakWasmMemoryBytes,sab:m.sharedArrayBufferBytes,workers:m.activeWorkerCount,
      pageHeap:facts.pageHeap,workerHeap:facts.workerHeap,storageAfter:facts.storageAfter};
  });
  assert.equal(rows.filter(row=>row.verified).length,r.conversions);
  const passed=rows.length===3 && rows.every(row=>row.verified && row.peakMiB<=250 && row.cleanupMiB<=96 &&
    row.valid>0 && row.unavailable===0) && !r.failures.length;
  assert.equal(r.status,(passed?"passed":"failed")+"-mkv-avc-probe-wide-series");
  return {receipt:file,receiptSha256:pin,passed,publicApproval:false,browser:r.browser.version,
    inputBytes:5388722601,seconds:318,inputSha256:r.wideReference.source,
    verifiedOutputSha256:r.conversions?r.wideReference.output:null,blankMiB:blank/MiB,
    loadedMiB:idle/MiB,rows,session,failures:r.failures};
}

export function wideFiles(data,stem=prefix,kind="repeat",chaptered=false) {
  const title=chaptered ? "Chaptered H.264 and AAC" : "High-rate H.264 and AAC";
  const description=chaptered ? "Private browser stream copy · "+data.inputBytes.toLocaleString("en-US")+
    " bytes, "+(data.seconds??72)+" seconds. 255 chapter ranges with UTF-8 titles; "+
    (data.chapters?.packets===255 ? "exact samples checked." : "output validation incomplete.") :
    "Private browser stream copy · 5,388,722,601 bytes, 318 seconds. 5,000,000-byte timing probe,";
  const fmt = n => Number.isFinite(n) ? n.toFixed(2) : "—";
  const csv = ["second,whole_tree_above_blank_MiB,active_above_blank_MiB,valid,unavailable",
    ...data.session.timeline.map(t=>[t.second,t.peakMiB,t.activeMiB,t.samples,t.unavailable].join(","))].join("\n")+"\n";
  const rows=data.rows.map(r=>`<tr><th>${r.round}</th><td>${r.verified?"Verified":r.outcome==="cancelled"?"Cancelled":r.outcome==="write rejected"?"Write rejected":"Not saved"}</td>
<td>${r.outputBytes.toLocaleString("en-US")}</td><td>${r.verified?fmt(r.engineMs/1000):"—"}</td>
<td>${fmt(r.inputMiBps)}</td><td>${fmt(r.peakMiB)}</td><td>${fmt(r.cleanupMiB)}</td>
<td>${r.valid} / ${r.unavailable}</td></tr>`).join("");
  const ticks=data.session.timeline, max=Math.max(300,Math.ceil(data.session.peak.incrementMiB/50)*50);
  const bars=ticks.map((t,i)=>["peakMiB","activeMiB"].map((k,j)=>{
    if(!Number.isFinite(t[k]))return "";
    const y=Math.max(0,t[k]);
    return `<rect x="${i}" y="${max-y}" width="1" height="${y}" fill="${j?"#06756d":"#cdd8e3"}"><title>${t.second}s · ${fmt(t[k])} MiB</title></rect>`;
  }).join("")).join("");
  const html=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>H.264 MKV to MP4 · ${chaptered?"chapters":"high-rate opening"}</title>
<style>body{margin:2.5rem auto;max-width:1050px;padding:0 1rem;color:#192f42;font:16px/1.5 system-ui}
th,td{border-bottom:1px solid #bfccd8;text-align:left;padding:.55rem}
table{width:100%;font-variant-numeric:tabular-nums;border-collapse:collapse}h1{line-height:1.1}a{color:#06756d}div{overflow:auto}</style>
<main><h1>${title} · ${kind} ${data.passed?"passed":"gate failed"}</h1>
<p>${description}
32 MiB fixed Wasm, one 256 KiB write at a time. No public expansion.</p>
<div><table><thead><tr><th>Run</th><th>Result</th><th>Bytes written</th><th>Engine s</th>
<th>MiB/s</th><th>Peak Δ MiB</th><th>Cleanup Δ MiB</th><th>Valid / missing</th></tr></thead><tbody>${rows}</tbody></table></div>
<p>Headless Chrome ${data.browser}. Stable blank ${fmt(data.blankMiB)} MiB, loaded ${fmt(data.loadedMiB)} MiB.
All Chromium processes included. Cleanup is relative to loaded idle. A partial file is never a speed result.</p>
<svg viewBox="0 0 ${ticks.length} ${max}" width="100%" height="230" preserveAspectRatio="none" role="img" aria-label="Private memory relative to blank, one-second peaks">
${bars}<path d="M0 ${max-250}H${ticks.length}" stroke="#a82034" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>
<p>One-second peaks above blank. Teal: active jobs. Grey: whole session. Red: 250 MiB limit.
Session peak +${fmt(data.session.peak.incrementMiB)} MiB. ${data.session.sampleCount} readings, ${data.session.missing} missing.</p>
<p>All generated files and owned profile removed. <a href="${data.receipt.split("/").pop()}">Raw report</a> ·
<a href="${stem.split("/").pop()}.json">Summary</a> · <a href="${stem.split("/").pop()}.csv">Timeline</a></p></main></html>\n`;
  return {json:JSON.stringify(data,null,2)+"\n",csv,html};
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  assert.ok(["--write","--check"].includes(process.argv[2]));
  const data=await inspectWide();
  for (const [ext,body] of Object.entries(wideFiles(data))) {
    const name=prefix+"."+ext;
    if(process.argv[2]==="--write") await writeFile(new URL("../"+name,import.meta.url),body,{flag:"wx"});
    else assert.equal((await read(name)).toString(),body);
  }
  console.log(JSON.stringify({passed:data.passed,jobs:data.rows.map(r=>[r.verified,r.peakMiB,r.cleanupMiB]),session:data.session.peak}));
}
