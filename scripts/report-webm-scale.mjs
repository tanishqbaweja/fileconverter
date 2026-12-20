// Bundled receipts only; no browser launch or media creation on replay.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { control, replayScale } from "./lib/webm-scale-evidence.mjs";

const receipts = [control, ["evidence/2026-12-20T21-02-46-104Z-webm-scale-5gb.json","0770fdb9ab034022528943dbd23dfe2adfe679279bff4ee107711fecbc50b4c2"]];
const measurements = await Promise.all(receipts.map(replayScale));
const scope = "MKV to WebM • VP8 + Opus • headless Chrome • one diagnostic per size. No HEVC, re-encode or release claim.";
const summary = { scope, measurements };
const fields = Object.keys(measurements[0]);
const csv = [fields.join(","), ...measurements.map(row => fields.map(key => row[key]).join(","))].join("\n") + "\n";
const base = receipts.at(-1)[0].replace(".json", "-comparison");
const fmt = n => n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 3 });
const bar = (n, max) => n == null ? "—" : '<meter min="0" max="' + max + '" value="' + n + '"></meter> ' + fmt(n);
const rows = measurements.map(m => {
  const result = m.validationReplayOnly ? "Saved · comparison corrected offline" :
    m.complete ? "Saved · verified" : "Failed · not a verified save";
  return `<tr><th><a href="${m.file.slice(9)}">${fmt(m.sourceBytes)}</a></th><td>${result}</td>
  <td>${fmt(m.outputBytes)}</td><td>${fmt(m.elapsedMs / 1000)}</td>
  <td>${bar(m.completedMBps, Math.max(100, ...measurements.map(row => row.completedMBps ?? 0)))}</td>
  <td class="${m.peakPrivateMiB > 250 ? "over" : ""}">${bar(m.peakPrivateMiB, Math.max(320, ...measurements.map(row => row.peakPrivateMiB)))}</td>
  <td>${fmt(m.cleanupMiB)}</td><td>${m.valid} / ${m.missing}</td></tr>`;
}).join("\n");
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>WebM • Size comparison</title>
<style>body{font:16px/1.55 system-ui;color:#153641;max-width:84rem;margin:3vw auto;padding:1rem}
a{color:#055f5a}h1{line-height:1.12}p{max-width:90ch}div{overflow:auto}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
td,th{text-align:right;padding:.65rem;border-bottom:1px solid #d0dadc;white-space:nowrap}
th:first-child{text-align:left}meter{display:block;width:100%;min-width:6rem}.over{color:#a12216;font-weight:700}</style><main>
<small>${scope}</small><h1>Does memory stay flat as files grow?</h1>
<p>Browser worker time excludes input generation and independent validation. Only validated saves have output sizes and decimal MB/s.
One result per size cannot establish repeatability.</p>
<div><table><thead><tr><th>Input bytes</th><th>Result</th><th>Output bytes</th><th>Worker s</th>
<th>MB/s</th><th>Peak Δ MiB</th><th>Cleanup Δ MiB</th><th>Valid / missing</th></tr></thead>
<tbody>${rows}</tbody></table></div>
<p>Peak Δ = maximum private memory across all Chrome processes at the same instant during conversion minus the stable blank baseline (limit 250 MiB).
Cleanup Δ uses loaded idle instead (limit 96 MiB). If a job is stopped at the cutoff, the recorded peak through the cutoff is a lower bound.</p>
<p>For the 5.38 GB input, Chrome cancelled after ${fmt(measurements[1].observedOutputBytes)} bytes of reported output. At the cutoff the on-device model service used ${fmt(measurements[1].serviceAtCutoffMiB)} MiB, already included above. During shutdown its own peak rose to ${fmt(measurements[1].servicePeakMiB)} MiB. A missing later reading was not counted as zero. No partial file survived.</p>
<p>The first file was saved but its original report failed on omitted versus empty video tag dictionaries. The replay treats those as identical only when no tags were returned. Packet payloads, clocks, decoded frames, PCM, language and dispositions still must match.</p>
<p><a href="${base.slice(9)}.json">Measurements</a> · <a href="${base.slice(9)}.csv">CSV</a></p></main></html>\n`;
for (const [ext, body] of Object.entries({ html, json: JSON.stringify(summary, null, 2) + "\n", csv })) {
  const target = new URL("../" + base + "." + ext, import.meta.url);
  if (process.argv[2] === "--check") assert.equal(await readFile(target, "utf8"), body);
  else await writeFile(target, body, { flag: "wx" });
}
console.log(JSON.stringify({ base, measurements }));
