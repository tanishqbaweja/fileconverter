// Recompute full-tree peaks from the captured journals, including failed
// jobs. Do not substitute a partial output's byte count or time for a save.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { headerProtectedReference, readHeaderProtectedReference } from "./lib/mkv-header-protected-reference.mjs";
import { assertMkvRecoveryPage, readPipelineMkvRecovery } from "./lib/mkv-current-production-recovery.mjs";
import { mkvProtectedCopy } from "./lib/mkv-protected-copy-contract.mjs";

const root = path.resolve(import.meta.dirname, "..");
const read = file => readFile(path.join(root, file));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const MiB = 1048576;
const file = process.argv[2];
assert.match(file, /^evidence\/\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-mkv-pipeline-original-(?:ab|repeats)\.json$/);
const report = JSON.parse(await read(file));
assert.deepEqual(report.originalBefore, { bytes: mkvProtectedCopy.bytes, sha256: mkvProtectedCopy.sha256 });
assert.deepEqual(report.originalAfter, report.originalBefore);
for (const flag of ["headed", "browserServicesDisabled", "productionFilesReplaced", "nativeConversionUsed", "publicAcceptance"])
  assert.equal(report[flag], false);
assert.ok(report.toolDownloadRemoved && report.originalMediaSelected);
assert.equal(report.peakLimitMiB, 250);
assert.equal(report.cleanupLimitMiB, 96);
const reference = readHeaderProtectedReference(await read(headerProtectedReference.file), report.candidateBuild);
const { file: small, sha256 } = report.productionDirectRecoveryReference;
assert.match(small, /^evidence\/[0-9TZ-]+-mkv-pipeline-small\.json$/);
const recovery = readPipelineMkvRecovery(await read(small), report.candidateBuild, report.sourcePins,
  { file: small, sha256 }, report.arms[0].browser);
assert.deepEqual(report.productionDirectRecoveryReference, recovery);
const jobs = [];
for (const [index, arm] of report.arms.entries()) {
  const session = index + 1;
  assert.ok(arm.ownedRuntimeRemoved && arm.serverCleanup.ownedRootAbsent);
  assert.ok(arm.browserCleanup.status === "owned-observed-pids-absent" || arm.birthCleanup?.allObservedBirthsAbsent);
  assert.deepEqual(arm.browser, recovery.browserPin);
  assert.deepEqual(arm.forbiddenRequests, []);
  assert.equal(arm.staticPackage.browserResponseBodiesOverridden, 0);
  assert.equal(arm.releaseWorker.sha256, recovery.workerSha256);
  assert.equal(arm.mediaInspection.sha256, recovery.inspector.sha256);
  assertMkvRecoveryPage(arm.productionPageBinding, recovery);
  assert.ok(arm.blank.stable && arm.loaded.stable);
  assert.equal(arm.archive.file, file.replace(/\.json$/, `-production-direct-session${session}-native.json.gz`));
  const packed = await read(arm.archive.file);
  assert.equal(sha(packed), arm.archive.sha256);
  const raw = gunzipSync(packed, { maxOutputLength: 32 * MiB });
  assert.equal(sha(raw), arm.archive.decodedSha256);
  const samples = JSON.parse(raw);
  for (const row of samples) if (row.privateBytes !== null)
    assert.equal(row.privateBytes, row.processes.reduce((sum, p) => sum + p.privateBytes, 0));
  for (const [number, job] of arm.cases.entries()) {
    assert.ok(job.selection.completeOriginalSelected && !job.selection.sourceCopyCreated);
    const { start, end } = job.conversionWindow;
    const active = samples.filter(s => start <= Date.parse(s.timestamp) && Date.parse(s.timestamp) <= end);
    const valid = active.filter(s => s.privateBytes !== null);
    assert.ok(valid.length);
    const peak = Math.max(...valid.map(s => s.privateBytes));
    const delta = (peak - arm.blank.privateBytes) / MiB;
    const complete = job.state === "complete";
    if (complete) {
      assert.equal(job.metrics.outputBytes, reference.outputBytes);
      assert.equal(job.validation.outputSha256, reference.outputSha256);
      assert.ok(job.validation.candidateGate.passed && job.outputRemoved);
      assert.equal(job.validation.serializedTimeline.tracks[1].edits[0].mediaTimeTicks, "5058");
      assert.ok(job.metrics.peakQueuedBytes <= MiB && job.metrics.peakPendingOperations === 1);
      assert.deepEqual([job.metrics.pendingOperations, job.metrics.queuedBytes], [0, 0]);
      assert.equal(job.memory.incrementalPrivateMiB, delta);
      assert.equal(job.cleanupAboveIdleMiB, (job.cleanupStable.privateBytes - arm.loaded.privateBytes) / MiB);
      if (arm.schedule === "pipeline") {
        const p = job.metrics.mkvOutputTransfer.pipeline;
        assert.equal(p.submitted, p.completed);
        assert.equal(p.completedBytes, job.metrics.mkvOutputTransfer.copiedBytes);
        assert.ok(p.completedBytes >= job.metrics.outputBytes && p.readsDuringWrite > 0);
      }
    }
    jobs.push({ session, job: number + 1, schedule: arm.schedule, complete, delta,
      loaded: (arm.loaded.privateBytes - arm.blank.privateBytes) / MiB, conversion: (peak - arm.loaded.privateBytes) / MiB,
      seconds: complete ? job.metrics.elapsedMs / 1000 : null, output: complete ? reference.outputBytes : null,
      valid: valid.length, missing: active.length - valid.length, cleanup: job.cleanupAboveIdleMiB ?? null,
      memoryPassed: complete && delta <= 250 && Number.isFinite(job.cleanupAboveIdleMiB) && job.cleanupAboveIdleMiB <= 96 });
  }
}
assert.ok(jobs.length > 0 && jobs.length <= 4);
const passed = report.status === "passed-pipeline-original-repeats-not-public-acceptance";
if (passed) {
  assert.deepEqual(report.arms.map(a => a.cases.length), [3, 1]);
  assert.ok(jobs.every(j => j.schedule === "pipeline" && j.complete && j.memoryPassed));
  for (const arm of report.arms) {
    assert.equal(arm.mediaInspection.created, arm.cases.length);
    assert.equal(arm.mediaInspection.closed, arm.mediaInspection.created);
  }
} else assert.equal(report.status, "failed-not-acceptance");
const fmt = n => n === null ? "unavailable" : typeof n === "number" && !Number.isInteger(n) ? n.toFixed(3) : String(n);
// Preserve existing renderings when no completed save failed a memory
// check. A completed file is not sufficient evidence that memory passed.
const separateGates = jobs.some(j => j.complete && !j.memoryPassed);
const keys = ["Session", "Job", "Writer", "Saved", "Delta MiB", "Loaded over blank MiB", "Peak over loaded MiB",
  "Seconds", "Output bytes", "Valid", "Unavailable", "Cleanup over loaded MiB"];
