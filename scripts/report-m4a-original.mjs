// Offline replay of the protected MKV -> M4A sessions. No source media required.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { summarizeProtectedWindow } from "./lib/mkv-protected-repeat-contract.mjs";

const MiB = 1048576;
const sessions = [
  ["repeat", "evidence/2026-12-20T15-05-59-196Z-m4a-original.json",
    "1f865b6ad497e3edb6cd3e8bf4703c991be74db2db81ac27d4cf19d5f569c824"],
  ["fresh", "evidence/2026-12-20T15-08-03-423Z-m4a-clean.json",
    "c407b54457f8a7edf4873c622905a042e76aed1aa63255f09283ec71a464404e"],
  ["recovery", "evidence/2026-12-20T15-10-07-841Z-m4a-recovery.json",
    "6b6724e617ebd080f4bfe65080063240e1c52d65c0afaca96df06cbb5fcabb90"],
];
const root = new URL("../", import.meta.url);
const source = { bytes: 2958573265, sha256: "31f36695b5b44c62125a9e4264e84dc085accd21c02cc3487aae597f54b9db34" };
const output = { bytes: 249428010, sha256: "a85babe893a484f4d4f68ea20c9b85fe31729aee421f208fbbb3c5fd87203157" };
const pcm = "0,a,SHA256=fb471aa05453872ec23aa688a15c4bc79657826a08edb26b7f42aea311286f43";
const round = n => Number(n.toFixed(3));
const rows = [], journals = [];
async function pinned(file, sha256) {
  const bytes = await readFile(new URL(file, root));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), sha256, file);
  return bytes;
}

function validateAudio(job, first) {
  const v = job.validation;
  assert.equal(job.metrics.inputBytes, source.bytes);
  assert.equal(job.metrics.outputBytes, output.bytes);
  assert.equal(v.sha256, output.sha256);
  assert.equal(v.passed, true);
  assert.equal(v.index.checked, 2452);
  assert.equal(v.structure.streams.length, 1);
  const [audio] = v.structure.streams;
  assert.deepEqual([audio.codec_name, audio.profile, audio.sample_rate, audio.channel_layout, audio.tags.language],
    ["aac", "HE-AAC", "48000", "5.1", "hin"]);
  const [track] = v.timeline.tracks;
  assert.deepEqual([track.timeScale, track.edits.length, track.edits[0].mediaTimeTicks], [48000, 1, "5058"]);
  if (first) {
    assert.equal(v.decodedPcm, pcm);
    assert.deepEqual([v.packets.packets, v.packets.packetBytesIdentical, v.packets.initialSkipSamples], [289221, true, 5058]);
  } else assert.equal(v.fullValidationByIdenticalBytes, true);
  for (const name of ["video", "subtitle", "cover-art"])
    assert.ok(job.warnings.some(w => w.includes(name) && w.includes("excluded")));
}

function replay(session, i, report, job, samples) {
  const { start, end, state, metrics: m } = job;
  const blank = report.blank.privateBytes, idle = report.loaded.privateBytes;
  const memory = summarizeProtectedWindow(samples, { start, end }, blank);
  assert.deepEqual(memory, job.memory);
  assert.equal(memory.unavailableSamples, 0);
  const cleanup = (job.after.privateBytes - idle) / MiB;
  assert.equal(cleanup, job.cleanupAboveIdleMiB);
  assert.ok(job.after.stable && cleanup <= 96 && job.outputRemoved);
  const reader = m.audioInputTransport, handles = m.mkvInputLifecycle;
  assert.deepEqual([reader.strategy, reader.explicitBufferAllocations, reader.explicitAllocatedBufferBytes,
    reader.peakInFlight, reader.inFlight], ["persistent-byob", 1, 262144, 1, 0]);
  assert.deepEqual([handles.opened, handles.released, handles.releaseFailures], [4, 4, 0]);
  assert.deepEqual([m.pendingOperations, m.queuedBytes, m.peakPendingOperations], [0, 0, 1]);
  for (const bytes of [m.peakQueuedBytes, m.maxReadChunkBytes, m.maxWriteChunkBytes]) assert.ok(bytes > 0 && bytes <= 262144);
  assert.equal(m.peakWasmMemoryBytes, 32 * MiB);
  const saved = state === "complete";
  if (saved) validateAudio(job, rows.length === 0);
  else {
    assert.ok(job.emptyOrAbsent);
    if (state === "error") assert.match(job.error, /destination rejected a bounded write/i);
    else assert.equal(job.acknowledgedBeforeCancel, 8549430);
  }
  const active = samples.filter(s => Date.parse(s.timestamp) >= start && Date.parse(s.timestamp) <= end);
  const peakRss = Math.max(...active.map(s => s.rssBytes));
  rows.push({
    session, job: i + 1, state, seconds: round(m.elapsedMs / 1000),
    inputBytes: source.bytes, processedBytes: m.inputBytes, savedBytes: saved ? output.bytes : null,
    sourceMiBPerSec: saved ? round(source.bytes / MiB * 1000 / m.elapsedMs) : null,
    blankMiB: round(blank / MiB), loadedMiB: round(idle / MiB), loadedOverBlankMiB: round((idle - blank) / MiB),
    peakPrivateMiB: round(memory.peak.privateBytes / MiB), peakOverBlankMiB: round(memory.incrementalPrivateMiB),
    peakOverLoadedMiB: round((memory.peak.privateBytes - idle) / MiB), cleanupOverLoadedMiB: round(cleanup),
    peakRssMiB: round(peakRss / MiB), activeSamples: memory.validSamples, unavailable: memory.unavailableSamples,
    peakWasmMiB: m.peakWasmMemoryBytes / MiB, sharedBytes: m.sharedArrayBufferBytes, workers: m.activeWorkerCount,
    readBytesMax: m.maxReadChunkBytes, writeBytesMax: m.maxWriteChunkBytes,
    queueBytesMax: m.peakQueuedBytes, pendingMax: m.peakPendingOperations,
  });
}

