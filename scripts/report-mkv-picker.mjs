// Rebuild the report from existing process measurements. Never launch Chrome.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { deriveScalingRepeatWindow } from "./lib/mkv-large-scaling-repeat-report.mjs";

const base = "evidence/2026-12-21T08-45-58-198Z-mkv-mp4-picker";
assert.ok(process.argv.length === 3 && ["--write", "--check"].includes(process.argv[2]));
const path = file => new URL("../" + file, import.meta.url);
const digest = data => createHash("sha256").update(data).digest("hex");
const raw = await readFile(path(base+".json"));
assert.equal(digest(raw), "7a75c3d34f9d1387ff6de29fe12a3016467888f1bd88076d0d8a6e50b70749a6");
const r = JSON.parse(raw);
const packed = await readFile(path(r.archive.file));
assert.equal(digest(packed), r.archive.sha256);
const samples = JSON.parse(gunzipSync(packed, { maxOutputLength: 96*1048576 }));
const MiB = 1048576;
const rows = r.jobs.map((job,i) => {
  const { start, end, after } = job;
  const w = deriveScalingRepeatWindow(samples, { start, end }, r.blank.privateBytes);
  assert.deepEqual(w, job.memory);
  const selected = samples.filter(s => Date.parse(s.timestamp) >= start && Date.parse(s.timestamp) <= end);
  const expected = r.references[i];
  assert.ok(job.outputRemoved && job.dismissalLeftNoFile && job.outputSha256 === expected.outputSha256);
  return { inputBytes: expected.inputBytes, outputBytes: expected.outputBytes,
    wallSeconds: (end-start)/1000, inputMiBps: expected.inputBytes / MiB * 1000/(end-start),
    blankMiB: r.blank.privateBytes/MiB, loadedAboveBlankMiB: (r.loaded.privateBytes-r.blank.privateBytes)/MiB,
    peakAboveBlankMiB: w.incrementalPrivateMiB, peakAboveLoadedMiB: (w.peak.privateBytes-r.loaded.privateBytes)/MiB,
    rssPeakMiB: Math.max(...selected.map(s=>s.rssBytes))/MiB,
    cleanupAboveLoadedMiB: (after.privateBytes-r.loaded.privateBytes)/MiB,
    valid: w.validSamples, missing: w.unavailableSamples, sha256: job.outputSha256 };
});
const keys = Object.keys(rows[0]);
const csv = [keys.join(","), ...rows.map(row=>keys.map(k=>row[k]).join(","))].join("\n")+"\n";

function graph({ start, end, after }, row) {
  const finish = Date.parse(after.lastTimestamp);
  const x = t => (55+705*(t-start)/(finish-start)).toFixed(2);
  const y = mb => (212-0.72*mb).toFixed(2);
  let d = "", pen = "M";
  for (const s of samples) {
    const t = Date.parse(s.timestamp);
    if (t < start || t > finish) continue;
    if (s.privateBytes === null) { pen = "M"; continue; }
    d += pen + x(t) + " " + y((s.privateBytes-r.blank.privateBytes)/MiB);
    pen = "L";
  }
  return `<h2>${row.inputBytes.toLocaleString("en-US")} bytes in → ${row.outputBytes.toLocaleString("en-US")} bytes out</h2>
<p>${row.wallSeconds.toFixed(3)} s · ${row.inputMiBps.toFixed(2)} MiB/s · peak +${row.peakAboveBlankMiB.toFixed(3)} MiB · ${row.valid} readings · ${row.missing} missing</p>
<svg viewBox="0 0 810 244" role="img" aria-label="Private MiB above blank. White is conversion, blue is validation and cleanup.">
<rect x="${x(end)}" y="10" width="${760-Number(x(end))}" height="202" fill="#e5f1fb"/>
${[0,125,250].map(v=>`<path stroke="${v===250?"#a03c19":"#ccd1d7"}" d="M55 ${y(v)}H760"/><text x="15" y="${y(v)}">${v}</text>`).join("")}
<path fill="none" stroke="#005e5c" stroke-width="1.6" d="${d}"/>
<text x="55" y="235">Start</text><text x="760" y="235" text-anchor="end">${((finish-start)/1000).toFixed(2)} s</text></svg>`;
}
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Private MKV → MP4 · file picker</title>
<style>body{max-width:850px;margin:3em auto;padding:0 5%;font:16px/1.55 system-ui;color:#203247}svg{width:100%}h2{font-size:1.15rem}a{color:#005e5c}</style>
<h1>MKV → MP4 · chosen file</h1>
<p>Stock Windows Chrome ${r.browser.version}, headless. The OS picker was adapted to use a browser storage handle. Private remux, not re-encoding or a public release. Both files matched independently validated references by SHA-256.</p>
<p>Whole Chrome tree, private MiB above blank. White: click to confirmed save. Blue: validation and cleanup, excluded from save time. Red: 250 MiB. Cleanup returned to within 6 MiB of loaded idle on both saves.</p>
${r.jobs.map((j,i)=>graph(j, rows[i])).join("")}
<p><a href="${base.slice(9)}.csv">CSV</a> · <a href="${base.slice(9)}.json">Picker report</a> · <a href="${r.archive.file.slice(9)}">Native samples</a></p></html>\n`;
for (const [suffix, body] of Object.entries({ csv, html })) {
  const output = path(base+"."+suffix);
  if (process.argv[2] === "--write") await writeFile(output,body,{flag:"wx"});
  else assert.equal(await readFile(output,"utf8"),body);
}
console.log(csv);
