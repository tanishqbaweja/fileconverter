// Archive or replay just the synthetic Linux tree measurements.
// All data is bounded; there are no media files in these artifacts.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { gunzipSync } from "node:zlib";
import { unzipSync } from "fflate";
import { linuxScalePlan, verifyScaleSave } from "./lib/linux-mkv-scale.mjs";
import { summarizeProtectedWindow } from "./lib/mkv-protected-repeat-contract.mjs";

const seekAware = process.argv[3] === "--seek-aware";
const concurrent = seekAware || process.argv[3] === "--concurrent";
const followup = concurrent || process.argv[3] === "--near";
const [run, head, suffix, sizes] = seekAware
  ? [50701137609, "2565734eae06046b57d67f730d641a41a759e4ca", "seek-aware", ["near10gb"]]
  : concurrent
  ? [50700534758, "df626bb7fd3c5f6ab424579d335cbb7768db55fd", "concurrent", ["near10gb"]]
  : followup
  ? [50699887789, "9f37b7a9fb5e5cafec4d75f99ed480ba1be649a4", "near", ["near10gb"]]
  : [50699252099, "465cec82c4745e366c703e903133ce3823f6febe", "scale", ["5gb", "near10gb"]];
const base = "2026-12-21-linux-mkv-" + suffix;
const url = name => new URL("../evidence/" + base + name, import.meta.url);
const digest = b => createHash("sha256").update(b).digest("hex");
const MiB = 1048576;
assert.ok(process.argv.length === (followup ? 4 : 3) && ["--collect", "--check"].includes(process.argv[2]));
const collect = process.argv[2] === "--collect";
async function github(endpoint) {
  assert.ok(collect);
  return (await promisify(execFile)("gh", ["api", "repos/tanishqbaweja/fileconverter/actions/" + endpoint],
    { windowsHide: true, encoding: "buffer", timeout: 90000, maxBuffer: 20 * MiB })).stdout;
}
const input = [];
if (collect) {
  const [jobs, artifacts] = await Promise.all(["jobs", "artifacts"].map(async f =>
    JSON.parse(await github("runs/" + run + "/" + f))[f]));
  for (const size of sizes) {
    const job = jobs.find(j => j.name === "pilot (" + size + ")");
    assert.ok(job && job.head_sha === head && job.status === "completed");
    assert.equal(job.steps.find(s => s.name === "Remove owned runtime").conclusion, "success");
    const artifact = artifacts.find(a => a.name === "linux-mkv-native-" + size);
    assert.ok(artifact && !artifact.expired && artifact.workflow_run.head_sha === head);
    const zip = await github("artifacts/" + artifact.id + "/zip");
    assert.equal("sha256:" + digest(zip), artifact.digest);
    assert.equal(zip.length, artifact.size_in_bytes);
    const measurements = "linux-mkv-native.json.gz", summary = "linux-mkv-report.json";
    const members = unzipSync(zip, { filter(x) {
      assert.ok([summary, measurements].includes(x.name));
      assert.ok(x.originalSize > 0 && x.originalSize <= (x.name === summary ? 128 * 1024 : 16 * MiB));
      return true;
    } });
    assert.deepEqual(Object.keys(members).sort(), [measurements, summary]);
    const report = Buffer.from(members[summary]), packed = Buffer.from(members[measurements]);
    const receipt = { size, job: job.id, conclusion: job.conclusion, artifact: artifact.id,
      archiveSha256: digest(zip), reportSha256: digest(report), nativeSha256: digest(packed) };
    input.push({ receipt, report, packed });
  }
} else {
  const checkpoint = JSON.parse(await readFile(url(".json")));
  assert.equal(checkpoint.head, head);
  assert.equal(checkpoint.run, run);
  for (const receipt of checkpoint.receipts) {
    assert.ok(["5gb", "near10gb"].includes(receipt.size));
    input.push({ receipt, report: await readFile(url("-" + receipt.size + ".json")),
      packed: await readFile(url("-" + receipt.size + "-native.json.gz")) });
  }
}
const rows = [];
function cleanupByBirth(samples, report) {
  const snapshot = w => {
    const row = samples.find(s => s.timestamp >= w.firstTimestamp && s.timestamp <= w.lastTimestamp &&
      s.privateBytes === w.privateBytes);
    assert.ok(row, "Missing actual median observation");
    return new Map(row.processes.map(p => [p.pid + ":" + p.startTicks, p.privateBytes]));
  };
  const loaded = snapshot(report.loaded), after = snapshot(report.after);
  const root = report.birth.pid + ":" + report.birth.startTicks;
  const entries = [...new Set([...loaded.keys(), ...after.keys()])].map(birth => ({
    birth, role: birth === root ? "browser" : "unclassified child",
    loadedMiB: (loaded.get(birth) ?? 0) / MiB, afterMiB: (after.get(birth) ?? 0) / MiB,
    deltaMiB: ((after.get(birth) ?? 0) - (loaded.get(birth) ?? 0)) / MiB,
  })).sort((a,b) => b.deltaMiB - a.deltaMiB);
  assert.equal(entries.reduce((n, p) => n + p.deltaMiB, 0), report.cleanupAboveLoadedMiB);
  return entries;
}
for (const { receipt, report, packed } of input) {
  const { size } = receipt;
  assert.equal(digest(report), receipt.reportSha256);
  assert.equal(digest(packed), receipt.nativeSha256);
  const r = JSON.parse(report);
  assert.equal(r.nativeSha256, receipt.nativeSha256);
  assert.ok(r.syntheticOnly && r.privateResidentOnly && !r.windowsAcceptance && !r.release && !r.gpuRequested);
  const expected = await linuxScalePlan(size);
  if (seekAware) {
    assert.equal(r.validatorHead, "7e3781e3ca8a9f5cc6ba14e05cc5fd12498bbaa9");
    assert.ok(r.freeBytes >= expected.requiredDiskBytes && r.availablePhysicalKiB >= 2097152);
  }
  assert.deepEqual(r.scale, expected);
  assert.ok(r.ownedScratchRemoved);
  assert.equal(r.denied, 0);
  const samples = JSON.parse(gunzipSync(packed, { maxOutputLength: 96 * MiB }));
  assert.equal(samples.length, r.samples);
  assert.equal(samples.filter(s => s.sampleError).length, r.missing);
  for (const [i, row] of samples.entries()) {
    assert.equal(row.sequence, i + 1);
    if (row.failedAttempt) {
      const first = row.failedAttempt;
      assert.ok(followup && !row.sampleError && !row.failedRetry);
      assert.equal(first.sequence, row.sequence);
      assert.deepEqual([first.processes, first.privateBytes, first.rssBytes], [null, null, null]);
      assert.match(first.sampleError, /^(?:second census: Tree changed|owned \d+:\d+: (?:ENOENT|ESRCH))$/);
      assert.equal(row.totalReadMs, row.elapsedMs + row.nativeElapsedMs - first.elapsedMs);
      assert.ok(row.totalReadMs >= 0 && row.totalReadMs < 100);
    }
    if (row.sampleError) {
      assert.deepEqual([row.privateBytes, row.rssBytes, row.processes], [null, null, null]);
      continue;
    }
    assert.ok(row.processes.some(p => p.pid === r.birth.pid && p.startTicks === r.birth.startTicks));
    assert.equal(row.swapBytes, 0);
    for (const k of ["privateBytes", "rssBytes"])
      assert.equal(row[k], row.processes.reduce((sum, p) => sum + p[k], 0));
  }
  const active = samples.filter(s => s.elapsedMs >= r.start && s.elapsedMs <= r.end);
  const retries = active.filter(s => s.failedAttempt);
  const durations = active.map(s => s.totalReadMs ?? s.nativeElapsedMs).sort((a,b) => a - b);
  if (followup) {
    assert.equal(samples.filter(s => s.failedAttempt).length, r.recoveredReads);
    if (r.pilotPassed) {
      assert.equal(r.activeRetries, retries.length);
      assert.ok(!samples.some(s => s.failedAttempt?.elapsedMs >= r.start &&
        s.failedAttempt.elapsedMs <= r.end && s.elapsedMs > r.end));
    }
  }
  const valid = active.filter(s => !s.sampleError);
  const peak = valid.length ? Math.max(...valid.map(s => s.privateBytes)) : null;
  const peakMiB = peak === null ? null : (peak - r.blank.privateBytes) / MiB;
  if (r.pilotPassed || r.completeByteMatch) {
    if (r.pilotPassed) {
      assert.equal(receipt.conclusion, "success");
      assert.deepEqual(r.failures, []);
      assert.ok(r.cleanupAboveLoadedMiB <= 96);
    } else {
      assert.ok(seekAware && r.cleanupAboveLoadedMiB > 96);
      assert.equal(receipt.conclusion, "failure");
      assert.equal(r.failures.length, 1);
      assert.match(r.failures[0], /assert.ok\(report.cleanupAboveLoadedMiB <= 96\)/);
    }
    assert.ok(r.outputRemoved && r.completeByteMatch && r.serverClosed && r.profileRemoved && r.ownedBrowserClosed);
    assert.equal(r.sourceSha256, expected.sourceSha256);
    assert.equal(r.outputSha256, expected.outputSha256);
    verifyScaleSave(expected, r);
    assert.equal(r.metrics.outputBytes, expected.outputBytes);
    assert.equal(r.metrics.peakPendingOperations, 1);
    for (const k of ["peakQueuedBytes", "maxReadChunkBytes", "maxWriteChunkBytes"])
      assert.ok(r.metrics[k] > 0 && r.metrics[k] <= MiB);
    assert.ok(r.blank.stable && r.loaded.stable && r.after.stable);
    assert.equal(r.activeSamples, active.length);
    assert.ok(r.metrics.mkvOutputTransfer.pipeline.submitted > 1);
    assert.equal(r.metrics.mkvOutputTransfer.pipeline.completed, r.metrics.mkvOutputTransfer.pipeline.submitted);
    assert.equal(r.metrics.mkvOutputTransfer.pipeline.completedBytes, r.metrics.outputBytes);
    assert.equal(r.metrics.pendingOperations, 0);
    assert.equal(r.metrics.queuedBytes, 0);
    assert.deepEqual(r.memory, summarizeProtectedWindow(samples, {start: r.start, end: r.end}, r.blank.privateBytes));
    assert.equal(r.memory.unavailableSamples, 0);
    assert.equal(peakMiB, r.memory.incrementalPrivateMiB);
    assert.equal(r.cleanupAboveLoadedMiB, (r.after.privateBytes - r.loaded.privateBytes) / MiB);
    if (seekAware) {
      const deltas = cleanupByBirth(samples, r);
      assert.equal(deltas[0].role, "browser");
      assert.deepEqual(deltas.slice(0, 2).map(p => p.deltaMiB), [61.15234375, 55.65625]);
      assert.equal(retries.length, 0);
      assert.equal(r.activeRetries, 0);
    }
  } else {
    assert.ok(r.failures.length);
    assert.equal(receipt.conclusion, "failure");
  }
  const m = r.metrics;
  rows.push({ size, passed: r.pilotPassed, freeGiB: r.freeBytes / 1024 ** 3,
    sourceVerified: r.sourceSha256 === expected.sourceSha256, sourceBytes: expected.sourceBytes,
    matchedOutputBytes: r.completeByteMatch ? m.outputBytes : null,
    elapsedMs: r.completeByteMatch ? m.elapsedMs : null, peakMiB,
    rssPeakMiB: valid.length ? Math.max(...valid.map(s => s.rssBytes)) / MiB : null,
    cleanupMiB: r.cleanupAboveLoadedMiB ?? null, active: active.length, missing: active.length - valid.length,
    allSamples: samples.length, allMissing: r.missing, maxQueued: m?.peakQueuedBytes ?? null,
    wasm: m?.peakWasmMemoryBytes ?? null, removed: r.ownedScratchRemoved,
    ...(followup ? { activeRetries: retries.length, totalRetries: r.recoveredReads } : {}),
    ...(concurrent ? { medianReadMs: durations[Math.floor(durations.length / 2)] ?? null,
      p95ReadMs: durations[Math.floor(durations.length * 0.95)] ?? null } : {}) });
}
assert.deepEqual(rows.map(r => r.size), sizes);
const record = { head, run, windowsAcceptance: false, publicAcceptance: false,
  scope: "One private Linux CPU diagnostic per size, not Windows commit, public acceptance, or repeated testing. Only completed files with full hashes get a time.",
  receipts: input.map(i => i.receipt), rows };