for (const [session, file, sha256] of sessions) {
  const r = JSON.parse(await pinned(file, sha256));
  assert.deepEqual(r.failures, []);
  assert.deepEqual(r.forbiddenRequests, []);
  assert.deepEqual(r.pageErrors, []);
  assert.equal(r.browser.version, "159.0.8154.110");
  assert.ok(r.headless && r.windowsHide && r.blank.stable && r.loaded.stable);
  assert.ok(r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  assert.deepEqual(r.originalBefore, source);
  assert.deepEqual(r.originalAfter, source);
  const expected = session === "recovery" ? ["cancelled", "complete", "error", "complete"] :
    Array(session === "repeat" ? 3 : 1).fill("complete");
  assert.deepEqual(r.jobs.map(j => j.state), expected);
  assert.equal(r.conversions, expected.filter(s => s === "complete").length);
  if (session !== "repeat") assert.deepEqual(r.sameSessionReference, { file: sessions[0][1], sha256: sessions[0][2] });
  const samples = JSON.parse(gunzipSync(await pinned(r.archive.file, r.archive.sha256), { maxOutputLength: 32 * MiB }));
  for (const [i, j] of r.jobs.entries()) replay(session, i, r, j, samples);
  journals.push({ session, file, sha256, archive: r.archive, unavailableOutsideJobs: samples.filter(s => s.privateBytes === null).length });
}

const summary = {
  scope: "MKV to M4A audio extraction only; headless Chrome 159.0.8154.110, directory adapter",
  source, output, pcm, aacPackets: 289221, initialSkipSamples: 5058, indexedFragments: 2452,
  formula: "peak full-tree private bytes during job minus stable blank private bytes, divided by 1048576",
  coverage: "First save validated against original packets and reference PCM; subsequent full saves independently hashed and indexed.",
  unavailable: ["per-realm JS heap", "OPFS-wide usage", "headed picker"],
  journals, rows,
};
const csv = [Object.keys(rows[0]), ...rows.map(row => Object.values(row))].map(r => r.join(",")).join("\n") + "\n";
const graph = (value, max) => value == null ? "—" :
  '<meter min="0" max="' + max + '" value="' + value + '"></meter> ' + value;
const html = `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>MKV → M4A · 20 Dec 2026</title>
<style>
body{font:16px/1.5 system-ui;color:#183c42;margin:4vw}table{border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td{padding:.5em .8em;border-bottom:1px solid #cad9d9;text-align:right}td{white-space:nowrap}th:first-child{text-align:left}
meter{width:7em}p{max-width:86ch}a{color:#006554}
</style>
<h1>MKV → M4A · 20 Dec 2026</h1>
<p>${summary.scope}. 2,958,573,265 B input → 249,428,010 B on each full save.
Hindi 5.1 HE-AAC, 289,221 packets, 5,058 initial samples skipped, 2,452 verified fragment offsets.
Video, subtitles and artwork excluded. ${summary.coverage}</p>
<table><thead><tr><th>Session / job</th><th>Result</th><th>Peak over blank / 250 MiB</th>
<th>Loaded over blank</th><th>Peak over loaded</th><th>Cleanup over loaded</th><th>Seconds</th><th>Input MiB/s</th></tr></thead><tbody>
${rows.map(r => `<tr><th>${r.session} ${r.job}</th><td>${r.state}</td><td>${graph(r.peakOverBlankMiB, 250)}</td>
<td>${r.loadedOverBlankMiB}</td><td>${r.peakOverLoadedMiB}</td><td>${r.cleanupOverLoadedMiB}</td>
<td>${graph(r.seconds, 4)}</td><td>${graph(r.sourceMiBPerSec, 1000)}</td></tr>`).join("\n")}
</tbody></table>
<p>All memory deltas in MiB. Acceptance: ${summary.formula}. One missing sample outside the jobs;
none missing during jobs. Seconds measure browser conversion, not independent validation.
Cancellation and a rejected write were injected; both left no nonempty file. No speed claim for re-encoding.</p>
<p>Unavailable here: ${summary.unavailable.join(", ")}. Reports and per-process journals:
${journals.map(j => `<a href="${j.file.slice(9)}">${j.session}</a> (<a href="${j.archive.file.slice(9)}">raw</a>)`).join(" · ")}</p></html>\n`;

const base = sessions[0][1].replace(".json", "-summary");
const checkOnly = process.argv.includes("--check");
for (const [ext, content] of Object.entries({ json: JSON.stringify(summary, null, 2) + "\n", csv, html })) {
  const file = new URL(base + "." + ext, root);
  if (!checkOnly) {
    try { await writeFile(file, content, { flag: "wx" }); }
    catch (error) { if (error.code !== "EEXIST") throw error; }
  }
  assert.equal(await readFile(file, "utf8"), content, file.href);
}
console.log(JSON.stringify({ base, jobs: rows.length, samples: rows.reduce((n, r) => n + r.activeSamples, 0) }));
