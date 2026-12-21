// Replay both full-input orders without needing user media or a live CI artifact.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile,writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { traceLateChildren } from "./lib/late-chromium-child.mjs";
import { mp4Original,verifyHevcMp4Original } from "./lib/hevc-mp4-original-evidence.mjs";
import { summarizeProtectedWindow } from "./lib/mkv-protected-repeat-contract.mjs";
import { summarize,windowStats } from "./report-mkv-hevc-mp4.mjs";
import { decide } from "./report-hevc-writer-pair.mjs";
import { checkHevcSlot } from "./lib/check-hevc-mp4.mjs";
import { hevcMp4Build } from "./lib/stage-hevc-mp4.mjs";

const file="evidence/2026-12-21T17-54-36-265Z-mkv-hevc-mp4-packed-native-pair.json";
export const prefix=file.replace(".json","-summary");
const read=name=>readFile(new URL("../"+name,import.meta.url));
const sha=data=>createHash("sha256").update(data).digest("hex");
export function nativeDecision(rows) {
  assert.deepEqual(rows.map(r=>r.writer),["256k","1m","1m","256k"].slice(0,rows.length));
  const pairs=decide(rows);
  const fewerCallbacks=pairs.bothComplete && rows[1].callbacks<rows[0].callbacks && rows[2].callbacks<rows[3].callbacks;
  return {...pairs,fewerCallbacks,advance:pairs.advance && fewerCallbacks};
}

export const head="e2046fb1370973d6b44434d28ed54100a148da25", run="50862236494";
const wasmName="within-mkv-hevc-mp4.wasm";
export function verifyLink(control,candidate) {
  const flag="-DWITHIN_AVIO_OUTPUT_BUFFER_SIZE=1048576";
  assert.ok(!control.link.includes(flag));
  const link=control.link.slice();
  assert.equal(link[2],"-DWITHIN_VIDEO_THREADS=1");
  link.splice(3,0,flag);
  const wasm=candidate.files[wasmName];
  assert.ok(wasm.bytes>0 && wasm.bytes<1048576);
  assert.match(wasm.sha256,/^[a-f0-9]{64}$/);
  assert.notEqual(wasm.sha256,control.files[wasmName].sha256);
  assert.deepEqual(candidate,{...control,head,run,link,files:{...control.files,[wasmName]:wasm}});
}

export async function verifyNativeReceipt(report) {
  const raw=await read("evidence/2026-12-21-hevc-native-output-ci.json");
  assert.equal(sha(raw),"78ce8156243d346e011760a530422ddbc1c2435977e8b1debd2c9bcf5d77c962");
  const {headSha,conclusion,jobs,...proof}=JSON.parse(raw);
  assert.deepEqual(proof,report.nativeBuild);
  const {archives,build,pin}=proof;
  assert.equal(headSha,build.head);
  assert.equal(conclusion,"success");
  assert.equal(jobs.length,2);
  assert.equal(new Set(archives.map(a=>a.id)).size,2);
  assert.ok(jobs.every(j=>j.conclusion==="success" && j.steps.includes("Compile CPU-only engine") &&
    j.steps.some(s=>s.startsWith("Remove owned SDK"))));
  assert.equal(sha(JSON.stringify(build,null,2)+"\n"),pin);
  const {build:control}=await hevcMp4Build();
  assert.deepEqual(control,report.staged.build);
  verifyLink(control,build);
  const asset=report.served.find(a=>a.relative.endsWith("-native.wasm"));
  assert.deepEqual({bytes:asset.bytes,sha256:asset.sha256},build.files[wasmName]);
  return proof;
}

