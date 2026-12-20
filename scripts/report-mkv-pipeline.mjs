import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { auditPipelineOriginal } from "./lib/mkv-pipeline-original.mjs";

const root = path.resolve(import.meta.dirname, "..");
const read = file => readFile(path.join(root, file));
const file = process.argv[2];
const { jobs, passed, report, reference } = await auditPipelineOriginal(file);
const fmt = n => n === null ? "unavailable" : typeof n === "number" && !Number.isInteger(n) ? n.toFixed(3) : String(n);
// Preserve existing renderings when no completed save failed a memory
// check. A completed file is not sufficient evidence that memory passed.
const separateGates = jobs.some(j => j.complete && !j.memoryPassed);
const keys = ["Session", "Job", "Writer", "Saved", "Delta MiB", "Loaded over blank MiB", "Peak over loaded MiB",
  "Seconds", "Output bytes", "Valid", "Unavailable", "Cleanup over loaded MiB"];
if (separateGates) keys.push("Both memory gates passed");
const values = jobs.map(j => Object.values(j).slice(0, keys.length).map(fmt));
for (const row of values) assert.ok(row.every(v => /^[a-z0-9.-]+$/.test(v)));
const csv = [keys, ...values].map(r => r.join(",")).join("\n") + "\n";
const bars = jobs.map((j, i) => {
  const x = 60 + i * 145, h = Math.max(0, j.delta) * 0.6;
  return `<rect x="${x}" y="${235-h}" width="80" height="${h}" fill="${j.memoryPassed ? "#156285" : "#b34223"}"/>
<text x="${x}" y="${225-h}">${fmt(j.delta)}</text><text x="${x}" y="252">S${j.session} · J${j.job}</text>`;
}).join("");
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Full MKV writer check</title>
<style>body{font:16px system-ui;max-width:1100px;margin:auto;padding:16px;color:#182736}svg{max-width:700px;width:100%}td,th{padding:6px;border-bottom:1px solid #ccc;text-align:right}code{overflow-wrap:anywhere}div{overflow-x:auto}</style>
<h1>MKV → MP4 · ${passed ? "3 + 1 full saves passed" : "Gate failed"}</h1>
<p>Headless Chrome. Complete original ${report.originalBefore.bytes} bytes, stream copy, not re-encoding. No speedup, larger-file or release claim.</p>
<svg viewBox="0 0 670 270" role="img" aria-label="Peak private MiB over the stable blank, all Chromium processes">
<text x="20" y="20">Whole Chrome tree over blank · MiB</text><path d="M20 85H650" stroke="#b34223" stroke-dasharray="4 4"/><text x="580" y="75">250 MiB</text>${bars}</svg>
<div><table><tr>${keys.map(k => "<th>"+k+"</th>").join("")}</tr>
${values.map(row => "<tr>"+row.map(v => "<td>"+v+"</td>").join("")+"</tr>").join("")}</table></div>
<p>Delta is the peak during each conversion minus the session's original stable blank. Cleanup uses the original loaded idle${separateGates ? "; the limit is 96 MiB. Red indicates a failed or incomplete memory check" : ""}. Missing samples are excluded. Unfinished jobs are not timed as saves.</p>
<p>Completed files must match every byte of the previously decoded output: <code>${reference.outputSha256}</code>. No new full decode claimed. All owned runtime directories removed.</p></html>\n`;
for (const [ext, data] of Object.entries({ csv, html })) {
  const name = file.replace(/\.json$/, "." + ext);
  try { await writeFile(path.join(root, name), data, { flag: "wx" }); }
  catch (error) { if (error.code !== "EEXIST") throw error; assert.equal((await read(name)).toString(), data); }
}
console.log(JSON.stringify(jobs));
