// Replay the failed test as it occurred, including its entire stop window.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { summarize, windowStats } from "./report-mkv-hevc-mp4.mjs";
import { scale5 } from "./lib/check-hevc-mp4-scale-series.mjs";
import { rejectedScale, replayRejectedScale } from "./lib/hevc-mp4-scale-series-evidence.mjs";

export const prefix = rejectedScale.file.replace(".json","-summary");
export async function analyzeScale() {
  const {first,report:r,samples,diagnostics,rejected} = await replayRejectedScale();
  const csv = ["window,elapsed_sec,incremental_MiB,private_MiB,rss_MiB"];
  const add = (id,file,session,j,stats) => {
    const m = j.metrics.mkvOutputTransfer;
    const row = summarize(id,file,session,j,stats,csv);
    return {...row,inputWaitSeconds:Number((m.minimumReads.waitMs/1000).toFixed(3)), reads:m.minimumReads.calls,
      callbacks:m.packing.callbacks, terminal:j.cleanup.terminalState };
  };
  const rows = [add("Full validation",scale5.file,first.report,first.report.fullJob,first.replay)];
  const labels = ["Repeat","Cancel","Recovery"];
  for (const [i,j] of r.jobs.entries()) {
    const active = samples.filter(s=>Date.parse(s.timestamp)>=j.start && Date.parse(s.timestamp)<=j.end);
    rows.push(add(labels[i],rejectedScale.file,r,j,windowStats(active,r.blank.privateBytes)));
  }
  assert.equal(rows[0].outputSha256,rows[1].outputSha256);
  assert.ok(rows.every(row=>row.inputBytes===r.fixture.bytes && row.observedBytes>2**32));
  assert.equal(rows.at(-1).peakOverBlankMiB,Number(rejected.peak.toFixed(3)));
  const proof = first.report.fullJob.validation;
  const data = { scope:"Two headless Windows Chrome sessions. Browser HEVC/AAC packet copy into MP4; synthetic source, no release or 10 GB claim.",
    browser:r.browser.version, accepted:false, limitMiB:250, originalUnchanged:true, source:r.fixture.reference,
    first:scale5, series:rejectedScale, failedWindow:rejected, writeFaultReached:false,
    video:proof.video, audio:proof.aac, index:proof.index, decodedVideo:proof.decodedVideo, decodedAudio:proof.decodedAudio,
    processColumns:["pid","birthFileTime","privateBytes","rssBytes"], rows, diagnostics };
  return {data,csv:csv.join("\n")+"\n"};
}

export function renderScale(data) {
  const metric = (value,max,time=false) =>
    '<div class="bar"><i style="width:'+ (100*value/max).toFixed(3) +'%"></i>' +
    (time ? "" : '<b></b>') + '<span>'+ value.toFixed(2) +'</span></div>';
  const table = data.rows.map(r=>`<tr class="${r.excessReadings?"fail":""}">
<td><a href="${r.source.split("/").pop()}">${r.id}</a></td><td>${r.outcome}</td>
<td>${metric(r.peakOverBlankMiB,350)}</td><td>${metric(r.workerSeconds,65,true)}</td>
<td>${r.inputWaitSeconds}</td><td>${r.observedBytes.toLocaleString("en-US")}</td>
<td>${r.inputMiBps ?? "—"}</td><td>${r.cleanedOverLoadedMiB}</td></tr>`).join("");
  const last = data.failedWindow, base = prefix.split("/").pop();
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>5.35 GB HEVC stream copy · memory rejection</title>
<style>body{max-width:1180px;margin:3rem auto;padding:0 1rem;color:#163243;font:16px/1.5 system-ui}
h1{line-height:1.1}a{color:#075b70}strong{color:#9f2d11}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
td,th{padding:10px;text-align:left;border-bottom:1px solid #cee1e6}.scroll{overflow:auto}
.bar{position:relative;min-width:138px;background:#edf2f4;text-align:right}
i,b{position:absolute;inset:0 auto 0 0;background:#a6ddd8}.fail i{background:#f7ba9c}
b{left:71.42857%;background:#b52f0e;width:2px}span{position:relative;padding:0 6px;background:#ffffffcc}</style>
<main><p>Windows • Chrome ${data.browser} • Headless, production worker, test folder adapter</p>
<h1>5.35 GB HEVC → MP4: <strong>not approved</strong></h1>
<p>Two complete 5,350,648,662-byte MP4s matched by SHA-256. One intentional cancellation
after 4 GiB passed. The following save exceeded the 250 MiB limit and was cancelled before completion.
The late write fault and final recovery were not reached.</p>
<div class="scroll"><table><thead><tr><th>Receipt</th><th>Result</th><th>Peak Δ MiB</th><th>Worker s</th><th>Read wait s</th>
<th>Observed bytes</th><th>Input MiB/s</th><th>Cleanup Δ MiB</th></tr></thead><tbody>${table}</tbody></table></div>
<p>Peak Δ is the complete Chrome tree's peak private bytes during the job minus the stable blank baseline.
The red line is 250 MiB. Cleanup Δ is relative to loaded idle. Interrupted jobs show the last observed worker progress,
not a saved file. Read wait includes time that overlaps writes.</p>
<h2>What stopped recovery?</h2>
<p>All ${data.diagnostics.valid} session readings were available. ${last.over} active readings exceeded the limit.
The peak rose from +${last.beforeBirth.toFixed(2)} MiB before Chrome's model service started to
+${last.peak.toFixed(2)} MiB. The service used ${last.modelAtPeak.toFixed(2)} MiB at that peak.
Later the tree reached +${data.diagnostics.peakAfterBlankMiB.toFixed(2)} MiB outside conversion. Nothing was excluded.</p>
<h2>Independent verification</h2>
<p>The first output was decoded and compared against the authenticated source:
${data.video.packets.toLocaleString("en-US")} video frames and ${data.audio.packets.toLocaleString("en-US")} AAC packets,
including the initial ${data.audio.initialSkipSamples}-sample edit. Video pixels and PCM matched.
Both indexes have ${data.index.tracks[0].above4GiB.toLocaleString("en-US")} seek entries beyond 4 GiB.
MP4 enables the only video and audio tracks by default; the MKV does not mark them as default.</p>
<p>All generated media and browser profiles were removed. <a href="${base}.json">Run data</a> ·
<a href="${base}.csv">Memory timeline</a></p></main></html>\n`;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const {data,csv} = await analyzeScale();
  for (const [extension,body] of [["json",JSON.stringify(data,null,2)+"\n"],["csv",csv],["html",renderScale(data)]])
    await writeFile(new URL("../"+prefix+"."+extension,import.meta.url),body,{flag:"wx"});
  console.log(JSON.stringify(data.failedWindow));
}
