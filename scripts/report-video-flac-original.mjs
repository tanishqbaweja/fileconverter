// Offline replay only. No file conversion and no access to the source or output.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { requireVideoFlacRecovery, checkStorage } from "./lib/check-video-flac-original.mjs";
import { replayOriginalVideoJournal } from "./lib/replay-original-video-journal.mjs";

const MiB = 1048576, round = n => Number(n.toFixed(3));
const stem = "evidence/2026-12-20T18-30-18-460Z-video-flac-original";
const file = ext => new URL("../" + stem + ext, import.meta.url);
const pin = "62c77fedcbdfb0d921d3c627b1ae51425f0a0d356c9dd9fa6c461db3f57594b2";
assert.ok(process.argv.length === 2 || (process.argv.length === 3 && process.argv[2] === "--check"));
const bytes = await readFile(file(".json"));
assert.equal(createHash("sha256").update(bytes).digest("hex"), pin);
const r = JSON.parse(bytes), { fullJob: job, archive, blank, loaded } = r;
await requireVideoFlacRecovery(r);
assert.equal(r.status, "failed-private-video-flac");
assert.equal(r.conversions, 0);
assert.equal(job.profileId, "mkv-to-mkv-flac");
assert.deepEqual(r.originalBefore, r.originalAfter);
assert.deepEqual(r.forbiddenRequests, []);
assert.equal(job.cleanup.terminalState, "cancelled");
assert.ok(job.cleanup.cancellationRequested && job.outputRemoved && job.storageAfter.usage === 0);
assert.equal(r.birthCleanup.allObservedBirthsAbsent, false);
assert.ok(!r.ownedRuntimeRemoved);
assert.ok(job.workerClosedAt >= job.start && job.end >= job.start);
assert.equal(archive.file, stem + "-native.ndjson.gz");
assert.deepEqual(job.storagePlan, checkStorage(job.storageBefore, job.originStorage));
assert.deepEqual([job.terminal.queuedBytes, job.terminal.pendingOperations], [0, 0]);
const readers = job.terminal.mkvInputLifecycle;
assert.ok(readers.opened && readers.released === readers.opened && readers.releaseFailures === 0);
assert.ok(job.cleanupAboveIdleMiB <= 96);
assert.deepEqual([job.metrics.peakQueuedBytes, job.metrics.peakPendingOperations, job.metrics.peakWasmMemoryBytes],
  [262144, 1, 32 * MiB]);
const { count, missing, peak, rss, delta, processes, rows, exceeded, firstOverAt, highestBeforeLimit } =
  await replayOriginalVideoJournal(r, file("-native.ndjson.gz"));
const cancelAt = Number(/Full Chrome tree exceeded 250 MiB: ([\d.]+)/.exec(job.interruption)?.[1]);
assert.ok(cancelAt > 250 && cancelAt <= delta(peak.privateBytes));
assert.ok(exceeded > 0 && highestBeforeLimit !== null && firstOverAt > job.start && !missing);
const newChild = peak.processes.find(p => p.pid === processes[0].pid);
assert.ok(!processes[0].atStart && processes[0].role === "unknown" && newChild.parentPid === r.browserBirth.pid);
assert.ok(newChild.privateBytes > 250 * MiB);
const summary = { status: r.status, protectedSourceBytes: r.originalBefore.bytes, completedSaves: r.conversions,
  failure: job.interruption ?? null, terminalState: job.cleanup.terminalState,
  activeSeconds: round((job.end - job.start) / 1000), mediaSecondsObserved: job.metrics.mediaProcessedUs / 1e6,
  outputBytesObserved: job.metrics.outputBytes, blankMiB: round(blank.privateBytes / MiB), loadedMiB: round(loaded.privateBytes / MiB),
  wholeTreePeakMiB: round(peak.privateBytes / MiB), incrementalMiB: round(delta(peak.privateBytes)),
  conversionOnlyMiB: round((peak.privateBytes - loaded.privateBytes) / MiB), peakRssMiB: round(rss.rssBytes / MiB),
  peakSeconds: round((Date.parse(peak.timestamp) - job.start) / 1000), validSamples: count, missingSamples: missing,
  cleanupAboveLoadedMiB: round(job.cleanupAboveIdleMiB), workerClosed: true, originalUnchanged: true,
  partialOutputRemoved: job.outputRemoved, runtimeRemoved: Boolean(r.ownedRuntimeRemoved),
  overLimitSamples: exceeded, firstOverAtSeconds: round((firstOverAt - job.start) / 1000),
  highestPriorMiB: round(delta(highestBeforeLimit)), terminalOutputBytes: job.terminal.outputBytes,
  terminalInputBytes: job.terminal.inputBytes, peakWasmMiB: job.metrics.peakWasmMemoryBytes / MiB,
  mediaPercent: round(100 * job.metrics.mediaProcessedUs / job.metrics.mediaDurationUs),
  childBirthSecondsAfterChrome: round((Date.parse(newChild.createdAt) - Date.parse(r.browserBirth.createdAt)) / 1000),
  observedInputMiBPerSecond: round(job.terminal.inputBytes / MiB * 1000 / job.terminal.elapsedMs),
  processesAtPeak: processes, receiptSha256: pin, journalSha256: archive.sha256 };
