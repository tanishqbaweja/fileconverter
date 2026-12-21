import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { replay } from "./lib/mkv-iso-clock-replay.mjs";
import { pairedTime,receipt,pin } from "./report-mkv-avc-write-pair.mjs";
import { groupedOrder,checkPackedOutput } from "./lib/avc-packed-output.mjs";
import { traceLateChildren } from "./lib/late-chromium-child.mjs";

const file="evidence/2026-12-21T17-18-14-719Z-mkv-avc-mp4.json";
const digest="8fc5098bc87f74cce1731ac55cd2e39547985ceefb9b5f0951cbf391eba79805";
export const prefix=file.replace(".json","-packed-comparison");
const read=path=>readFile(new URL("../"+path,import.meta.url));

export function decidePacked(rows) {
  assert.deepEqual(rows.map(j=>j.writer),groupedOrder);
  // Preserve the original four-pair speed criterion without altering
  // its historical writer labels or recomputing against a different run.
  const times=pairedTime(rows.map(r=>({writer:r.writer==="slot"?"current":"slot",elapsedMs:r.elapsedMs})));
  const peak=writer=>Math.max(...rows.filter(r=>r.writer===writer).map(r=>r.incrementalPrivateMiB));
  const slotPeak=peak("slot"), packedPeak=peak("packed");
  const memoryOK=packedPeak<=slotPeak && slotPeak<=250;
  const grouped=rows.filter(r=>r.writer==="packed");
  const fewerWrites=grouped.every(r=>r.completed<r.callbacks);
  const {wins,medianPercent,speedScreenPassed}=times;
  return {wins,medianPercent,speedScreenPassed,slotPeak,packedPeak,memoryOK,fewerWrites,
    slotMedianMs:times.currentMedianMs,packedMedianMs:times.slotMedianMs,
    pairs:times.pairs.map(p=>({first:p.first==="current"?"slot":"packed",slot:p.current,packed:p.slot,improvementPercent:p.improvementPercent})),
    advance:memoryOK && fewerWrites && speedScreenPassed};
}

export function packedFacts(job,input,oracle,index) {
  assert.equal(job.writer,groupedOrder[index]);
  assert.equal(job.round,index+1);
  assert.equal(job.id,"mkv-to-mp4-avc");
  assert.equal(job.action,"save");
  assert.equal(job.state,"complete");
  assert.ok(job.selection.productionInputElementUsed && !job.selection.contentPayloadsSent);
  assert.ok(job.outputRemoved && job.binding.uniquePhysicalMatch && !job.binding.nativeConversionUsed &&
    !job.binding.convertedCopyCreated);
  const m=job.metrics,t=m.mkvOutputTransfer,p=t.pipeline;
  assert.deepEqual([m.inputBytes,job.selection.selectedFileBytes],[163327853,163327853]);
  assert.deepEqual([m.outputBytes,job.binding.logicalBytes],[163338156,163338156]);
  assert.equal(job.validation.sha256,"7a376068ac12f4fd6ba66eef2c98c266e3b0bb0ba69116b2983838be6f51c03f");
  assert.deepEqual(job.validation,oracle.validation);
  assert.deepEqual(job.validation.errors,[]);
  assert.deepEqual(job.validation.streams.map(s=>s.decoded),input.facts.streams.map(s=>s.decoded));
  const [video,audio]=job.validation.streams.map(s=>s.packetProof);
  assert.deepEqual([video.packets,video.comparableDts,audio.packets,audio.initialSkipSamples],[1800,1800,3376,1024]);
  assert.deepEqual([video.maximumPtsDeltaUs,video.maximumDtsDeltaUs,video.maximumDurationDeltaUs],[0,0,0]);
  assert.ok(audio.maximumPtsErrorSeconds<=0.001 && audio.maximumDtsErrorSeconds<=0.001);
  assert.ok(video.packetBytesIdentical && audio.packetBytesIdentical);
  assert.equal(job.validation.timeline.tracks[1].edits.at(-1).mediaTimeTicks,"1024");
  const life=m.mkvInputLifecycle;
  assert.ok(life.opened && life.opened===life.released && !life.releaseFailures);
  assert.ok(!t.minimumReads && !t.slotWorker && !t.borrowedBytes);
  assert.deepEqual([m.peakPendingOperations,m.pendingOperations,m.queuedBytes],[1,0,0]);
  assert.deepEqual([m.activeWorkerCount,m.peakWasmMemoryBytes,m.sharedArrayBufferBytes],[1,33554432,4]);
  assert.deepEqual([m.audioInputTransport.peakInFlight,m.audioInputTransport.inFlight],[1,0]);
  assert.ok(m.maxReadChunkBytes>0 && m.maxReadChunkBytes<=262144);
  assert.ok(job.memory.validSamples>0 && job.memory.unavailableSamples===0);
  assert.equal(p.submitted,p.completed);
  assert.equal(p.completedBytes,m.outputBytes);
  assert.equal(t.copiedBytes,m.outputBytes);
  assert.ok(p.readsDuringWrite>0);
  if (job.writer==="packed") {
    checkPackedOutput(m);
    assert.equal(t.packing.callbacks,649);
  } else {
    assert.deepEqual(t.avcSlot,{capacityBytes:262144,allocations:1,released:true});
    assert.ok(!t.localPackedSlot && !t.packing);
    assert.equal(p.completed,649);
    for(const key of ["maxWriteChunkBytes","peakQueuedBytes"]) assert.ok(m[key]>0 && m[key]<=262144);
  }
  return {round:job.round,writer:job.writer,inputBytes:m.inputBytes,outputBytes:m.outputBytes,
    elapsedMs:m.elapsedMs,wallMs:job.end-job.start,MiBps:m.inputBytes/1048576*1000/m.elapsedMs,
    callbacks:t.packing?.callbacks??p.completed,completed:p.completed,blocked:p.blockedHandoffs,
    overlappedReads:p.readsDuringWrite,reads:m.audioInputTransport.readCalls,peakQueued:m.peakQueuedBytes,
    incrementalPrivateMiB:job.memory.incrementalPrivateMiB,cleanupMiB:job.cleanupAboveIdleMiB,
    activeReadings:job.memory.validSamples};
}

