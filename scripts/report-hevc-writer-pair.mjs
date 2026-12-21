// Full-original serial vs banked write scheduling. No media is required for replay.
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
import { checkHevcSlot } from "./lib/check-hevc-mp4.mjs";

const file = "evidence/2026-12-21T15-52-36-100Z-mkv-hevc-mp4-packed-writer-pair.json";
export const prefix = file.replace(".json","-summary");
const read = path => readFile(new URL("../"+path,import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

// Compare only complete, independently identified outputs. Missing arms are not speed samples.
export function decide(rows) {
  const complete = i => rows[i]?.outcome === "saved" && !rows[i].excessReadings;
  const pair = (serial,banked) => complete(serial) && complete(banked)
    ? 100*(1-rows[banked].workerMs/rows[serial].workerMs) : null;
  const first = pair(0,1), reverse = pair(3,2);
  const all = first !== null && reverse !== null;
  const peak = (a,b) => Math.max(rows[a].exactPeakMiB,rows[b].exactPeakMiB);
  const memoryOK = all && peak(1,2)<=peak(0,3);
  return { firstSavingPercent:first, reverseSavingPercent:reverse, bothComplete:all, memoryOK,
    advance:all && first>=5 && reverse>=5 && memoryOK };
}

export async function analyzeWriters() {
  const raw = await read(file);
  assert.equal(sha(raw),"36ea742bed44294e40bc8570ff939efdc67330a434bde9aad9fdb7aecd23445d");
  const r=JSON.parse(raw);
  assert.equal(r.archive.file,file.replace(".json","-native.json.gz"));
  assert.equal(r.status,"passed-private-hevc-mp4-packed-writer-pair");
  assert.deepEqual(r.failures,[]);
  assert.equal(r.jobs.length,4);
  const archive=await read(r.archive.file);
  assert.equal(sha(archive),r.archive.sha256);
  assert.deepEqual([r.pageErrors,r.forbiddenRequests],[[],[]]);
  assert.ok(r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent && r.headless && r.windowsHide);
  assert.deepEqual(r.originalBefore,r.originalAfter);
  assert.deepEqual(r.jobs.map(j=>j.writer),["serial","banked","banked","serial"].slice(0,r.jobs.length));
  const samples = JSON.parse(gunzipSync(archive,{maxOutputLength:64*1048576}));
  const trace = traceLateChildren(r,samples);
  assert.equal(r.observer.sequence,samples.length);
  assert.ok(r.blank.stable && r.loaded.stable && !trace.missing);
  const {report:master}=await verifyHevcMp4Original(mp4Original.file,mp4Original.pin);
  const {report:baseline}=await replayPackedMp4Series("evidence/2026-12-21T14-21-41-734Z-mkv-hevc-mp4-packed-repeats.json",
    "87ecbf3fa571b7c25d7f4b376393d298bf058dc068fd2df29018ac285dfa87b8",false);
  assert.deepEqual(r.originalBefore,master.originalBefore);
  assert.deepEqual(r.browser,baseline.browser);
  assert.deepEqual(r.staged.build,baseline.staged.build);
  for (const path of ["workers/mkv-minimum-read.ts","workers/mkv-input-reader-lifecycle.ts",
    "scripts/lib/opfs-output-validation-backing.mjs","scripts/lib/windows-census-monitor.mjs"])
    assert.equal(r.sourcePins[path],baseline.sourcePins[path]);
  const csv = ["window,elapsed_sec,incremental_MiB,private_MiB,rss_MiB"], rows=[];
  for (const [index,j] of r.jobs.entries()) {
    const m = j.metrics, t = m.mkvOutputTransfer;
    assert.ok(j.selection.completeOriginalSelected && !j.selection.sourceCopyCreated);
    assert.ok(j.workerClosedAt>=j.start && j.outputRemoved && j.storageAfter.usage===0);
    assert.equal(j.cleanupAboveIdleMiB,(j.after.privateBytes-r.loaded.privateBytes)/1048576);
    assert.ok(j.cleanupAboveIdleMiB<=96 && j.after.stable);
    const active = samples.filter(s=>Date.parse(s.timestamp)>=j.start && Date.parse(s.timestamp)<=j.end);
    const stats = windowStats(active,r.blank.privateBytes);
    const row = summarize(j.writer+" "+(index+1),file,r,j,stats,csv);
    rows.push({...row,workerMs:m.elapsedMs,exactPeakMiB:trace.jobs[index].incrementalMiB,
      readWaitMs:t.minimumReads.waitMs,blocked:t.pipeline.blockedHandoffs,overlapBytes:t.banks?.bytesDuringWrite??0});
    assert.ok(m.peakPendingOperations<=1 && m.peakQueuedBytes<=1048576 && m.peakWasmMemoryBytes===25165824);
    assert.equal(Boolean(t.banks),j.writer==="banked");
    assert.equal(j.state,"complete");
    assert.equal(stats.exceeded,0);
    assert.deepEqual(summarizeProtectedWindow(samples,{start:j.start,end:j.end},r.blank.privateBytes),j.memory);
    assert.ok(j.binding.uniquePhysicalMatch && !j.binding.convertedCopyCreated);
    assert.equal(j.sha256,master.fullJob.validation.sha256);
    assert.equal(m.outputBytes,master.fullJob.metrics.outputBytes);
    assert.deepEqual(j.timeline,master.fullJob.validation.timeline);
    checkHevcSlot(m,true);
    assert.equal(m.mediaReadBytes,2958853140);
    assert.equal(t.minimumReads.calls,11290);
    assert.equal(t.packing.callbacks,13431);
    if (t.banks) {
      assert.equal(m.maxWriteChunkBytes,524288);
      assert.equal(t.pipeline.completed,Math.ceil(m.outputBytes/524288));
      assert.ok(t.banks.bytesDuringWrite>0 && t.banks.bytesDuringWrite<=m.outputBytes);
      assert.equal(t.banks.waits,t.pipeline.blockedHandoffs);
    } else assert.equal(t.pipeline.completed,2908);
  }
  assert.equal(r.conversions,rows.filter(row=>row.outcome==="saved").length);
  const data={receipt:file,candidateCommit:"cb07fa20906932bfaf41f7f5020c8c80b79253fc",trace,rows,...decide(rows)};
  assert.ok(data.bothComplete && !data.advance && data.firstSavingPercent<0 && data.reverseSavingPercent<0);
  return {data,csv:csv.join("\n")+"\n"};
}

export function renderWriters(data) {
  const lines=data.rows.map(r=>`<tr><td>${r.id}</td><td>${r.acknowledgedWrites}</td>
<td>${(r.overlapBytes/1048576).toFixed(1)}</td><td>${r.blocked}</td><td>${r.workerSeconds}</td>
<td><meter value="${r.peakOverBlankMiB}" min="0" max="250"></meter> ${r.peakOverBlankMiB}</td>
<td>${r.cleanedOverLoadedMiB}</td></tr>`).join("");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>HEVC write scheduling comparison</title>
<style>body{max-width:1000px;margin:3rem auto;padding:0 1rem;color:#183041;font:16px/1.55 system-ui}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}td,th{padding:9px;text-align:left;border-bottom:1px solid #acbdc6}
h1{line-height:1.15}a{color:#076963}div{overflow:auto}</style><main>
<h1>HEVC packet copy: keep single-slot packing</h1>
<p>Same 2,958,573,265-byte original, Chrome session, 24 MiB Wasm, 256 KiB input and 1 MiB output allocation.
Splitting the output into two banks took ${(-data.firstSavingPercent).toFixed(2)}% and ${(-data.reverseSavingPercent).toFixed(2)}% longer.
All four complete MP4s matched the decoded reference by SHA-256. No public release.</p>
<div><table><thead><tr><th>Writer / run</th><th>Writes</th><th>Prepared during writes (MiB)</th>
<th>Blocked</th><th>Worker s</th><th>Peak Δ MiB</th><th>Cleanup Δ MiB</th></tr></thead><tbody>${lines}</tbody></table></div>
<p>Peak uses every private byte in the Chrome process tree relative to stable blank idle (limit 250 MiB).
Cleanup uses loaded idle. Only acknowledged bytes counted as saved; one file operation outstanding at most.</p>
<p>Outputs and the browser profile were removed. <a href="${file.split("/").pop()}">Original measurements</a> ·
<a href="${prefix.split("/").pop()}.json">Run data</a> · <a href="${prefix.split("/").pop()}.csv">Timeline</a></p></main></html>\n`;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  assert.ok(["--check","--write"].includes(process.argv[2]));
  const {data,csv}=await analyzeWriters();
  for (const [ext,body] of [["json",JSON.stringify(data,null,2)+"\n"],["csv",csv],["html",renderWriters(data)]]) {
    const path=prefix+"."+ext;
    if (process.argv[2]==="--check") assert.equal((await read(path)).toString(),body);
    else await writeFile(new URL("../"+path,import.meta.url),body,{flag:"wx"});
  }
  console.log(JSON.stringify({advance:data.advance,first:data.firstSavingPercent,reverse:data.reverseSavingPercent}));
}
