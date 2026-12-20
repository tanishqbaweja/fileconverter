// Recompute the private qualification or release summary without opening media.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { replay } from "./lib/mkv-iso-clock-replay.mjs";
import { releaseSeries } from "./lib/mkv-iso-release-evidence.mjs";

const release = process.argv.includes("--release");
const checking = process.argv.includes("--check");
assert.ok(process.argv.slice(2).every(a => ["--check", "--release"].includes(a)));
const receipts = release ? [
  ["repeat", "evidence/2026-12-20T20-36-46-944Z-mkv-iso-aac.json",
    "fd9473071c529003b866fe1fab66411e9ecfa6bd4baea4d509056cb0b0e02d08"],
  ["recovery", "evidence/2026-12-20T20-40-08-440Z-mkv-iso-aac.json",
    "8cb3926c8d2c1f81c0a1fda899919f61cb29b0ef42826d0e1f8d7ea1ffcc52f1"],
] : [
  ["repeat", "evidence/2026-12-20T19-11-45-653Z-mkv-iso-aac.json",
    "b96622dfc5109b05b6419ea2ce64e95a1c541ea8b940a2b7dc8b520982bfb094"],
  ["recovery", "evidence/2026-12-20T19-22-33-126Z-mkv-iso-aac.json",
    "008e9a6b427f49ee2a80378440b754145f7b24aaa0fc492b0ab5951d97cac01c"],
];
const rows = [], sessions = [];
const round = n => Number(n.toFixed(3));
const mib = bytes => round(bytes / 1048576);
const collect = label => (report, samples) => {
  const { blank, loaded } = report;
  sessions.push({ label, chrome: report.browser.version, startedAt: report.startedAt, receipt: report.archive,
    totalSamples: samples.length, unavailable: samples.filter(s => s.privateBytes === null).length });
  for (const j of report.jobs) {
    const { metrics: m, memory } = j;
    const active = samples.filter(s => Date.parse(s.timestamp) >= j.start && Date.parse(s.timestamp) <= j.end);
    assert.ok(active.every(s => Number.isFinite(s.rssBytes)));
    assert.equal(memory.unavailableSamples, 0);
    const success = j.state === "complete";
    rows.push({
      session: label, step: j.round, format: j.extension, action: j.action ?? "save", state: j.state,
      inputBytes: m.inputBytes, writtenBytes: m.outputBytes, savedBytes: success ? m.outputBytes : null,
      sha256: j.validation?.sha256 ?? null, workerSeconds: round(m.elapsedMs / 1000),
      inputMiBPerSecond: success ? mib(m.inputBytes * 1000 / m.elapsedMs) : null,
      blankMiB: mib(blank.privateBytes), idleMiB: mib(loaded.privateBytes),
      loadedOverBlankMiB: mib(loaded.privateBytes - blank.privateBytes),
      peakPrivateMiB: mib(memory.peak.privateBytes), peakOverBlankMiB: round(memory.incrementalPrivateMiB),
      peakOverIdleMiB: mib(memory.peak.privateBytes - loaded.privateBytes),
      peakRssMiB: mib(Math.max(...active.map(s => s.rssBytes))), cleanupOverIdleMiB: round(j.cleanupAboveIdleMiB),
      activeSamples: memory.validSamples, unavailable: memory.unavailableSamples, readMax: m.maxReadChunkBytes,
      writeMax: m.maxWriteChunkBytes, queueMax: m.peakQueuedBytes, pendingMax: m.peakPendingOperations,
      workers: m.activeWorkerCount, wasmBytes: m.peakWasmMemoryBytes, sharedBytes: m.sharedArrayBufferBytes,
    });
  }
};
const [first, next] = await Promise.all(receipts.map(([label, file, hash]) => replay(file, hash, collect(label))));
assert.equal(first.status, release ? "passed-release-mkv-iso-stress" : "passed-private-mkv-iso-stress");
assert.equal(next.status, release ? "passed-release-mkv-iso-recovery" : "passed-private-mkv-iso-recovery");
assert.deepEqual(next.stressReference, { file: receipts[0][1], digest: receipts[0][2] });
assert.deepEqual(first.inputs, next.inputs);
assert.deepEqual(first.staged.build, next.staged.build);
assert.deepEqual(first.browser, next.browser);
assert.notEqual(first.browserBirth.createdAt, next.browserBirth.createdAt);
// Keep output independent of asynchronous file read order.
const order = (a, b) => Number(a === "recovery") - Number(b === "recovery");
sessions.sort((a, b) => order(a.label, b.label));
rows.sort((a, b) => order(a.session, b.session));
const base = receipts[0][1].replace(".json", "-summary");
const summary = {
  scope: release ? "Synthetic 720p MKV, H.264 + stereo AAC. Production assets, headless Chrome direct writes. Stream copy; not HEVC or re-encoding." :
    "Synthetic 720p MKV, H.264 + stereo AAC. Private headless Chrome direct writes. Stream copy only; not HEVC, a transcode or a release.",
  memory: "Full Chrome process tree peak private minus stable blank in the same session. Limit 250 MiB. No missing active samples.",
  input: { bytes: Number(first.inputs[0].facts.format.size), sha256: first.inputs[0].sha256 },
  receipts, sessions, rows,
};
const csv = [Object.keys(rows[0]), ...rows.map(r => Object.values(r))].map(row => row.join(",")).join("\n") + "\n";
const graph = (v, max) => v === null ? "—" : '<meter min="0" max="' + max + '" value="' + v + '"></meter> ' + v;
const speed = Math.ceil(Math.max(...rows.map(r => r.inputMiBPerSecond ?? 0)));
const html = `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>MKV timing · 20 Dec 2026</title>
<style>body{margin:4vw;font:16px/1.48 system-ui;color:#203645}p{max-width:90ch}h1{line-height:1.1}
table{border-collapse:collapse;font-variant-numeric:tabular-nums}div{overflow:auto}td,th{padding:.43em .7em;border-bottom:1px solid #cddddd;text-align:right;white-space:nowrap}
th:first-child{text-align:left}a{color:#00625c}meter{width:7em}</style>
<h1>MKV to MOV and 3GP · 20 Dec 2026</h1>
<p>${summary.scope} Chrome ${first.browser.version}, ${summary.input.bytes.toLocaleString("en-US")} input bytes. ${summary.memory}</p>
<p>Three saves per format, then another clean session. The first eight files were fully decoded. Four recovery files matched their entire SHA-256, edit lists and fragment indexes. Interrupted writes left no content. Throughput uses worker time only, excluding validation and cleanup.</p>
<div><table><thead><tr><th>Session</th><th>Format</th><th>Action</th><th>Result</th><th>Saved bytes</th><th>Seconds</th><th>Input MiB/s</th><th>MiB over blank / 250</th><th>Over idle</th><th>After cleanup vs idle</th></tr></thead>
<tbody>${rows.map(r => `<tr><th>${r.session} ${r.step}</th><td>${r.format}</td><td>${r.action}</td><td>${r.state}</td>
<td>${r.savedBytes ?? "—"}</td><td>${r.workerSeconds}</td><td>${graph(r.inputMiBPerSecond, speed)}</td>
<td>${graph(r.peakOverBlankMiB, 250)}</td><td>${r.peakOverIdleMiB}</td><td>${r.cleanupOverIdleMiB}</td></tr>`).join("\n")}</tbody></table></div>
<p>Full process breakdown and diagnostic RSS are in the native traces referenced by each report.
Realm heaps and storage usage are not measured in these runs. Dashes mean no completed output.</p>
<p>${receipts.map(([label, path]) => '<a href="' + path.slice(9) + '">' + label + ' report</a>').join(" · ")} ·
<a href="${base.slice(9)}.csv">CSV</a> · <a href="${base.slice(9)}.json">JSON</a></p></html>
`;
for (const [extension, content] of Object.entries({ html, csv, json: JSON.stringify(summary, null, 2) + "\n" })) {
  const file = new URL("../" + base + "." + extension, import.meta.url);
  if (checking) assert.equal(await readFile(file, "utf8"), content);
  else await writeFile(file, content, { flag: "wx" });
}
const profiles = [];
if (release) {
  const entries = await releaseSeries(receipts);
  for (const entry of entries) {
    const report = receipts[0][1].replace("evidence/", "").replace("mkv-iso-aac.json", entry.profileId + "-stress.json");
    const target = new URL("../evidence/" + report, import.meta.url);
    const body = JSON.stringify(entry, null, 2) + "\n";
    if (checking) assert.equal(await readFile(target, "utf8"), body);
    else await writeFile(target, body, { flag: "wx" });
    profiles.push({ id: entry.profileId, report, incrementalPrivateMiB: entry.incrementalPrivateMiB });
  }
}
console.log(JSON.stringify({ base, jobs: rows.length, peakMiB: Math.max(...rows.map(r => r.peakOverBlankMiB)), profiles }));