const csv = ["active_seconds,incremental_private_MiB,tree_private_MiB,concurrent_tree_RSS_MiB", ...rows.map(row => row.join(","))].join("\n") + "\n";
const escape = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const x = t => 50 + t / summary.activeSeconds * 800;
const limit = Math.max(summary.incrementalMiB, 250) * 1.1;
const y = n => 245 - n / limit * 215;
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Full-source MKV video test</title><style>
body{max-width:56rem;margin:2rem auto;font:16px/1.55 system-ui;color:#152536;padding:0 1rem}
table{width:100%;border-collapse:collapse}th,td{text-align:right;padding:.4rem;border-bottom:1px solid #d7dee5}
th:first-child,td:first-child{text-align:left;overflow-wrap:anywhere}svg{width:100%}text{font-size:14px}small{color:#425567}
</style><main><small>${escape(r.startedAt)} • Headless Chrome • private CPU build</small>
<h1>HEVC copy with HE-AAC → FLAC</h1>
<p>Chrome exceeded the 250 MiB limit. The live check requested cancellation at ${round(cancelAt)} MiB.
The peak occurred during shutdown. No complete file was saved or validated.</p>
<p>${summary.mediaSecondsObserved} seconds of media reported, ${summary.outputBytesObserved.toLocaleString("en-US")} output bytes observed.
${summary.mediaPercent}% of the source timeline. Original intact; partial output removed.
The original process census could not confirm termination in time to remove the profile.</p>
<p>A new child appeared ${summary.childBirthSecondsAfterChrome} s after Chrome started.
Its peak-time footprint was ${processes[0].privateMiB} MiB. Its role was not verified.
Wasm was fixed at ${summary.peakWasmMiB} MiB. The single pending write was limited to 256 KiB.</p>
<h2>${summary.incrementalMiB} MiB above blank</h2>
<p>${summary.wholeTreePeakMiB} MiB peak private − ${summary.blankMiB} MiB blank.
${exceeded} active samples above the cap, first at ${summary.firstOverAtSeconds} s. Loaded idle: ${summary.loadedMiB} MiB. Peak RSS: ${summary.peakRssMiB} MiB.
${count} valid active samples, ${missing} missing.</p>
<svg viewBox="0 0 900 275" role="img" aria-label="Peak incremental private memory per five-second interval">
<path stroke="#90a0a8" fill="none" d="M50 15V245H850"/>
<path stroke="#b42a31" stroke-dasharray="6 4" d="M50 ${y(250)}H850"/>
<text x="6" y="${y(250)+5}">250</text><text x="50" y="266">0 s</text>
<text x="850" y="266" text-anchor="end">${summary.activeSeconds} s</text>
<polyline points="${rows.map(([t,v]) => round(x(t))+","+round(y(v))).join(" ")}" fill="none" stroke="#006c87" stroke-width="3"/>
<circle fill="#102c46" cx="${x(summary.peakSeconds)}" cy="${y(summary.incrementalMiB)}" r="5"/></svg>
<small>Highest simultaneous tree increase per 5 s. Dashed line: 250 MiB limit. Dot: absolute peak.</small>
<h2>Processes at the peak • ${summary.peakSeconds} s</h2>
<table><thead><tr><th>Role</th><th>PID</th><th>Private MiB</th><th>Change since selection</th></tr></thead><tbody>
${processes.map(p => `<tr><td>${escape(p.role)}</td><td>${p.pid}</td><td>${p.privateMiB}</td><td>${p.changeSinceSelectionMiB}${p.atStart ? "" : " (new)"}</td></tr>`).join("")}
</tbody></table><p>All processes count, including unknown roles. Change compares matching process births with the last pre-start sample; it does not set the acceptance baseline.</p></main></html>\n`;
for (const [ext, output] of [["-summary.json", JSON.stringify(summary, null, 2) + "\n"], ["-summary.csv", csv], ["-summary.html", html]]) {
  if (process.argv[2] === "--check") assert.equal(await readFile(file(ext), "utf8"), output);
  else await writeFile(file(ext), output, { flag: "wx" });
}
console.log(JSON.stringify({ ...summary, processesAtPeak: processes.slice(0, 3) }));
