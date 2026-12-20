// Retained sessions, not a substitute for production conversion gates.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { replayLateChildren } from "./lib/late-chromium-child.mjs";

const inputs = [
  ["Older blank", "evidence/2026-11-16T00-35-35-988Z-normal-blank-large-child.json",
    "659ca570f0972f222650af5382bb0c3ef6c5189a214c944793db74c295f8c32b"],
  ["5.35 GB MP4", "evidence/2026-12-20T13-58-53-240Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.json",
    "0c5b0a9fcb9e8c3655202926aa7b64edf63d3aa70cb3d6eb93e106218ca09f1e"],
  ["9.51 GB MP4", "evidence/2026-12-20T14-09-16-945Z-mkv-pipeline-scale-near10gb-repeats.json",
    "798c685d4080dcbe2f36164d1dc49372f756f4dec87d0163d9a78a9178fd5d26"],
  ["MPEG-4 encode", "evidence/2026-12-20T16-43-03-385Z-mkv-mpeg4-original.json",
    "0744ab015b2271924c684ddae0f3a297e72a131ea5ef4fa6e8038471cfb0d293"],
  ["Video + FLAC", "evidence/2026-12-20T18-30-18-460Z-video-flac-original.json",
    "62c77fedcbdfb0d921d3c627b1ae51425f0a0d356c9dd9fa6c461db3f57594b2"],
  ["MOV single", "evidence/2026-12-20T19-48-53-248Z-mkv-hevc-mov.json",
    "83160b21e6567ae1f2a810d63545347dca94b6d860a4c300996a2eabc2800bd5"],
  ["MOV repeats", "evidence/2026-12-20T20-02-25-088Z-mkv-hevc-mov-repeats.json",
    "75a371f986e7550c36596d62b0cadd76c6ed3972b63fcc460e8185b5ee354767"],
  ["Current blank", "evidence/2026-12-20T20-14-52-961Z-normal-blank-large-child.json",
    "16b8aac2fe108b7e193c3015eb54b91a4fb3371f11814b753004125d52fccc9b"],
];
const sessions = [];
for (const [label, file, pin] of inputs) {
  const data = await replayLateChildren(file, pin);
  for (const [index, fields] of data.entries()) {
    sessions.push({ label: index === 0 ? label : label + " fresh", file, pin, ...fields });
  }
}
const current = sessions.at(-1);
for (const s of sessions.slice(1)) {
  assert.equal(s.librarySha256, current.librarySha256);
  assert.equal(s.browser, current.browser);
}
const urls = file => new URL("../" + file, import.meta.url);
const base = current.file.replace(".json", "-comparison");
const summary = {
  scope: "Selected, pinned traces. Not a prevalence estimate. All measured Chrome processes counted at the same time, no new acceptance decisions.",
  timing: "Each session retains its original blank and original job windows. A session peak includes post-job validation and cleanup.",
  role: "New direct children born after the blank and measured at or above 64 MiB in any phase. Unknown means no exact-birth proof.",
  sessions,
};
const csv = [["session", "chrome", "source", "observedMs", "blankMiB", "maxActiveMiB", "maxAfterBlankMiB", "pid", "role",
  "childBornMs", "childPeakMiB", "childAtOwnActivePeakMiB", "childPeakInJob", "treeDeltaAtChildPeakMiB"]];
const lines = [];
const fmt = n => n === undefined || n === null ? "—" : n.toFixed(2);
const meter = n => n === null ? "—" : '<meter min="0" max="425" optimum="0" high="250" value="' + n + '"></meter> ' + fmt(n);
for (const s of sessions) {
  const highest = s.jobs.length ? Math.max(...s.jobs.map(j => j.incrementalMiB)) : null;
  for (const c of s.children.length ? s.children : [null]) {
    const role = c?.role === "on_device_model.mojom.OnDeviceModelService" ? "Model service" : c?.role ?? (c ? "Unknown" : "None observed");
    csv.push([s.label, s.browser, s.file, s.runtimeMs, s.blankMiB, highest, s.peakAfterBlankMiB, c?.pid, c?.role,
      c?.ageAtBirthMs, c?.peak.processMiB, c?.activePeak?.processMiB, c?.peak.job, c?.peak.treeAboveBlankMiB]);
    lines.push(`<tr><th><a href="${s.file.slice(9)}">${s.label}</a></th><td>${fmt(s.runtimeMs / 1000)}</td><td>${meter(highest)}</td>
<td>${meter(s.peakAfterBlankMiB)}</td><td>${role}</td><td>${c ? fmt(c.ageAtBirthMs / 1000) : "—"}</td>
<td>${fmt(c?.peak.processMiB)}</td><td>${c?.peak.job ?? "—"}</td></tr>`);
  }
}
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Chrome private memory · late children</title>
<style>body{font:16px/1.5 system-ui;color:#173440;margin:3vw auto;padding:0 2vw;max-width:78rem}
a{color:#06675a}h1{line-height:1.12}p{max-width:92ch}div{overflow:auto}table{font-variant-numeric:tabular-nums;width:100%;border-collapse:collapse}
th,td{padding:.55em .65em;border-bottom:1px solid #cbd7db;white-space:nowrap;text-align:right}th:first-child{text-align:left}
meter{width:6em}small{color:#3b5360}</style><main>
<small>Windows · normal Chrome services · 20 December 2026</small>
<h1>When did the memory peak happen?</h1>
<p>Only the highest increase during a conversion is compared against the 250 MiB limit. Both columns include the entire process tree and subtract the same stable blank. The session column also includes time outside conversions. Child memory is already counted, not added again.</p>
<p>On the 9.51 GB MP4 the service used 265.18 MiB at the failed peak. On the 5.35 GB MP4 the service peaked between jobs. The MOV repeat failed with a newly observed process, but it could not be identified. Similar timing is not identity.</p>
<div><table><thead><tr><th>Session</th><th>Span s</th><th>Active Δ MiB</th><th>Session Δ MiB</th><th>Child role</th><th>Birth s</th><th>Child MiB</th><th>Peak in job</th></tr></thead>
<tbody>${lines.join("\n")}</tbody></table></div>
<p>${summary.role} Each row represents one such child, or one session if none. Birth times are seconds since Chrome launch. The last column gives the job number at that child's own maximum. A dash means no such job or measurement.</p>
<p>Same Chrome ${current.browser} library in all rows except the older Chrome 157 control. No converter, files or jobs in either blank control. These controls do not replace any baseline. <a href="${base.slice(9)}.json">Evidence and per-job results</a> · <a href="${base.slice(9)}.csv">CSV</a></p></main></html>\n`;
for (const [ext, body] of Object.entries({ html, json: JSON.stringify(summary, null, 2) + "\n",
  csv: csv.map(row => row.join(",")).join("\n") + "\n" })) {
  const target = urls(base + "." + ext);
  if (process.argv[2] === "--check") assert.equal(await readFile(target, "utf8"), body);
  else await writeFile(target, body, { flag: "wx" });
}
console.log(JSON.stringify({ base, sessions: sessions.length, current }));
