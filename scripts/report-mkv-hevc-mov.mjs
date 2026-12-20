// Replay measured Chrome memory from native records, with no media or browser.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { replayOriginalVideoJournal } from "./lib/replay-original-video-journal.mjs";
import { mkvProtectedCopy } from "./lib/mkv-protected-copy-contract.mjs";

const controls = [
  ["Clock correction", "evidence/2026-12-20T19-41-05-706Z-mkv-hevc-mov.json", "4c651c4fbb4c4d7a77d1fce0774c81b78782fad6198251bfbb14a36665da918b"],
  ["Track roles", "evidence/2026-12-20T19-48-53-248Z-mkv-hevc-mov.json", "83160b21e6567ae1f2a810d63545347dca94b6d860a4c300996a2eabc2800bd5"],
];
const MiB = 1048576, round = n => Number(n.toFixed(3));
const url = path => new URL("../" + path, import.meta.url);
const rows = [], timeline = [];
let control;
for (const [label, file, pin] of controls) {
  const data = await readFile(url(file));
  assert.equal(createHash("sha256").update(data).digest("hex"), pin);
  const r = JSON.parse(data), j = r.fullJob, m = j.metrics, proof = j.validation;
  assert.deepEqual(r.originalBefore, { bytes: mkvProtectedCopy.bytes, sha256: mkvProtectedCopy.sha256 });
  assert.deepEqual(r.originalAfter, r.originalBefore);
  assert.ok(r.headless && r.windowsHide && r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  assert.deepEqual(r.forbiddenRequests, []);
  assert.ok(!r.publicEngineReplacement && j.outputRemoved);
  assert.equal(r.archive.file, file.replace(".json", "-native.ndjson.gz"));
  const { count, missing, peak, rss, delta, processes, rows: series, exceeded } =
    await replayOriginalVideoJournal(r, url(r.archive.file));
  for (const interval of series) timeline.push([label, ...interval]);
  if (control) {
    assert.deepEqual(r.browser, control.browser);
    assert.notEqual(r.browserBirth.createdAt, control.browserBirth.createdAt);
    for (const [name, hash] of Object.entries(control.sourcePins)) {
      if (/^(?:lib|app|workers|media)\//.test(name)) assert.equal(r.sourcePins[name], hash, name);
    }
    const first = control.staged.build;
    for (const key of ["config", "sdk", "link", "heapBytes", "wrapper", "header", "patches", "release"])
      assert.deepEqual(r.staged.build[key], first[key]);
    assert.notEqual(r.staged.build.muxer, first.muxer);
  } else control = r;
  const intervals = j.diagnostics.map((d, i) => {
    const last = j.diagnostics[i - 1];
    return { elapsedSeconds: round(d.elapsed / 1000), outputBytes: d.outputBytes,
      writeMiBps: round((d.outputBytes - (last?.outputBytes ?? 0)) * 1000 / ((d.elapsed - (last?.elapsed ?? 0)) * MiB)),
      mediaSeconds: d.mediaSeconds, peakPrivateMiB: round(d.peakPrivateMiB), storageUsageBytes: d.storage.usage,
      pageHeapBytes: d.pageHeapBytes, workerHeapBytes: d.workerHeapBytes };
  });
  rows.push({
    label, file, receiptSha256: pin, archive: r.archive.file, status: r.status, engineRun: r.staged.build.run,
    inputBytes: r.originalBefore.bytes, writtenBytes: m.outputBytes, completed: j.state === "complete",
    workerSeconds: round(m.elapsedMs / 1000), activeSeconds: round((j.end - j.start) / 1000),
    inputMiBps: j.state === "complete" ? round(m.inputBytes / MiB * 1000 / m.elapsedMs) : null,
    blankMiB: round(r.blank.privateBytes / MiB), loadedMiB: round(r.loaded.privateBytes / MiB),
    loadedOverBlankMiB: round(delta(r.loaded.privateBytes)), peakMiB: round(peak.privateBytes / MiB),
    peakOverBlankMiB: round(delta(peak.privateBytes)), peakOverIdleMiB: round((peak.privateBytes - r.loaded.privateBytes) / MiB),
    peakRssMiB: round(rss.rssBytes / MiB), afterOverIdleMiB: round(j.cleanupAboveIdleMiB),
    samples: count, unavailable: missing, exceeded, processes,
    peakQueueBytes: m.peakQueuedBytes, peakPending: m.peakPendingOperations, peakWasmBytes: m.peakWasmMemoryBytes,
    workers: m.activeWorkerCount, sharedBytes: m.sharedArrayBufferBytes,
    readBytesMax: m.maxReadChunkBytes, writeBytesMax: m.maxWriteChunkBytes, transfer: m.mkvOutputTransfer,
    intervals, validation: proof, qualifiedForPublication: false,
  });
}
const csv = ["build,elapsed_sec,incremental_MiB,private_MiB,rss_MiB", ...timeline.map(row => row.join(","))].join("\n") + "\n";
const base = controls.at(-1)[1].replace(".json", "-summary");
const summary = { scope: "Full protected original, two private HEVC/AAC MOV builds; stream copy, not re-encode. Not release evidence alone.",
  browser: control.browser.version, primaryLimitMiB: 250, rows };
const graph = row => {
  const x = t => round(30 + 660 * t / row.activeSeconds);
  const y = v => round(158 - v * 138 / Math.max(250, row.peakOverBlankMiB));
  return `<svg viewBox="0 0 720 190" role="img" aria-label="Peak incremental memory by five-second window">
<path d="M30 12V158H690" fill="none" stroke="#778694"/>
<path d="M30 ${y(250)}H690" stroke-dasharray="6 4" stroke="#b42a31"/>
<text x="0" y="${y(250) + 5}">250</text><text x="30" y="182">0 s</text>
<text x="690" y="182" text-anchor="end">${row.activeSeconds} s</text>
<polyline points="${timeline.filter(t => t[0] === row.label).map(([,t,v]) => x(t) + "," + y(v)).join(" ")}" fill="none" stroke="#006b76" stroke-width="3"/></svg>`;
};
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>HEVC track timing and roles · 20 Dec 2026</title>
<style>body{max-width:62rem;margin:3rem auto;color:#142535;font:16px/1.45 system-ui;padding:0 1rem}
table{border-collapse:collapse;font-variant-numeric:tabular-nums;width:100%}td,th{text-align:right;padding:.5em;border-bottom:1px solid #cbd7db;white-space:nowrap}th:first-child{text-align:left}
div{overflow:auto}a{color:#00636d}p{max-width:90ch}svg{width:100%;max-width:44rem}text{font-size:13px}</style>
<main><h1>MKV → MOV · 2,958,573,265 bytes in</h1>
<p>Headless Chrome ${summary.browser}. HEVC video and 5.1 HE-AAC audio were copied, not re-encoded.
SubRip and PNG were explicitly excluded. The original was preserved and all temporary outputs removed.</p>
<p>Not public approval. Each build ran once. Worker time excludes the independent checks. The measurements do not prove a general speed advantage.</p>
<div><table><thead><tr><th>Build</th><th>Output B</th><th>Worker s</th><th>Input MiB/s</th><th>Blank MiB</th><th>Loaded</th><th>Peak</th><th>Over blank</th><th>Peak RSS</th></tr></thead>
<tbody>${rows.map(r => `<tr><th><a href="${r.file.slice(9)}">${r.label}</a></th><td>${r.writtenBytes}</td><td>${r.workerSeconds}</td><td>${r.inputMiBps ?? "—"}</td><td>${r.blankMiB}</td><td>${r.loadedMiB}</td><td>${r.peakMiB}</td><td>${r.peakOverBlankMiB}</td><td>${r.peakRssMiB}</td></tr>`).join("")}</tbody></table></div>
<h2>Full Chrome process tree · private MiB above stable blank</h2>
<p>Highest simultaneous increase in each five-second window. Red dashed line: 250 MiB limit.
Each session uses its own blank baseline. Loaded memory is diagnostic only.</p>
${rows.map(r => `<section><h3>${r.label} · ${r.peakOverBlankMiB} MiB</h3>
<p>${r.samples} valid readings, ${r.unavailable} unavailable, ${r.exceeded} over limit. After cleanup: ${r.afterOverIdleMiB} MiB above idle.</p>
${graph(r)}<p>${r.label === "Clock correction" ? "Failed: the forced video flag changed. The corrected timestamps and AAC trim alone cannot qualify the output." : "Both forced roles and track names matched. All 296,160 video frames decoded without duplicates or drops. Six-channel PCM matched. The custom website tag was not retained."}</p></section>`).join("")}
<p><a href="${base.slice(9)}.json">Data and process breakdown</a> · <a href="${base.slice(9)}.csv">Window peaks</a></p>
</main></html>\n`;
for (const [ext, body] of Object.entries({ csv, html, json: JSON.stringify(summary, null, 2) + "\n" })) {
  const target = url(base + "." + ext);
  if (process.argv[2] === "--check") assert.equal(await readFile(target, "utf8"), body);
  else await writeFile(target, body, { flag: "wx" });
}
console.log(JSON.stringify(rows.map(row => [row.label, row.status, row.samples, row.peakOverBlankMiB])));