if (separateGates) keys.push("Both memory gates passed");
const values = jobs.map(j => Object.values(j).slice(0, keys.length).map(fmt));
for (const row of values) assert.ok(row.every(v => /^[a-z0-9.-]+$/.test(v)));
const csv = [keys, ...values].map(r => r.join(",")).join("\n") + "\n";
const bars = jobs.map((j, i) => {
  const x = 60 + i * 145, h = Math.max(0, j.delta) * 0.6;
  return `<rect x="${x}" y="${235-h}" width="80" height="${h}" fill="${j.memoryPassed ? "#156285" : "#b34223"}"/>
<text x="${x}" y="${225-h}">${fmt(j.delta)}</text><text x="${x}" y="252">S${j.session} · J${j.job}</text>`;
}).join("");
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Full MKV writer check</title>
<style>body{font:16px system-ui;max-width:1100px;margin:auto;padding:16px;color:#182736}svg{max-width:700px;width:100%}td,th{padding:6px;border-bottom:1px solid #ccc;text-align:right}code{overflow-wrap:anywhere}div{overflow-x:auto}</style>
<h1>MKV → MP4 · ${passed ? "3 + 1 full saves passed" : "Gate failed"}</h1>
<p>Headless Chrome. Complete original ${report.originalBefore.bytes} bytes, stream copy, not re-encoding. No speedup, larger-file or release claim.</p>
<svg viewBox="0 0 670 270" role="img" aria-label="Peak private MiB over the stable blank, all Chromium processes">
<text x="20" y="20">Whole Chrome tree over blank · MiB</text><path d="M20 85H650" stroke="#b34223" stroke-dasharray="4 4"/><text x="580" y="75">250 MiB</text>${bars}</svg>
<div><table><tr>${keys.map(k => "<th>"+k+"</th>").join("")}</tr>
${values.map(row => "<tr>"+row.map(v => "<td>"+v+"</td>").join("")+"</tr>").join("")}</table></div>
<p>Delta is the peak during each conversion minus the session's original stable blank. Cleanup uses the original loaded idle${separateGates ? "; the limit is 96 MiB. Red indicates a failed or incomplete memory check" : ""}. Missing samples are excluded. Unfinished jobs are not timed as saves.</p>
<p>Completed files must match every byte of the previously decoded output: <code>${reference.outputSha256}</code>. No new full decode claimed. All owned runtime directories removed.</p></html>\n`;
for (const [ext, data] of Object.entries({ csv, html })) {
  const name = file.replace(/\.json$/, "." + ext);
  try { await writeFile(path.join(root, name), data, { flag: "wx" }); }
  catch (error) { if (error.code !== "EEXIST") throw error; assert.equal((await read(name)).toString(), data); }
}
console.log(JSON.stringify(jobs));
