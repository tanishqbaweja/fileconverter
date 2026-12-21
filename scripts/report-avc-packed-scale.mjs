import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile,writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { slotTrace,slotJobFacts } from "./report-mkv-avc-scale.mjs";
import { summarizeProtectedWindow } from "./lib/mkv-protected-repeat-contract.mjs";
import { packedReference,checkPackedInterruption,controlFile,controlPin } from "./lib/check-avc-packed-scale.mjs";
import { checkPackedOutput } from "./lib/avc-packed-output.mjs";

const file="evidence/2026-12-21T17-25-32-929Z-mkv-avc-mp4.json", digest="b3572056e725fd3202122730ce5764815bdb0114f8c7c724696f658e83656d06";
export const prefix=file.replace(".json","-grouped-scale");
const read=name=>readFile(new URL("../"+name,import.meta.url));
async function pinned(name,hash) {
  const data=await read(name);
  assert.equal(createHash("sha256").update(data).digest("hex"),hash);
  return data;
}
const MiB=1048576;
const actions=["fresh","cancel","save","reject","save"];

export function scaleDecision(rows,baseline) {
  const saves=rows.filter(j=>j.verified);
  const median=times=>times.slice().sort((a,b)=>a-b)[1];
  assert.equal(baseline.length,3);
  const slotMs=median(baseline);
  const packedMs=saves.length===3 ? median(saves.map(j=>j.elapsedMs)) : null;
  const reductionPercent=packedMs===null ? null : 100*(slotMs-packedMs)/slotMs;
  const safe=rows.every(j=>j.peakMiB<=250 && j.cleanupMiB<=96 && j.missing===0 &&
    j.storageAfter===0 && j.stopped && j.slotReleased && j.removed);
  const sequence=rows.length===5 && rows.every((j,i)=>j.action===actions[i] &&
    (i%2 ? j.interrupted && j.discarded : j.verified));
  const faster=packedMs!==null && reductionPercent>0 && saves.every(j=>j.writes<20978);
  return {slotMs,packedMs,reductionPercent,safe,sequence,faster};
}

function verifySave(job,prior) {
  const {metrics:m,binding:b,validation:v}=job;
  assert.equal(job.state,"complete");
  assert.equal(job.cleanup.terminalState,job.state);
  assert.ok(b.uniquePhysicalMatch && !b.nativeConversionUsed && !b.convertedCopyCreated);
  assert.deepEqual([m.inputBytes,m.outputBytes,b.logicalBytes],[5420421371,5420812642,5420812642]);
  checkPackedOutput(m);
  assert.equal(m.mkvOutputTransfer.packing.callbacks,20978);
  assert.ok(m.mkvInputLifecycle.opened && m.mkvInputLifecycle.opened===m.mkvInputLifecycle.released &&
    !m.mkvInputLifecycle.releaseFailures);
  // The pinned release replay checked every decoded stream, packet, edit and
  // index. Match all fields, not only the common output hash.
  assert.deepEqual(v,prior.validation);
  assert.ok(m.elapsedMs>0);
  return true;
}

export function driveOverlap(samples,start,end) {
  // A 10 s drive average is usable only when its entire interval falls
  // inside one job. First sample has no lower bound and is never assigned.
  const accepted=samples.filter((s,i)=>i>0 && samples[i-1].t>=start && s.t<=end &&
    s.t>samples[i-1].t && s.t-samples[i-1].t<15000 && s.data.length===6 && s.data.every(Number.isFinite));
  if (!accepted.length) return null;
  const mean=k=>accepted.reduce((n,s)=>n+s.data[k],0)/accepted.length;
  return {intervals:accepted.length,readMiBps:mean(0)/MiB,writeMiBps:mean(1)/MiB,
    idlePercent:mean(2),meanReadMs:1000*mean(3),meanWriteMs:1000*mean(4),meanQueue:mean(5)};
}