const columns = Object.keys(rows[0]);
const csv = [columns.join(","), ...rows.map(row => columns.map(k => row[k]).join(","))].join("\n") + "\n";
const fmt = n => n === null ? "—" : n.toFixed(2);
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Linux CPU MKV scale</title>
<style>body{margin:6% auto;max-width:990px;padding:0 20px;color:#173753;font:16px/1.5 system-ui}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}td,th{text-align:right;border-bottom:1px solid #b8d1d9;padding:10px}meter{min-width:110px}a{color:#156865}</style>
<h1>MKV to MP4 · Linux diagnostic</h1>
<p>HEVC and AAC stream copy, not re-encoding. <a href="https://github.com/tanishqbaweja/fileconverter/actions/runs/${run}">CPU job records</a>.</p>
<p>${record.scope}</p>
<table><caption>Full process tree · private resident MiB above blank (limit 250)</caption>
<tr><th>Target</th><th>Result</th><th>Matched output B</th><th>Worker s</th><th>MiB above blank</th><th>Missing / active</th><th>Cleanup Δ MiB</th></tr>
${rows.map(r => `<tr><td><a href="${base}-${r.size}.json">${r.size}</a></td><td>${r.passed ? "Passed" : "Held"}</td><td>${r.matchedOutputBytes ?? "—"}</td><td>${fmt(r.elapsedMs && r.elapsedMs / 1000)}</td><td>${fmt(r.peakMiB)} ${r.peakMiB === null ? "" : '<meter min="0" max="250" value="' + r.peakMiB + '"></meter>'}</td><td>${r.missing} / ${r.active}</td><td>${fmt(r.cleanupMiB)}</td></tr>`).join("")}
</table><p>Cleanup is relative to loaded idle. Unknown readings are not zeros. The size labels are targets, not evidence of a completed save.
Full-file hashes must match the independently decoded reference media. No user files or video outputs are in the reports.</p>
${followup ? '<p>One immediate full remeasurement allowed for transient process exits or membership changes. Recovered ticks: ' +
  rows[0].activeRetries + ' during the job, ' + rows[0].totalRetries +
  ' overall. Each original failed reading remains null in the native receipt. <a href="2026-12-21-linux-mkv-scale.html">Previous attempt and 5 GB result</a>.</p>' : ''}${concurrent ? '<p>Concurrent process reads. See also the <a href="2026-12-21-linux-mkv-near.html">serial retry</a>. No Windows baseline or memory sample is reused.</p>' : ''}<p><a href="${base}.csv">Numbers</a> · <a href="${base}.json">Provenance</a></p></html>\n`;
if (collect) for (const { receipt, report, packed } of input) {
  await writeFile(url("-" + receipt.size + ".json"), report, { flag: "wx" });
  await writeFile(url("-" + receipt.size + "-native.json.gz"), packed, { flag: "wx" });
}
for (const [ext, body] of Object.entries({ json: JSON.stringify(record, null, 2) + "\n", csv, html })) {
  if (collect) await writeFile(url("." + ext), body, { flag: "wx" });
  else assert.equal(await readFile(url("." + ext), "utf8"), body);
}
console.log(JSON.stringify(rows));