export async function analyzeNative() {
  const raw=await read(file);
  assert.equal(sha(raw),"a0cd3608a4f38ead83eaef9b18c0ea269597d42d0697d6280f38a280f384e03f");
  const r=JSON.parse(raw);
  const proof=await verifyNativeReceipt(r);
  assert.equal(r.archive.file,file.replace(".json","-native.json.gz"));
  assert.equal(r.status,"passed-private-hevc-mp4-packed-native-pair");
  assert.deepEqual([r.failures,r.pageErrors,r.forbiddenRequests],[[],[],[]]);
  assert.equal(r.conversions,4);
  assert.equal(r.jobs.length,4);
  assert.ok(r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent && r.headless && r.windowsHide);
  assert.deepEqual(r.originalBefore,r.originalAfter);
  const archive=await read(r.archive.file);
  assert.equal(sha(archive),r.archive.sha256);
  const samples=JSON.parse(gunzipSync(archive,{maxOutputLength:64*1048576}));
  const trace=traceLateChildren(r,samples);
  assert.equal(r.observer.sequence,samples.length);
  assert.ok(r.blank.stable && r.loaded.stable && !trace.missing);
  assert.equal(r.observer.processNameOrSandboxExclusions,false);
  assert.equal(r.observer.memoryFormulaChanged,false);
  const {report:master}=await verifyHevcMp4Original(mp4Original.file,mp4Original.pin);
  assert.deepEqual(r.originalBefore,master.originalBefore);
  assert.deepEqual(r.browser,master.browser);
  assert.notEqual(r.browserBirth.createdAt,master.browserBirth.createdAt);
  assert.deepEqual(r.engineRequests,r.jobs.flatMap(j=>j.engines));
  const csv=["window,elapsed_sec,incremental_MiB,private_MiB,rss_MiB"], rows=[];
  for(const [i,j] of r.jobs.entries()){
    const m=j.metrics,t=m.mkvOutputTransfer;
    const base="/engines/remux-qualification/within-mkv-hevc-mp4";
    assert.deepEqual(j.engines,[base+".mjs",base+(j.writer==="1m"?"-native":"")+".wasm"]);
    assert.ok(j.selection.completeOriginalSelected && !j.selection.sourceCopyCreated);
    assert.ok(j.workerClosedAt>=j.start && j.outputRemoved && j.storageAfter.usage===0);
    assert.equal(j.cleanupAboveIdleMiB,(j.after.privateBytes-r.loaded.privateBytes)/1048576);
    assert.ok(j.cleanupAboveIdleMiB<=96 && j.after.stable);
    assert.equal(j.state,"complete");
    assert.ok(j.binding.uniquePhysicalMatch && !j.binding.convertedCopyCreated && !j.binding.nativeConversionUsed);
    assert.equal(j.sha256,master.fullJob.validation.sha256);
    assert.equal(m.outputBytes,master.fullJob.metrics.outputBytes);
    assert.deepEqual(j.timeline,master.fullJob.validation.timeline);
    checkHevcSlot(m,true);
    assert.equal(m.mediaReadBytes,2958853140);
    assert.equal(t.minimumReads.calls,11290);
    assert.equal(t.packing.seeks,0);
    assert.equal(t.nativeCallbackPeak,j.writer==="1m"?1048576:262144);
    if(j.writer==="256k") assert.deepEqual([t.packing.callbacks,t.pipeline.completed],[13431,2908]);
    const active=samples.filter(s=>Date.parse(s.timestamp)>=j.start && Date.parse(s.timestamp)<=j.end);
    const stats=windowStats(active,r.blank.privateBytes);
    assert.deepEqual(summarizeProtectedWindow(samples,{start:j.start,end:j.end},r.blank.privateBytes),j.memory);
    const row=summarize(j.writer+" "+(i+1),file,r,j,stats,csv);
    rows.push({...row,writer:j.writer,workerMs:m.elapsedMs,exactPeakMiB:trace.jobs[i].incrementalMiB,
      callbacks:t.packing.callbacks,callbackPeak:t.nativeCallbackPeak,blocked:t.pipeline.blockedHandoffs,
      split:t.packing.split,readWaitMs:t.minimumReads.waitMs});
  }
  const data={receipt:file,buildPin:proof.pin,trace,rows,...nativeDecision(rows),publicApproval:false};
  return {data,csv:csv.join("\n")+"\n"};
}

export function renderNative(d) {
  const lines=d.rows.map(r=>`<tr><td>${r.id}</td><td>${r.callbacks}</td>
<td>${r.acknowledgedWrites}</td><td>${r.split}</td><td>${r.blocked}</td>
<td><meter min="0" max="${Math.max(...d.rows.map(row=>row.workerSeconds))}" value="${r.workerSeconds}"></meter> ${r.workerSeconds}</td>
<td>${r.peakOverBlankMiB}</td><td>${r.cleanedOverLoadedMiB}</td></tr>`).join("");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>HEVC packet copy · Native MP4 buffer comparison</title>
<style>body{max-width:68rem;margin:3rem auto;padding:0 1rem;color:#183041;font:16px/1.55 system-ui}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}td,th{padding:9px;text-align:left;border-bottom:1px solid #acbdc6}
h1{line-height:1.15}a{color:#076963}div{overflow:auto}</style><main>
<h1>HEVC native output: 1 MiB ${d.advance?"passes the screen":"not retained"}</h1>
<p>Same 2,958,573,265-byte source, Chrome session, 24 MiB fixed Wasm, 256 KiB input and single 1 MiB output slot.
Control: 256 KiB native output. Candidate: 1 MiB native output. No re-encoding.</p>
<p>Time saved per order: ${d.firstSavingPercent.toFixed(2)}% and ${d.reverseSavingPercent.toFixed(2)}%.
Requires ≥5% in both orders, fewer callbacks and no increase in worst active peak.
All four MP4s matched the decoded reference by SHA-256 and timeline. No release or larger-file claim.</p>
<div><table><thead><tr><th>Run</th><th>Callbacks</th><th>Writes</th><th>Splits</th><th>Waits</th><th>Engine s</th>
<th>Peak Δ MiB</th><th>Cleanup Δ MiB</th></tr></thead><tbody>${lines}</tbody></table></div>
<p>All Chrome processes counted against stable blank. Limit +250 MiB. Cleanup ≤96 MiB above loaded idle.
Each output removed. No original or output media in this report.</p>
<p><a href="${file.slice(9)}">Receipt</a> · <a href="${prefix.slice(9)}.json">Analysis</a> ·
<a href="${prefix.slice(9)}.csv">Timeline</a> · <a href="2026-12-21-hevc-native-output-ci.json">Build proof</a></p></main></html>\n`;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  assert.ok(["--check","--write"].includes(process.argv[2]));
  const {data,csv}=await analyzeNative();
  for (const [ext,body] of [["json",JSON.stringify(data,null,2)+"\n"],["csv",csv],["html",renderNative(data)]]) {
    const path=prefix+"."+ext;
    if (process.argv[2]==="--check") assert.equal((await read(path)).toString(),body);
    else await writeFile(new URL("../"+path,import.meta.url),body,{flag:"wx"});
  }
  console.log(JSON.stringify({advance:data.advance,first:data.firstSavingPercent,reverse:data.reverseSavingPercent,
    fewer:data.fewerCallbacks,memory:data.memoryOK}));
}
