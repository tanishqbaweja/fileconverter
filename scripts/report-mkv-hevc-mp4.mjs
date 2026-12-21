// Offline comparison of one independently decoded master, a rejected
// three-save session, and two sessions of the single-worker packed path.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { replayRejectedMp4Repeats, replayPackedMp4Series } from "./lib/replay-hevc-mov-series.mjs";
import { traceLateChildren } from "./lib/late-chromium-child.mjs";
import { mp4Original } from "./lib/hevc-mp4-original-evidence.mjs";

const MiB = 1048576;
const round = n => Number(n.toFixed(3));
const oldFile = "evidence/2026-12-21T14-09-13-706Z-mkv-hevc-mp4-repeats.json";
const series = "evidence/2026-12-21T14-21-41-734Z-mkv-hevc-mp4-packed-repeats.json";
const recovery = "evidence/2026-12-21T14-24-16-882Z-mkv-hevc-mp4-packed-recovery.json";
export const prefix = series.replace(".json", "-comparison");

export function windowStats(active, blank) {
  assert.ok(active.length && active.every(s => Number.isFinite(s.privateBytes) && Number.isFinite(s.rssBytes)));
  const peak = active.reduce((a,b) => a.privateBytes >= b.privateBytes ? a : b);
  const rss = active.reduce((a,b) => a.rssBytes >= b.rssBytes ? a : b);
  const delta = s => (s.privateBytes - blank) / MiB;
  const over = active.filter(s => delta(s) > 250);
  const buckets = new Map();
  const start = Date.parse(active[0].timestamp);
  for (const s of active) {
    const t = Date.parse(s.timestamp) - start;
    const key = Math.floor(t / 1000);
    if (!buckets.has(key) || delta(s) > buckets.get(key)[1])
      buckets.set(key,[t/1000,round(delta(s)),round(s.privateBytes/MiB),round(s.rssBytes/MiB)]);
  }
  return { peak, rss, count: active.length, missing: 0, exceeded: over.length, rows: Array.from(buckets.values()) };
}

export function summarize(id, source, r, j, stats, csv) {
  const {peak,rss,count,missing,exceeded,rows} = stats;
  const m = j.metrics, t = m.mkvOutputTransfer, saved = j.state === "complete";
  assert.ok(j.outputRemoved && !missing && count);
  if (saved) assert.equal(j.sha256 ?? j.validation.sha256, r.decodeReference?.sha256 ?? j.validation.sha256);
  const peakOverBlank = (peak.privateBytes - r.blank.privateBytes)/MiB;
  if (j.memory) assert.equal(peakOverBlank, j.memory.incrementalPrivateMiB);
  for (const row of rows) csv.push([id,...row].join(","));
  return { id, source, outcome: saved ? "saved" : exceeded ? "over limit" : j.state,
    inputBytes: r.fixture?.bytes ?? r.originalBefore.bytes, observedBytes: m.outputBytes,
    outputSha256: saved ? j.sha256 ?? j.validation.sha256 : null,
    workerSeconds: round(m.elapsedMs/1000), activeSeconds: round((j.end-j.start)/1000),
    inputMiBps: saved ? round(m.inputBytes*1000/m.elapsedMs/MiB) : null,
    blankMiB: round(r.blank.privateBytes/MiB), loadedMiB: round(r.loaded.privateBytes/MiB),
    peakOverBlankMiB: round(peakOverBlank), peakOverLoadedMiB: round((peak.privateBytes-r.loaded.privateBytes)/MiB),
    peakRssMiB: round(rss.rssBytes/MiB), cleanedOverLoadedMiB: round(j.cleanupAboveIdleMiB),
    activeReadings: count, unavailable: missing, excessReadings: exceeded, maxRead: m.maxReadChunkBytes,
    maxWrite: m.maxWriteChunkBytes, maxQueued: m.peakQueuedBytes, peakPending: m.peakPendingOperations,
    peakWasm: m.peakWasmMemoryBytes, workers: m.activeWorkerCount, acknowledgedWrites: t?.pipeline?.completed ?? null,
    processPeak: peak.processes.map(p=>[p.pid,p.creationFileTime,p.privateBytes,p.rssBytes]) };
}