export async function inspectComparison() {
  let trace;
  const report=await replay(file,digest,(r,samples)=>{trace=traceLateChildren(r,samples);});
  const original=await replay(receipt,pin);
  assert.equal(original.status,"completed-mkv-avc-slot-comparison");
  assert.equal(report.status,"completed-mkv-avc-packed-comparison");
  assert.deepEqual([report.pageErrors,report.forbiddenRequests,report.failures],[[],[],[]]);
  assert.equal(report.conversions,8);
  assert.equal(report.inputs[0].sha256,"a18cf065ec6f5cefd81d1fc45a049f4908760edb8b47668854e5ff0d98a89a5e");
  for (const key of ["browser","staged","inputs","served"]) assert.deepEqual(report[key],original[key],key);
  assert.deepEqual(report.writePair,{order:groupedOrder,minimumWins:3,minimumMedianPercent:5,packed:true});
  assert.ok(report.host.safeToStart && report.availableBytes>=8*1024**3 && !report.publicEngineReplacement);
  assert.equal(report.observer.sequence,trace.valid+trace.missing);
  assert.deepEqual([...new Set(report.engineRequests)].sort(),report.served.map(a=>"/"+a.relative).sort());
  const rows=report.jobs.map((j,i)=>packedFacts(j,report.inputs[0],original.jobs[0],i));
  const result=decidePacked(rows);
  return {file,digest,browser:report.browser.version,publicApproval:false,source:report.inputs[0].sha256,
    output:report.jobs[0].validation.sha256,blankMiB:report.blank.privateBytes/1048576,loadedMiB:report.loaded.privateBytes/1048576,
    trace,...result,rows};
}

export function renderComparison(d) {
  const cols=Object.keys(d.rows[0]);
  const csv=[cols.join(","),...d.rows.map(r=>cols.map(c=>r[c]).join(","))].join("\n")+"\n";
  const html=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>H.264 destination write grouping</title>
<style>body{max-width:67rem;margin:3rem auto;padding:0 1rem;color:#193248;font:16px/1.5 system-ui}
th,td{border-bottom:1px solid #cdd7dd;padding:.55rem;text-align:left}table{font-variant-numeric:tabular-nums;border-collapse:collapse;width:100%}
div{overflow:auto}a{color:#056553}</style><main>
<h1>MKV to MP4 · grouped writes ${d.advance?"pass speed screen":"rejected"}</h1>
<p>163,327,853 bytes in, 163,338,156 bytes out. Eight full H.264 + AAC packet copies.
Same Chrome ${d.browser}, fixed 32 MiB Wasm and 256 KiB AVIO. One pending write maximum.
The normal slot is 256 KiB; packing uses one local 1 MiB slot.</p>
<p>Grouped writes won ${d.wins}/4 pairs. Median paired time reduction: ${d.medianPercent.toFixed(2)}%.
Requires three wins, 5% median reduction, fewer writes and no worse maximum memory.
No claim for multi-gigabyte files or public release.</p>
<div><table><thead><tr><th>Run</th><th>Writer</th><th>Writes</th><th>Engine time (s)</th>
<th>MiB/s</th><th>Peak Δ MiB</th><th>Cleanup Δ MiB</th></tr></thead><tbody>
${d.rows.map(r=>`<tr><td>${r.round}</td><td>${r.writer}</td><td>${r.completed}</td><td>
<meter min="0" max="${Math.max(...d.rows.map(x=>x.elapsedMs))}" value="${r.elapsedMs}"></meter>
${(r.elapsedMs/1000).toFixed(3)}</td><td>${r.MiBps.toFixed(1)}</td>
<td>${r.incrementalPrivateMiB.toFixed(2)}</td><td>${r.cleanupMiB.toFixed(2)}</td></tr>`).join("")}
</tbody></table></div><p>All Chrome processes measured relative to stable blank; cleanup relative to loaded idle.
Every output independently decoded and removed. <a href="${file.slice(9)}">Receipt</a> ·
<a href="${prefix.slice(9)}.json">Analysis</a> · <a href="${prefix.slice(9)}.csv">Timings</a></p></main></html>\n`;
  return {json:JSON.stringify(d,null,2)+"\n",csv,html};
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  assert.ok(["--write","--check"].includes(process.argv[2]));
  const data=await inspectComparison();
  for (const [ext,body] of Object.entries(renderComparison(data))) {
    const name=prefix+"."+ext;
    if (process.argv[2]==="--write") await writeFile(new URL("../"+name,import.meta.url),body,{flag:"wx"});
    else assert.equal((await read(name)).toString(),body);
  }
  console.log(JSON.stringify({advance:data.advance,median:data.medianPercent,wins:data.wins,
    slot:data.slotPeak,packed:data.packedPeak,slotMs:data.slotMedianMs,packedMs:data.packedMedianMs}));
}