function scaleRow(r,samples,job,index,control) {
  const facts=slotJobFacts(r,job);
  assert.deepEqual([job.round,job.action,job.writer,job.id],[index+1,actions[index],"packed","mkv-to-mp4-avc"]);
  assert.deepEqual(job.selection,control.selection);
  assert.ok(job.outputRemoved && job.after.stable);
  const start=job.start, end=job.end??job.stopComplete;
  assert.ok(end>start);
  const window=samples.filter(s=>start<=Date.parse(s.timestamp) && Date.parse(s.timestamp)<=end);
  const valid=window.filter(s=>s.privateBytes!==null && s.processes);
  const peak=valid.reduce((a,b)=>a.privateBytes>=b.privateBytes?a:b);
  const peakMiB=(peak.privateBytes-r.blank.privateBytes)/MiB;
  if (job.memory) {
    assert.deepEqual(job.memory,summarizeProtectedWindow(samples,{start,end},r.blank.privateBytes));
    assert.equal(peakMiB,job.memory.incrementalPrivateMiB);
  }
  const cleanupMiB=(job.after.privateBytes-r.loaded.privateBytes)/MiB;
  assert.equal(job.cleanupAboveIdleMiB,cleanupMiB);
  const m=job.terminalMetrics??job.metrics,t=m.mkvOutputTransfer,p=t.pipeline;
  assert.equal(p.completedBytes,m.outputBytes);
  const verified=job.state==="complete" && !!job.validation && verifySave(job,control);
  const interrupted=facts.interruption && !job.stoppedAt && !!job.emptyOrAbsent;
  if (interrupted) checkPackedInterruption(job);
  if (!r.failures.length) {
    assert.ok(job.memory && job.storageAfter===0 && facts.stopped && facts.workerHeap>0 && facts.pageHeap>0);
    assert.equal(facts.acknowledgedBytes,m.outputBytes);
    assert.equal(job.cleanup.terminalState,job.state);
  }
  if (job.stoppedAt) {
    assert.ok(job.liveIncrementMiB>250 && job.stopComplete>=job.stoppedAt && job.cleanup.cancellationRequested);
    assert.equal(job.cleanup.terminalState,"cancelled");
  }
  return {...facts,round:job.round,state:job.cleanup.terminalState,verified,interrupted,
    outputBytes:m.outputBytes,elapsedMs:m.elapsedMs,wallMs:end-start,removed:job.outputRemoved,
    writes:p.completed,callbacks:t.packing.callbacks,blocked:p.blockedHandoffs,readsDuringWrite:p.readsDuringWrite,
    peakQueued:m.peakQueuedBytes,maxWrite:m.maxWriteChunkBytes,maxRead:m.maxReadChunkBytes,
    slotReleased:t.localPackedSlot.released,peakMiB,peakSequence:peak.sequence,
    valid:valid.length,missing:window.length-valid.length,cleanupMiB,
    stopBytes:job.stoppedAt?job.metrics.outputBytes:null,stopDeltaMs:job.stoppedAt?end-job.stoppedAt:null};
}

export async function inspectPackedScale() {
  const r=JSON.parse(await pinned(file,digest));
  assert.deepEqual(r.packedReference,await packedReference(r));
  const control=JSON.parse(await pinned(controlFile,controlPin));
  assert.equal(r.archive.file,file.replace(".json","-native.json.gz"));
  const bytes=await pinned(r.archive.file,r.archive.sha256);
  assert.equal(bytes.length,r.archive.bytes);
  const samples=JSON.parse(gunzipSync(bytes,{maxOutputLength:128*MiB}));
  assert.ok(samples.length && samples.length<=30000);
  assert.ok(r.host.safeToStart && r.preLaunch.safeToStart && r.availableBytes>=24*1024**3);
  assert.ok(r.headless && r.windowsHide && r.blank.stable && r.loaded.stable);
  assert.ok(r.birthCleanup.allObservedBirthsAbsent && r.ownedRuntimeRemoved);
  assert.equal(r.observer.sequence,samples.length);
  assert.equal(r.observer.processNameOrSandboxExclusions,false);
  assert.equal(r.observer.memoryFormulaChanged,false);
  assert.equal(r.birthCleanup.observedPidCount,r.browserCleanup.observedPids.length);
  assert.deepEqual(r.browserCleanup.identity,r.browserBirth);
  assert.deepEqual([...new Set([r.browserBirth.pid,...samples.flatMap(s=>(s.processes??[]).map(p=>p.pid))])],
    r.browserCleanup.observedPids);
  assert.deepEqual([r.pageErrors,r.forbiddenRequests],[[],[]]);
  assert.deepEqual(r.served,control.served);
  assert.deepEqual([...new Set(r.engineRequests)].sort(),r.served.map(x=>"/"+x.relative).sort());
  assert.ok(r.serverLaunch.arguments.includes("dist/server/wrangler.json"));
  const {timeline,...session}=slotTrace(r,samples);
  assert.equal(r.memoryDiagnostic.samples,samples.length);
  assert.equal(r.memoryDiagnostic.missingSamples,session.missing);
  const rows=r.jobs.map((j,i)=>scaleRow(r,samples,j,i,control.jobs[i]));
  const drive=JSON.parse(await pinned(prefix+"-drive.json","623f8c166a8244fb9ab8fe8b24ac51f164103e825e7eaa77884d6ba20668389b"));
  assert.equal(drive.scope,"whole drive, not browser attribution");
  for (const [i,j] of r.jobs.entries())
    rows[i].drive=driveOverlap(drive.samples,j.start,j.end??j.stopComplete);
  const baseline=control.jobs.filter(j=>j.state==="complete").map(j=>j.metrics.elapsedMs);
  const decision=scaleDecision(rows,baseline);
  const passed=decision.safe && decision.sequence && session.missing===0 && !r.failures.length;
  assert.equal(r.status,(passed?"passed":"failed")+"-mkv-avc-probe-packed-5gb");
  if (passed) {
    assert.deepEqual([r.conversions,r.slotWorkers.phases.length],[3,16]);
    assert.equal(r.memoryDiagnostic.validSamples,samples.length);
  }
  return {file,digest,controlFile,controlPin,publicApproval:false,passed,advance:passed && decision.faster,
    input:r.inputs[0].sha256,output:r.jobs[0].validation?.sha256??null,browser:r.browser.version,
    blankMiB:r.blank.privateBytes/MiB,idleMiB:r.loaded.privateBytes/MiB,baseline,
    ...decision,session,rows,failures:r.failures,timeline};
}