export async function compareWriters() {
  const baseline = await replayRejectedMp4Repeats();
  const repeat = await replayPackedMp4Series(series, "87ecbf3fa571b7c25d7f4b376393d298bf058dc068fd2df29018ac285dfa87b8", false);
  const fresh = await replayPackedMp4Series(recovery, "bc006b407dd6e93092a7a1b3595198682d167a77028cd3a50e1c0a8d2c8ad98d", true);
  const { report: master, replay } = baseline.control;
  const sessions = [["Original",oldFile,baseline],["Packed",series,repeat],["Recovery",recovery,fresh]];
  const csv = ["window,elapsed_sec,incremental_MiB,private_MiB,rss_MiB"];
  const rows = [summarize("Decode reference",mp4Original.file,master,master.fullJob,replay,csv)];
  const identities = new Set([master.browserBirth.createdAt]);
  const diagnostics = [];
  for (const [label, file, {report:r,samples}] of sessions) {
    assert.deepEqual(r.originalBefore,master.originalBefore);
    assert.deepEqual(r.browser,master.browser);
    assert.deepEqual(r.staged.build,master.staged.build);
    assert.ok(!identities.has(r.browserBirth.createdAt));
    identities.add(r.browserBirth.createdAt);
    const session = traceLateChildren(r,samples);
    diagnostics.push({label,file,...session});
    for (const [i,j] of r.jobs.entries()) {
      const active = samples.filter(s=>Date.parse(s.timestamp)>=j.start && Date.parse(s.timestamp)<=j.end);
      const stats = windowStats(active,r.blank.privateBytes);
      assert.equal(stats.count, session.jobs[i].valid);
      assert.equal(stats.exceeded, session.jobs[i].overLimitSamples);
      if (j.state === "complete") {
        assert.equal(j.sha256,master.fullJob.validation.sha256);
        assert.equal(j.metrics.outputBytes,master.fullJob.metrics.outputBytes);
      }
      rows.push(summarize(label + " " + (i+1),file,r,j,stats,csv));
    }
  }
  const successes = rows.filter(r=>r.outcome==="saved" && /^(Packed|Recovery)/.test(r.id));
  assert.equal(successes.length,5);
  const workerSeconds = successes.map(r=>r.workerSeconds).sort((a,b)=>a-b);
  const data = { scope: "HEVC with AAC to fragmented MP4: same original and Wasm, different JS write strategies. Not a transcode or a release.",
    browser: master.browser.version, publicApproval: false, primaryLimitMiB: 250,
    packed: { workerSeconds, median: workerSeconds[2], maxIncrementalMiB: Math.max(...successes.map(r=>r.peakOverBlankMiB)) },
    processKey: ["pid","birthFileTime","privateBytes","rssBytes"], rows, diagnostics };
  return { data, csv:csv.join("\n")+"\n" };
}

export function render(data) {
  const bars = (value,top,unit) => '<div class="scale"><div class="value" style="width:' +
    (value/top*100).toFixed(3) + '%"></div>' + (unit==="MiB" ? '<div class="cap"></div>' : '') +
    '<span>' + value.toFixed(2) + ' ' + unit + '</span></div>';
  const rows = data.rows.map(r => '<tr' + (r.excessReadings ? ' class="failure"' : '') +
    '><td><a href="' + r.source.split("/").pop() + '">' + r.id + '</a></td><td>' + r.outcome +
    '</td><td>' + bars(r.peakOverBlankMiB,500,"MiB") + '</td><td>' + bars(r.workerSeconds,60,"s") +
    '</td><td>' + (r.inputMiBps ?? "—") + '</td><td>' + (r.acknowledgedWrites ?? "—") +
    '</td><td>' + r.cleanedOverLoadedMiB + '</td></tr>').join("");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>HEVC to MP4 · direct writer comparison</title>
<style>body{font:16px/1.55 system-ui;color:#162e3b;max-width:1110px;margin:3rem auto;padding:0 1rem}
a{color:#12635f}h1{line-height:1.2}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
td,th{padding:.55rem;text-align:left;border-bottom:1px solid #cbd9de}
.scale{position:relative;background:#ecf3f5;min-width:150px;text-align:right}
.value,.cap{position:absolute;inset:0 auto 0 0;background:#9dd9ce}
.failure .value{background:#ffbba4}.cap{left:50%;width:2px;background:#bb3d21}
span{position:relative;padding-right:.5rem}.scroll{overflow:auto}</style>
<main><p>Windows · Headless Chrome ${data.browser} · Private qualification</p>
<h1>HEVC + AAC: one slot, fewer destination writes</h1>
<p>All five completed packed MP4s matched the fully decoded 2,962,295,958-byte reference.
The browser copied existing packets from the same 2,958,573,265-byte MKV in every case.
Independent validation decoded 296,160 video frames, verified the audio and checked the 5,058-sample startup edit.
No re-encoding or public support is claimed.</p>
<p><strong>Packed saves: ${data.packed.median} seconds median.</strong>
Range ${data.packed.workerSeconds[0]}–${data.packed.workerSeconds.at(-1)} s.
One 1 MiB local slot combined 13,431 callbacks into 2,908 writes. Earlier saves used a 256 KiB slot.
These were separate sessions with uncontrolled cache and system load, not a guaranteed speedup.</p>
<div class="scroll"><table><thead><tr><th>Receipt</th><th>Result</th><th>Peak above blank</th>
<th>Worker time</th><th>Input MiB/s</th><th>Writes</th><th>Cleaned Δ MiB</th></tr></thead><tbody>${rows}</tbody></table></div>
<p>The red line marks 250 MiB: peak private memory of the entire Chrome tree during the job minus the same session’s stable blank baseline.
Cleanup is measured against loaded idle. Rows for interrupted jobs show observed work only. Recovery 1 and 3 were intentional interruptions.</p>
<p>Chrome’s on-device model service accounted for ${data.diagnostics[0].children.find(c=>c.role==="on_device_model.mojom.OnDeviceModelService").activePeak.processMiB.toFixed(2)}
MiB at the failed peak. No process was discounted. The packed sessions did not encounter the same spike; the converter cannot prevent it.
The file and all partial outputs were removed after validation; the original remained unchanged.</p>
<p><a href="${prefix.split("/").pop()}.json">Process and run data</a> ·
<a href="${prefix.split("/").pop()}.csv">Window peaks over time</a></p></main></html>\n`;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const {data,csv} = await compareWriters();
  for (const [suffix,content] of [[".json",JSON.stringify(data,null,2)+"\n"],[".csv",csv],[".html",render(data)]])
    await writeFile(new URL("../"+prefix+suffix,import.meta.url),content,{flag:"wx"});
  console.log(JSON.stringify(data.packed));
}
