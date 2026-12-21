import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { cases, highProfile, replayAvc } from "./lib/avc-encoder-evidence.mjs";

const profiles = process.argv.includes("--profiles");
const trials = profiles ? [cases.at(-1), highProfile] : cases;
const base = trials.at(-1)[0].replace(".json", "-comparison");
const results = await Promise.all(trials.map(async (ref, index) => ({ file: ref[0],
  ...(profiles ? { profile: index ? "High" : "Constrained Baseline" } : {}), ...await replayAvc(ref) })));
const columns = Object.keys(results[0]);
const csv = [columns.join(","), ...results.map(row => columns.map(key => row[key]).join(","))].join("\n") + "\n";
const scope = "Private software-preferred AVC • Chrome 159 headless • 72 generated I420 frames, 1920×804 at 24 fps. Not a movie conversion.";
const body = results.map(r => `<tr><th><a href="${r.file.slice(9)}">${r.profile ?? r.mode} · ${r.target / 1000000} Mb/s</a></th>
<td>${Math.round(r.actual).toLocaleString("en-US")}</td><td>${(r.elapsedMs / 1000).toFixed(3)}</td>
<td><meter min="0" max="1" value="${r.ssim}"></meter> ${r.ssim}</td>
<td><meter min="0" max="250" value="${r.peakMiB}"></meter> ${r.peakMiB.toFixed(3)}</td>
<td>${r.valid}</td><td>${r.cleanupMiB.toFixed(3)}</td></tr>`).join("\n");
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>H.264 encoder trials</title><style>body{font:16px/1.55 system-ui;color:#153641;max-width:76rem;margin:3vw auto;padding:1rem}
a{color:#055f5a}h1{line-height:1.12}p{max-width:90ch}div{overflow:auto}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
td,th{text-align:right;padding:.65rem;border-bottom:1px solid #d0dadc;white-space:nowrap}th:first-child{text-align:left}
meter{display:block;width:100%;min-width:6rem}</style>
<main><small>${scope}</small><h1>No setting reached 0.98 SSIM</h1>
<p>${profiles ? `Both files decoded fully and met the 15% bitrate tolerance. Neither met the picture quality threshold.
The same generated frames, rate, size, quality mode and Chrome version were used. One trial each; no speedup is established.` :
    `All three files decoded fully. All three met the 15% bitrate tolerance. None met the picture quality threshold.
Only one trial per configuration. The timing adapter changed after the first run, so these are not isolated speed comparisons.`}</p>
<div><table><thead><tr><th>Mode · target</th><th>Actual bit/s</th><th>Worker s</th><th>SSIM</th><th>Peak Δ MiB</th><th>Readings</th><th>Cleanup Δ MiB</th></tr></thead>
<tbody>${body}</tbody></table></div>
<p>${profiles ? "Each" : "The"} 4 Mb/s run had an independently verified fixed 24 fps sequence header and 72 exact packet durations.
The raw demuxer reported 48/1 and 25/1 as aggregate rates, so the separate interoperability check failed.
${profiles ? "Rates are calculated" : "The first trial also hit an integer-only validator error; bitrates above are recalculated"} as encoded bits divided by three seconds.</p>
<p>Peak uses the complete tree minus stable blank, cleanup uses stable loaded idle. All temporary media and profiles removed.
No HEVC decode, audio, MP4 mux, physical accelerator proof or release claim.
<a href="${base.slice(9)}.json">Data</a> · <a href="${base.slice(9)}.csv">CSV</a></p></main></html>\n`;
for (const [ext, value] of Object.entries({ html, csv, json: JSON.stringify({ scope, results }, null, 2) + "\n" })) {
  const file = new URL("../" + base + "." + ext, import.meta.url);
  if (process.argv.includes("--check")) assert.equal(await readFile(file, "utf8"), value);
  else await writeFile(file, value, { flag: "wx" });
}
console.log(JSON.stringify({ base, trials: results.length, qualityPasses: results.filter(row => row.quality).length }));
