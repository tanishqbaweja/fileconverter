// Replay pinned browser records only. Never reopen a user's file.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { replayAac, aacRelease } from "./lib/mkv-aac-replay.mjs";

assert.ok(process.argv.length === 3 && ["--check", "--write"].includes(process.argv[2]));
const checking = process.argv[2] === "--check";
const base = "2026-12-21-mkv-audio-copy";
const records = [];
for (const id of ["general", "cache", "specialist", "grouped", "offline", "fullSpecialist", "fullGeneral",
  "fullClean", "fullRecovery", "rawClean", "rawStress", "rawRecovery"]) {
  const r = await replayAac(id);
  for (const [i, j] of r.jobs.entries()) {
    if (j.state !== "complete") continue;
    const input = r.input?.bytes ?? r.originalBefore.bytes;
    const m = j.metrics, w = j.measured;
    records.push({ trial: id, job: i+1, format: j.ext ?? (id.startsWith("raw") ? "aac" : "m4a"),
      inputBytes: input, outputBytes: m.outputBytes, elapsedMs: +m.elapsedMs.toFixed(3),
      inputMiBps: +(1000 * input / 1048576 / m.elapsedMs).toFixed(2),
      incrementalMiB: +w.incrementalPrivateMiB.toFixed(3), activeSamples: w.validSamples,
      cleanupMiB: +(j.cleanupMiB ?? j.cleanupAboveIdleMiB).toFixed(3),
      source: r.file.slice(9) });
  }
}
for (const id of ["mkv-to-aac", "mkv-to-m4a"]) {
  const report = await aacRelease(id);
  const file = report.receipts[0][0].slice(0, 34) + id + "-stress.json";
  assert.deepEqual(JSON.parse(await readFile(new URL("../" + file, import.meta.url))), report);
}
const csv = [Object.keys(records[0]), ...records.map(r => Object.values(r))].map(row => row.join(",") + "\n").join("");
const columns = ["inputBytes", "outputBytes", "elapsedMs", "inputMiBps", "incrementalMiB"];
const maxima = columns.map(c => Math.max(...records.map(r => r[c])));
const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MKV audio copy • browser measurements</title>
<style>body{font:16px/1.45 system-ui;color:#142b3d;margin:4% auto;max-width:1120px;padding:0 16px}a{color:#145777}
p{max-width:84ch}section{overflow:auto}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
td,th{text-align:right;padding:9px;border-bottom:1px solid #cbd6dc;white-space:nowrap}
td:first-child,th:first-child{text-align:left}thead{background:#e7eff3}
td.data{background:linear-gradient(to right,var(--color,#d6eee8) var(--bar),transparent var(--bar))}
.fail{--color:#ffd5bf;color:#86350a}small{display:block;color:#436177}</style>
<h1>MKV audio copy in Chrome</h1>
<p>Audio extraction only. Raw AAC omits the startup skip and extra tracks. M4A keeps the declared skip and both sample tracks. Times exclude validation. <a href="${base}.csv">Download all measurements</a>.</p>
<p>Bars share a linear scale within each column. Memory is the full process-tree peak minus the stable blank baseline. Orange exceeds 250 MiB. Short tests have as few as one active sample. Compare the same input within each group; two different sources do not establish a general scaling curve.</p>
<section><table><thead><tr><th>Trial · save</th><th>Input B</th><th>Output B</th><th>Time ms</th><th>Input MiB/s</th><th>Peak MiB</th><th>Samples</th></tr></thead><tbody>
${records.map(r=>`<tr><td><a href="${r.source}">${r.trial} · ${r.job}</a> ${r.format}</td>${columns.map((c,i)=>
  `<td class="data${c==="incrementalMiB" && r[c]>250?" fail":""}" style="--bar:${(100*r[c]/maxima[i]).toFixed(2)}%">${r[c].toLocaleString("en-US")}</td>`).join("")}<td>${r.activeSamples}</td></tr>`).join("\n")}
</tbody></table></section>
<p>General and cache failed on the second small save. Grouped uses one bounded writer. Offline jobs 1–2 warmed the cache; 3–4 ran after server shutdown. Large M4A retains the faster general engine. Recovery shows only completed saves; follow the links for cancelled and rejected writes.</p></html>\n`;
for (const [ext, text] of Object.entries({ csv, html })) {
  const file = new URL("../evidence/" + base + "." + ext, import.meta.url);
  if (checking) assert.equal(await readFile(file, "utf8"), text);
  else await writeFile(file, text, { flag: "wx" });
}
console.log({ saves: records.length, rejected: records.filter(r => r.incrementalMiB > 250).length, checking });