export function renderScaleResult(data) {
  const {timeline,...d}=data;
  const keys=Object.keys(d.rows[0]).filter(k=>k!=="drive");
  const csv=[keys.join(","),...d.rows.map(row=>keys.map(k=>row[k]).join(","))].join("\n")+"\n";
  const number=n=>n.toFixed(2);
  const max=Math.max(300,Math.ceil(d.session.peak.incrementMiB/50)*50);
  const height=n=>Math.max(0,Math.min(220,220*n/max));
  const width=960/timeline.length;
  const bars=key=>timeline.map((r,i)=>r[key]===null?"":`<rect x="${i*width}" y="${220-height(r[key])}" width="${width}" height="${height(r[key])}"/>`).join("");
  const url=prefix.slice("evidence/".length);
  const html=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>5.42 GB H.264 · private grouping test</title>
<style>body{max-width:68rem;margin:3rem auto;padding:0 1rem;color:#193248;font:16px/1.5 system-ui}
th,td{border-bottom:1px solid #cdd7dd;padding:.55rem;text-align:left}table{font-variant-numeric:tabular-nums;border-collapse:collapse;width:100%}
div{overflow:auto}a{color:#056553}svg{width:100%;background:#f5f9fa}</style><main>
<h1>5.42 GB H.264 + AAC stream copy · ${d.advance?"passed private trial":"did not advance"}</h1>
<p>Headless Windows Chrome ${d.browser}. One 1 MiB slot, one pending operation, 32 MiB fixed Wasm.
Same deterministic input as the <a href="${controlFile.slice(9)}">256 KiB control</a>.
Separate sessions, not paired. Not public acceptance or 10 GB proof.</p>
<p>Control median ${number(d.slotMs/1000)} s.
${d.packedMs===null?"Insufficient verified grouped saves for a median.":`Grouped median ${number(d.packedMs/1000)} s; time reduction ${number(d.reductionPercent)}%.`}
Only fully validated saves count for speed. All actions count for memory and cleanup.</p>
<div><table><thead><tr><th>Job</th><th>Outcome</th><th>Bytes written</th><th>Writes</th>
<th>Wall (s)</th><th>Peak Δ MiB</th><th>Cleanup Δ MiB</th></tr></thead><tbody>
${d.rows.map(r=>`<tr><td>${r.action}</td><td>${r.state}</td><td>${r.outputBytes}</td>
<td>${r.writes}</td><td>${number(r.wallMs/1000)}</td><td>${number(r.peakMiB)}</td>
<td>${number(r.cleanupMiB)}</td></tr>`).join("")}</tbody></table></div>
<h2>Complete process tree above blank</h2>
<p>Teal: active jobs including stop and abort. Grey: whole session. Red: +250 MiB.
Peak across the session: +${number(d.session.peak.incrementMiB)} MiB
(${d.session.peak.activeRound===null?"outside jobs":"job "+d.session.peak.activeRound}).
${d.session.sampleCount} readings; ${d.session.missing} unavailable. No processes excluded.</p>
<svg role="img" aria-label="Per-second peak above blank, 0 to ${max} MiB over ${timeline.length} intervals" viewBox="0 0 960 220">
<g fill="#becbd6">${bars("peakMiB")}</g><g fill="#087368">${bars("activeMiB")}</g>
<path stroke="#b33228" stroke-width="2" d="M0 ${220-height(250)}h960"/></svg>
<p>Blank ${number(d.blankMiB)} MiB. Loaded idle ${number(d.idleMiB)} MiB. Cleanup cap +96 MiB over loaded idle.
<a href="${file.slice(9)}">Receipt</a> · <a href="${url}.json">Replay</a> · <a href="${url}.csv">CSV</a> · <a href="${url}-drive.json">Drive sample</a></p>
<p>Separate 10-second Windows USB disk counters: whole drive, not Chrome alone. JSON summaries include only intervals entirely inside a job, never substitute these for conversion throughput or memory.</p>
</main></html>\n`;
  return {html,csv,json:JSON.stringify(d,null,2)+"\n"};
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  assert.ok(["--write","--check"].includes(process.argv[2]));
  const data=await inspectPackedScale();
  for(const [ext,body] of Object.entries(renderScaleResult(data))) {
    const name=prefix+"."+ext;
    if(process.argv[2]==="--write") await writeFile(new URL("../"+name,import.meta.url),body,{flag:"wx"});
    else assert.equal((await read(name)).toString(),body);
  }
  const {timeline,rows,...brief}=data;
  console.log(JSON.stringify({...brief,observedSeconds:timeline.length,jobs:rows.length}));
}
