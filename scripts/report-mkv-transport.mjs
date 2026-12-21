// Offline, deterministic comparison of complete and interrupted Windows
// original-input runs. Do not extrapolate a save time from an interruption.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { jobsIn, replayTransport } from "./lib/mkv-transport-replay.mjs";

const root = path.resolve(import.meta.dirname, "..");
const sources = [
  ["Baseline", "evidence/2026-12-21T04-34-01-220Z-mpeg-ts-original", "c33994647e77bc4056f844b477f4698f451c444d2658513dca61263ce0795959", 0],
  ["Grouped", "evidence/2026-12-21T04-39-05-814Z-mpeg-ts-original", "824b4d773674fd63d2af1950578c70a5e32ebd06dd2a6ac26a3bdc7e17b4e995", 1],
  ["Recovery", "evidence/2026-12-21T04-41-58-863Z-mpeg-ts-recovery", "fd822ba3eba49397acc6329130a52793f504ef046cd77944573a60154606782e", 0],
  ["Repeats", "evidence/2026-12-21T04-47-30-509Z-mpeg-ts-repeats", "38a52a4e7cd735c718d92c3ab12c824ee93906a0827ccc2023a35e5862b41ff6", 1],
];
const reports = await Promise.all(sources.map(([, name, digest, gaps]) => replayTransport(name, digest, gaps)));
const columns = ["Session", "Job", "Result", "Saved bytes", "Save seconds", "Saved MB/s",
  "Peak MiB above blank", "Loaded MiB above blank", "Peak MiB above loaded", "Cleanup MiB above loaded",
  "Active readings", "Missing", "Partial bytes", "Native calls", "File writes", "Max queue B"];
const table = [];
const fmt = n => n.toFixed(3);
const mib = n => fmt(n / 1048576);
for (const [i, r] of reports.entries()) {
  assert.deepEqual(r.source, reports[0].source);
  assert.deepEqual(r.browser, reports[0].browser);
  for (const key of ["public/engines/remux/within-remux.wasm", "public/engines/remux/within-remux.mjs"])
    assert.equal(r.sourcePins[key], reports[0].sourcePins[key]);
  if (i) assert.equal(r.sourcePins["workers/media-remux.ts"], reports[1].sourcePins["workers/media-remux.ts"]);
  for (const [n, job] of jobsIn(r).entries()) {
    const { metrics: m, memory: mem } = job, w = m.transportWrites;
    const saved = job.comparison?.hevcAndAacPayloadsEqual;
    const gate = mem.incrementalPrivateMiB > 250 ? "over limit" : mem.unavailableSamples ? "missing data" :
      job.cleanupAboveIdleMiB > 96 ? "cleanup over limit" : job.fault ?? (saved ? "verified" : "incomplete");
    table.push([sources[i][0], n + 1, gate, saved ? m.outputBytes : "", saved ? fmt(m.elapsedMs / 1000) : "",
      saved ? fmt(m.outputBytes / m.elapsedMs / 1000) : "", fmt(mem.incrementalPrivateMiB),
      mib(r.loaded.privateBytes - r.blank.privateBytes), mib(mem.peak.privateBytes - r.loaded.privateBytes),
      fmt(job.cleanupAboveIdleMiB), mem.validSamples, mem.unavailableSamples, saved ? "" : w?.acknowledgedBytes ?? m.outputBytes,
      w?.nativeWrites ?? "", w?.destinationWrites ?? "", m.peakQueuedBytes]);
  }
}
const csv = [columns, ...table].map(row => row.join(",")).join("\n") + "\n";
const h = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;");
const row = (values, cell) => "<tr>" + values.map(value => "<" + cell + ">" + h(value) + "</" + cell + ">").join("") + "</tr>";
const lines = table.map(([session, number, result, , , , peak], i) => {
  const color = result === "verified" ? "#007460" : result === "over limit" || result === "missing data" ? "#af3f2a" : "#446780";
  return `<g transform="translate(0 ${32 * i + 30})"><text y="15">${session} ${number}</text>
<rect x="130" width="${peak * 1.35}" height="19" rx="2" fill="${color}"/>
<text x="${142 + peak * 1.35}" y="15">${peak} · ${result}</text></g>`;
}).join("");
const height = 32 * table.length + 42;
const links = sources.map(([label, name]) => '<a href="' + path.basename(name) + '.json">' + label + '</a>').join(" · ");
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>MKV → MPEG-TS | Original media</title>
<style>body{max-width:1180px;margin:40px auto;padding:0 18px;color:#172637;font:16px/1.55 system-ui}
svg{width:100%;max-width:820px}div{overflow:auto}table{border-collapse:collapse;font-variant-numeric:tabular-nums;font-size:14px}
th,td{padding:8px;text-align:right;border-bottom:1px solid #ccd6de}td:first-child,th:first-child{text-align:left}a{color:#005c8a}</style>
<h1>MKV → MPEG-TS · 2,958,573,265-byte source</h1>
<p>Windows · headless Chrome ${h(reports[0].browser.version)} · direct writer through directory adapter.
HEVC and 5.1 AAC stream copy, not transcoding or lossless playback. No publication approval.</p>
<h2>Peak private memory over stable blank · MiB</h2>
<svg viewBox="0 0 840 ${height}" role="img" aria-label="Peak whole browser tree incremental memory for each job">
${lines}<path d="M467.5 22V${height}" stroke="#922512" stroke-dasharray="4 3"/><text x="430" y="16">250 limit</text></svg>
<div><table><thead>${row(columns, "th")}</thead><tbody>${table.map(r => row(r, "td")).join("")}</tbody></table></div>
<p>The blank and loaded baselines are fixed per session. Missing rows never count as zero. Cleanup limit: 96 MiB above loaded.
Interrupted runs show their last observed partial progress, not a completed file or a projected conversion time.
Write and cancel are deliberate recovery checks.</p>
<p>Verified saves match all 296,160 HEVC packets and 289,221 AAC packets by counts and full normalized stream hashes.
The transport loses the 105.375 ms AAC startup trim. The original subtitle and PNG are excluded.
All owned output files and profiles removed.</p><p>Reports: ${links}</p></html>\n`;
const check = process.argv[2] === "--check";
assert.equal(process.argv.length, check ? 3 : 2);
for (const [ext, content] of Object.entries({ html, csv })) {
  const name = path.join(root, sources.at(-1)[1] + "-comparison." + ext);
  if (check) assert.equal(await readFile(name, "utf8"), content);
  else await writeFile(name, content, { flag: "wx" });
}
console.log(csv);
