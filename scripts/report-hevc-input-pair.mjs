// Reconstruct both directions from complete output identities and the
// original native memory samples. No browser or media files are needed.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { traceLateChildren } from "./lib/late-chromium-child.mjs";
import { mp4Original, verifyHevcMp4Original } from "./lib/hevc-mp4-original-evidence.mjs";
import { replayPackedMp4Series } from "./lib/replay-hevc-mov-series.mjs";
import { summarizeProtectedWindow } from "./lib/mkv-protected-repeat-contract.mjs";
import { summarize, windowStats } from "./report-mkv-hevc-mp4.mjs";

const file = "evidence/2026-12-21T15-01-21-729Z-mkv-hevc-mp4-packed-input-pair.json";
export const prefix = file.replace(".json","-summary");
const read = path => readFile(new URL("../"+path,import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

export async function analyzeReaders() {
  const raw = await read(file);
  assert.equal(sha(raw),"6ca885ff134d225ca8fd323ebb85d38294f54f3ad488a48d0998be3573d5cc6a");
  const r=JSON.parse(raw), archive=await read(r.archive.file);
  assert.equal(sha(archive),r.archive.sha256);
  assert.equal(r.status,"failed-private-hevc-mp4-packed-input-pair");
  assert.deepEqual([r.pageErrors,r.forbiddenRequests],[[],[]]);
  assert.equal(r.failures.length,1);
  assert.match(r.failures[0],/exceeded unchanged 250 MiB gate/);
  assert.ok(r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent && r.headless && r.windowsHide);
  assert.deepEqual(r.originalBefore,r.originalAfter);
  assert.deepEqual(r.jobs.map(j=>j.reader),["256KiB","1MiB","1MiB","256KiB"]);
  const samples = JSON.parse(gunzipSync(archive,{maxOutputLength:64*1048576}));
  const trace = traceLateChildren(r,samples);
  assert.equal(r.observer.sequence,samples.length);
  assert.ok(r.blank.stable && r.loaded.stable && trace.missing===0 && r.conversions===3);
  assert.equal(r.sourcePins["workers/mkv-block-input.ts"],"7afdecd129dedce5bfe3b4330c39cf232187cb875431742f73d514b3924797a5");
  const {report:master}=await verifyHevcMp4Original(mp4Original.file,mp4Original.pin);
  const {report:baseline}=await replayPackedMp4Series("evidence/2026-12-21T14-21-41-734Z-mkv-hevc-mp4-packed-repeats.json","87ecbf3fa571b7c25d7f4b376393d298bf058dc068fd2df29018ac285dfa87b8",false);
  assert.deepEqual(r.originalBefore,master.originalBefore);
  assert.deepEqual(r.browser,baseline.browser);
  assert.deepEqual(r.staged.build,baseline.staged.build);
  for (const path of ["workers/mkv-output-pipeline.ts","workers/mkv-corrected-direct-output.ts",
    "workers/random-access-destination.ts","scripts/lib/windows-census-monitor.mjs"])
    assert.equal(r.sourcePins[path],baseline.sourcePins[path]);
  const csv = ["window,elapsed_sec,incremental_MiB,private_MiB,rss_MiB"], rows=[];
  for (const [index,j] of r.jobs.entries()) {
    const m = j.metrics, transfer = m.mkvOutputTransfer, t = m.audioInputTransport;
    assert.ok(j.selection.completeOriginalSelected && !j.selection.sourceCopyCreated);
    assert.ok(j.workerClosedAt>=j.start && j.outputRemoved && j.storageAfter.usage===0);
    assert.equal(j.cleanupAboveIdleMiB,(j.after.privateBytes-r.loaded.privateBytes)/1048576);
    assert.ok(j.cleanupAboveIdleMiB<=96 && j.after.stable);
    const active = samples.filter(s=>Date.parse(s.timestamp)>=j.start && Date.parse(s.timestamp)<=j.end);
    const stats = windowStats(active,r.blank.privateBytes);
    const row = summarize(j.reader+" "+(index+1),file,r,j,stats,csv);
    const p=transfer.minimumReads;
    rows.push({...row,calls:p.calls,physicalBytes:p.bytes,readWaitMs:p.waitMs,workerMs:m.elapsedMs});
    if (index===3) {
      assert.ok(j.state==="running" && j.cleanup.cancellationRequested && j.cleanup.terminalState==="cancelled");
      assert.ok(j.firstOverLimit.incrementalMiB>250 && stats.exceeded>0 && !j.sha256);
      continue;
    }
    assert.deepEqual(summarizeProtectedWindow(samples,{start:j.start,end:j.end},r.blank.privateBytes),j.memory);
    assert.ok(j.state==="complete" && j.binding.uniquePhysicalMatch && !j.binding.convertedCopyCreated);
    assert.equal(j.sha256,master.fullJob.validation.sha256);
    assert.equal(m.outputBytes,master.fullJob.metrics.outputBytes);
    assert.deepEqual(j.timeline,master.fullJob.validation.timeline);
    assert.equal(m.mediaReadBytes,2958853140);
    assert.equal(transfer.pipeline.completed,2908);
    assert.equal(transfer.pipeline.completedBytes,m.outputBytes);
    assert.equal(m.peakPendingOperations,1);
    assert.ok(m.queuedBytes===0 && m.pendingOperations===0 && transfer.localPackedSlot.released);
    const block = j.reader==="1MiB", capacity = block ? 1048576 : 262144;
    assert.deepEqual([p.maxBytes,p.allocations,p.short,t.peakInFlight,t.inFlight],[capacity,1,0,1,0]);
    assert.equal(t.explicitAllocatedBufferBytes,capacity);
    assert.equal(t.readCalls,p.calls);
    assert.equal(p.calls,block ? 2824 : 11290);
    if (block) assert.deepEqual(transfer.inputBlock,{capacityBytes:capacity,callbacks:11290,cachedCallbacks:8466,released:true});
    else assert.equal(transfer.inputBlock,undefined);
  }
  const data={candidateCommit:"5de89df6c389aedcebc4104a14d31e630a198bce",receipt:file,trace,rows,advance:false,
    firstPairChangePercent:100*(rows[1].workerMs/rows[0].workerMs-1),reversePairChangePercent:null};
  assert.ok(data.firstPairChangePercent>0 && rows[1].readWaitMs>rows[0].readWaitMs);
  return {data,csv:csv.join("\n")+"\n"};
}

export function renderReaders(data) {
  const lines=data.rows.map(r=>`<tr><td>${r.id}</td><td>${r.outcome}</td><td>${r.calls}</td>
<td>${(r.readWaitMs/1000).toFixed(2)}</td><td>${r.workerSeconds}</td>
<td><meter value="${r.peakOverBlankMiB}" min="0" max="350" high="250" optimum="100"></meter> ${r.peakOverBlankMiB}</td>
<td>${r.cleanedOverLoadedMiB}</td></tr>`).join("");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>HEVC input size comparison</title>
<style>body{max-width:980px;margin:3rem auto;padding:0 1rem;color:#183041;font:16px/1.55 system-ui}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}td,th{padding:9px;text-align:left;border-bottom:1px solid #acbdc6}
h1{line-height:1.15}a{color:#076963}div{overflow:auto}</style><main>
<h1>HEVC packet copy: keep 256 KiB reads</h1>
<p>Same 2,958,573,265-byte original, 24 MiB Wasm, 1 MiB local output buffer and Chrome session.
The first larger read trial took ${data.firstPairChangePercent.toFixed(1)}% longer. Reverse pair incomplete.
Three complete MP4s matched the decoded reference by SHA-256. No public release.</p>
<div><table><thead><tr><th>Reader / run</th><th>Outcome</th><th>Reads</th><th>Read wait s</th><th>Worker s</th>
<th>Peak Δ MiB</th><th>Cleanup Δ MiB</th></tr></thead><tbody>${lines}</tbody></table></div>
<p>Peak uses every private byte in the Chrome process tree relative to stable blank idle (limit 250 MiB).
Cleanup uses loaded idle. Read wait may overlap writes. Run 4 shows last progress, not a completed output.
A birth-matched on-device model process contributed ${data.trace.jobs[3].largestNewChildAtPeakMiB.toFixed(2)} MiB to its peak.</p>
<p>All output files and the browser profile were removed. <a href="${file.split("/").pop()}">Original measurements</a> ·
<a href="${prefix.split("/").pop()}.json">Run data</a> · <a href="${prefix.split("/").pop()}.csv">Timeline</a></p></main></html>\n`;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const {data,csv}=await analyzeReaders();
  for (const [extension,content] of [["json",JSON.stringify(data,null,2)+"\n"],["csv",csv],["html",renderReaders(data)]])
    await writeFile(new URL("../"+prefix+"."+extension,import.meta.url),content,{flag:"wx"});
  console.log(JSON.stringify({advance:data.advance,change:data.firstPairChangePercent}));
}
