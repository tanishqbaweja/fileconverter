// Full job window replay, including the cancelled job whose cleanup assertion
// masked the first failure. No unknown roles or failed samples counted as zero.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { replayRejectedMovRepeats, replayMovSeries } from "./lib/replay-hevc-mov-series.mjs";

const repeats = await replayRejectedMovRepeats();
const recovery = await replayMovSeries("evidence/2026-12-20T20-07-27-735Z-mkv-hevc-mov-recovery.json",
  "56a537db1322795935f1a45b888919410bf3246478b9961f79badf67ec79d7f1", true);
const MiB = 1048576, round = n => Number(n.toFixed(3));
const rows = [], points = [];
for (const [session, result] of [["repeats", repeats], ["recovery", recovery]]) {
  const { samples, report: r } = result;
  for (const [i, j] of r.jobs.entries()) {
    const active = samples.filter(s => Date.parse(s.timestamp) >= j.start && Date.parse(s.timestamp) <= j.end);
    const valid = active.filter(s => s.privateBytes !== null && Array.isArray(s.processes));
    assert.ok(valid.length > 0);
    const peak = valid.reduce((a, b) => a.privateBytes > b.privateBytes ? a : b);
    const delta = s => (s.privateBytes - r.blank.privateBytes) / MiB;
    const state = j.cleanup.cancellationRequested ? "limit stop" : j.state;
    const name = session + " " + (i + 1);
    for (const s of active) points.push([name, Date.parse(s.timestamp) - j.start, s.privateBytes === null ? null : delta(s),
      s.privateBytes, s.rssBytes, s.processes?.find(p => session === "repeats" && p.pid === repeats.rejected.child.pid && p.createdAt === repeats.rejected.child.bornAt)?.privateBytes ?? null]);
    rows.push({
      name, action: j.action, state, outputBytesObserved: j.metrics.outputBytes,
      savedBytes: j.state === "complete" ? j.metrics.outputBytes : null, sha256: j.sha256 ?? null,
      workerSeconds: round(j.metrics.elapsedMs / 1000), windowSeconds: round((j.end - j.start) / 1000),
      inputMiBps: j.state === "complete" ? round(j.metrics.inputBytes / MiB * 1000 / j.metrics.elapsedMs) : null,
      blankMiB: round(r.blank.privateBytes / MiB), loadedMiB: round(r.loaded.privateBytes / MiB),
      loadedOverBlankMiB: round(delta(r.loaded)), peakPrivateMiB: round(peak.privateBytes / MiB),
      incrementalMiB: round(delta(peak)), overIdleMiB: round((peak.privateBytes - r.loaded.privateBytes) / MiB),
      cleanupOverIdleMiB: round(j.cleanupAboveIdleMiB), peakRssMiB: round(Math.max(...valid.map(s => s.rssBytes)) / MiB),
      activeSamples: valid.length, missing: active.length - valid.length,
      overLimit: valid.filter(s => delta(s) > 250).length,
      peakQueueBytes: j.metrics.peakQueuedBytes, peakPending: j.metrics.peakPendingOperations,
      partialContentRemoved: j.outputRemoved, processes: peak.processes.map(p => ({
        pid: p.pid, birth: p.creationFileTime, privateMiB: round(p.privateBytes / MiB), rssMiB: round(p.rssBytes / MiB),
      })),
    });
  }
}

const base = "evidence/2026-12-20T20-02-25-088Z-mkv-hevc-mov-repeats-summary";
const csv = ["job,elapsedMs,incrementalMiB,privateBytes,rssBytes,lateChildPrivateBytes",
  ...points.map(row => row.join(","))].join("\n") + "\n";
const summary = { publicAcceptance: false, repeats: repeats.report.status, recovery: recovery.report.status,
  independentlyDecoded: repeats.report.decodeReference, rejected: repeats.rejected, rows };
const meter = (n, max, limit) => '<meter min="0" max="' + max + '" high="' + limit + '" optimum="0" value="' + n + '"></meter> ' + n;
const html = `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Full MOV repeat and recovery · 20 Dec 2026</title>
<style>body{max-width:66rem;margin:2rem auto;padding:0 1rem;color:#203645;font:16px/1.5 system-ui}
h1{line-height:1.1}p{max-width:90ch}div{overflow:auto}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
th,td{padding:.45rem;border-bottom:1px solid #cddddd;text-align:right;white-space:nowrap}th:first-child{text-align:left}
meter{width:7rem}a{color:#00625c}.fail{color:#9d2f1a}</style>
<main><h1>MKV → MOV · third save exceeded memory limit</h1>
<p>Chrome 159 · private stream copy · full 2,958,573,265-byte source · no release.
Both repeat saves and both recovery saves matched the entire independently decoded MOV.
The third repeat was cancelled. No partial or completed output was retained.</p>
<div><table><thead><tr><th>Session</th><th>Action</th><th>State</th><th>Saved bytes</th><th>Worker s</th><th>Input MiB/s</th><th>Peak vs blank</th><th>Cleanup vs idle</th></tr></thead>
<tbody>${rows.map(r => `<tr class="${r.overLimit ? "fail" : ""}"><th>${r.name}</th><td>${r.action}</td><td>${r.state}</td><td>${r.savedBytes ?? "—"}</td><td>${r.workerSeconds}</td><td>${r.inputMiBps ?? "—"}</td>
<td>${meter(r.incrementalMiB, 350, 250)}</td><td>${meter(r.cleanupOverIdleMiB, 300, 96)}</td></tr>`).join("")}</tbody></table></div>
<p>Complete Chrome tree: peak private MiB above the same session's stable blank (limit 250). After cleanup: stable private MiB above loaded idle (limit 96). For interrupted jobs the worker time is the last observed elapsed time, not a completed conversion.</p>
<p>Third repeat: ${repeats.rejected.over} readings above limit. A new child process used ${round(repeats.rejected.child.atPeakMiB)} MiB at peak and ${round(repeats.rejected.child.atCleanupEndpointMiB)} MiB at the cleanup endpoint. Its role could not be verified. It is included.</p>
<p><a href="2026-12-20T19-48-53-248Z-mkv-hevc-mov-summary.html">Full decode</a> · <a href="2026-12-20T20-02-25-088Z-mkv-hevc-mov-repeats.json">Repeat receipt</a> ·
<a href="2026-12-20T20-07-27-735Z-mkv-hevc-mov-recovery.json">Recovery receipt</a> · <a href="${base.slice(9)}.json">JSON + processes</a> · <a href="${base.slice(9)}.csv">Active samples</a></p></main></html>\n`;
for (const [ext, content] of Object.entries({ json: JSON.stringify(summary, null, 2) + "\n", csv, html })) {
  const file = new URL("../" + base + "." + ext, import.meta.url);
  if (process.argv[2] === "--check") assert.equal(await readFile(file, "utf8"), content);
  else await writeFile(file, content, { flag: "wx" });
}
console.log(JSON.stringify(rows.map(r => [r.name, r.state, r.incrementalMiB, r.activeSamples, r.missing])));
