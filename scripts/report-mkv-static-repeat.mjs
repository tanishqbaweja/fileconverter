// Offline replay of compact Chromium samples; never opens media.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { assertMkvRecoveryPage, assertTransferredWriter, replayMkvProductionRecovery } from "./lib/mkv-current-production-recovery.mjs";
import { requireTransferredOriginal } from "./lib/mkv-transfer-original.mjs";
import { largeScalingReference, readLargeScalingReference } from "./lib/mkv-large-scaling-reference.mjs";
import { mkvStaticSmallReference, readMkvStaticSmallReference } from "./lib/mkv-static-small-reference.mjs";
import { burstRoleLimits } from "./lib/chromium-burst-role-witness.mjs";
import { replayChromiumBurstRoles, sameChromiumBirth } from "./lib/replay-chromium-burst-role.mjs";
import { summarizeStaticBudgetFailure } from "./lib/mkv-large-scaling-repeat-report.mjs";
import { requirePipelineOriginal } from "./lib/mkv-pipeline-original.mjs";
import { pipeline5Gb, requirePipeline5Gb } from "./lib/mkv-pipeline-5gb.mjs";
import { near10GbContentReference, readNear10GbContentReference } from "./lib/mkv-near10gb-content-reference.mjs";
import { formatPipelineSizes, sessionDiagnostics, summarizePipelineSizes } from "./lib/mkv-pipeline-comparison.mjs";

const root = path.resolve(import.meta.dirname, ".."), mib = 1048576, file = process.argv[2];
assert.equal(process.argv.length, 3);
assert.match(file, /^evidence\/\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-mkv-(?:hevc-header-core-production-static-scale-5gb|pipeline-scale-near10gb)-repeats\.json$/);
const near = file.endsWith("-mkv-pipeline-scale-near10gb-repeats.json");
const sha = b => createHash("sha256").update(b).digest("hex"), fmt = n => n == null ? "unavailable" : n.toFixed(3);
const bytes = await readFile(path.join(root, file)), report = JSON.parse(bytes);
const passed = report.status === (near ? "passed-pipeline-near10gb-repeats-not-public-acceptance" : "passed-production-static-5gb-repeats-not-public-acceptance");
assert.ok(passed || report.status === "failed-not-acceptance");
assert.equal(report.staticDelivery.responseBodiesOverridden, false);
assert.equal(report.peakLimitMiB, 250); assert.equal(report.cleanupLimitMiB, 96);
for (const key of ["headed", "browserServicesDisabled", "nativeConversionUsed", "productionFilesReplaced", "publicAcceptance", "speedGainProven"])
  assert.equal(report[key], false);
assert.deepEqual(report.originalBefore, report.originalAfter);
const read = relative => readFile(path.join(root, relative));
const expected = near ? readNear10GbContentReference(await read(near10GbContentReference.file), report.candidateBuild)
  : readLargeScalingReference(await read(largeScalingReference.file), report.candidateBuild);
assert.deepEqual(report.productionDirectScaleContentReference, expected);
assert.equal(report.fixture.sha256, expected.sourceSha256);
assert.equal(report.fixture.bytes, expected.sourceBytes);
const recovery = await replayMkvProductionRecovery(report, read);
assert.deepEqual(report.productionDirectRecoveryReference, recovery);
const pipeline = recovery.pipelineChecked === true;
const transferred = Boolean(recovery.fileWorker);
if (near) {
  assert.ok(pipeline && report.fixtureRuntimeRemoved);
  assert.deepEqual(report.pipeline5GbReference, pipeline5Gb);
  assert.equal(report.sourcePins[pipeline5Gb.file], pipeline5Gb.sha256);
  assert.deepEqual(report.pipelineOriginalReference, await requirePipeline5Gb(read, report));
} else if (pipeline) {
  const original = report.pipelineOriginalReference;
  assert.equal(report.sourcePins[original.file], original.sha256);
  if (transferred) assert.deepEqual(original, await requireTransferredOriginal(report,
    report.sourcePins["workers/mkv-minimum-read.ts"] ? original : undefined));
  else assert.deepEqual(await requirePipelineOriginal(original.file, original.sha256), recovery);
  assert.ok(report.fixtureRuntimeRemoved);
}
const served = recovery.page ? recovery : readMkvStaticSmallReference(await read(mkvStaticSmallReference.file), report.candidateBuild, recovery.workerSha256);
assert.deepEqual(report.servedSmallRecoveryReference, served);
if (passed) {
  assert.deepEqual(report.arms.map(a => a.cases.length), [3, 1]);
  assert.notDeepEqual(report.arms[0].identity, report.arms[1].identity);
  assert.ok(report.fixtureRuntimeRemoved);
  assert.deepEqual(report.failures, []);
}
const data = [], peakRoles = [], edgeFailures = [];
assert.ok([undefined, "chrome", "edge", "brave"].includes(report.browserId));
const browserLabel = report.browserId === "edge" ? "Edge" : report.browserId === "brave" ? "Brave" : "Chrome";
for (const [i, a] of report.arms.entries()) {
  assert.equal(a.staticPackage.browserResponseBodiesOverridden, 0);
  assert.equal(a.releaseWorker.sha256, recovery.workerSha256);
  if (recovery.page) assertMkvRecoveryPage(a.productionPageBinding, recovery);
  if (transferred) {
    assert.deepEqual(a.fileWorker, recovery.fileWorker);
    if (passed || a.status !== "failed-not-acceptance") assertTransferredWriter(a, recovery.fileWorker);
  }
  if (pipeline) {
    assert.equal(a.mediaInspection.sha256, recovery.inspector.sha256);
    assert.deepEqual(a.forbiddenRequests, []);
    assert.ok(a.ownedRuntimeRemoved && a.serverCleanup.ownedRootAbsent);
    assert.ok(a.blank.stable && a.loaded.stable);
  }
  if (passed) {
    assert.deepEqual(a.failures, []); assert.deepEqual(a.forbiddenRequests, []);
    assert.ok(a.ownedRuntimeRemoved && a.serverCleanup.ownedRootAbsent);
    assert.ok(a.browserCleanup.status === "owned-observed-pids-absent" || a.birthCleanup?.allObservedBirthsAbsent);
    assert.deepEqual(a.engineResponses, { module: a.cases.length, wasm: a.cases.length });
    assert.deepEqual(a.directEngineRequests, a.engineResponses);
  }
  assert.equal(a.archive.file, file.replace(/\.json$/, `-production-direct-session${i + 1}-native.json.gz`));
  const packed = await readFile(path.join(root, a.archive.file));
  if (browserLabel !== "Chrome") assert.equal(packed.length, a.archive.bytes);
  assert.equal(sha(packed), a.archive.sha256);
  const raw = gunzipSync(packed, { maxOutputLength: 32 * mib });
  assert.equal(sha(raw), a.archive.decodedSha256);
  const rows = JSON.parse(raw);
  if (browserLabel === "Edge" || transferred) {
    const failure = summarizeStaticBudgetFailure(a, rows);
    if (failure) edgeFailures.push({ session: i + 1, ...failure });
  }
  if (a.burstRoleWitness) {
    assert.equal(a.burstRoleWitness.limits.minimumBytes, burstRoleLimits.minimumBytes);
    assert.equal(a.burstRoleWitness.blank.timestamp, a.blank.lastTimestamp);
    const classified = replayChromiumBurstRoles(a.burstRoleWitness, rows);
    const peak = rows.find(s => s.sequence === a.memory?.peak.sequence);
    assert.deepEqual(peak, a.memory?.peak);
    peakRoles.push({ session: i + 1, matches: (peak?.processes ?? []).flatMap(process => {
      const classifier = classified.find(p => sameChromiumBirth(p, process));
      return classifier ? [{ pid: process.pid, role: classifier.role, privateMiB: process.privateBytes / mib }] : [];
    }) });
  }
  for (const [j, c] of a.cases.entries()) {
    const w = c.conversionWindow;
    const active = w ? rows.filter(s => Date.parse(s.timestamp) >= w.start && Date.parse(s.timestamp) <= w.end) : [];
    const valid = active.filter(s => s.privateBytes !== null && Array.isArray(s.processes));
    for (const s of valid) assert.equal(s.processes.reduce((n, p) => n + p.privateBytes, 0), s.privateBytes);
    const delta = valid.length ? (Math.max(...valid.map(s => s.privateBytes)) - a.blank.privateBytes) / mib : null;
    if (c.memory) assert.equal(delta, c.memory.incrementalPrivateMiB);
    const terminal = c.state ?? (j === a.cases.length - 1 ? a.preCleanupJob?.state : null) ?? "unverified";
    assert.ok(["complete", "cancelled", "error", "unverified"].includes(terminal));
    if (c.outputRemoved && c.validation?.candidateGate?.passed) {
      assert.equal(terminal, "complete");
      assert.equal(c.metrics.outputBytes, expected.outputBytes);
      assert.equal(c.validation.outputSha256, expected.outputSha256);
      assert.equal(c.validation.fullDecodedContentInheritedThroughWholeOutputIdentity, true);
      assert.equal(c.metrics.peakPendingOperations, 1); assert.equal(c.metrics.pendingOperations, 0);
      if (pipeline) {
        assert.equal(c.destination.pipeline, true);
        assert.equal(c.metrics.queuedBytes, 0);
        assert.ok(c.metrics.peakQueuedBytes <= mib && c.metrics.maxWriteChunkBytes <= mib);
        const { copiedBytes, pipeline: p } = c.metrics.mkvOutputTransfer;
        assert.ok(p.readsDuringWrite > 0 && p.completedBytes >= c.metrics.outputBytes);
        assert.equal(p.completedBytes, copiedBytes);
        assert.equal(p.completed, p.submitted);
        if (c.cleanupStable) assert.equal(c.cleanupAboveIdleMiB, (c.cleanupStable.privateBytes - a.loaded.privateBytes) / mib);
      }
    }
    if (passed) {
      assert.equal(terminal, "complete"); assert.ok(c.outputRemoved && c.validation?.candidateGate?.passed);
      assert.ok(valid.length > 0 && delta <= 250);
      if (transferred) {
        assert.equal(active.length, valid.length);
        assert.equal(c.memory.unavailableSamples, 0);
        assert.equal(c.memory.validSamples, active.length);
        assert.ok(c.metrics.maxReadChunkBytes > 0 && c.metrics.maxReadChunkBytes <= 262144);
      }
      assert.equal(c.cleanupAboveIdleMiB, (c.cleanupStable.privateBytes - a.loaded.privateBytes) / mib);
      assert.ok(c.cleanupAboveIdleMiB <= 96);
    }
    data.push({ session: i + 1, job: j + 1, terminal, delta, valid: valid.length, missing: active.length - valid.length,
      ...(pipeline ? { cleanup: c.cleanupAboveIdleMiB ?? null } : {}),
      seconds: c.metrics ? c.metrics.elapsedMs / 1000 : null, bytes: c.outputRemoved ? c.metrics.outputBytes : null, completeVerified: Boolean(c.outputRemoved && c.validation?.candidateGate?.passed) });
  }
}
const title = ["Session", "Job", "Terminal", "Peak MiB", "Valid samples", "Unavailable samples", "Conversion seconds", "Verified output bytes", "Validated"];
const rows = data.map(d => [d.session, d.job, d.terminal, fmt(d.delta), d.valid, d.missing, fmt(d.seconds), d.bytes ?? "unavailable", d.completeVerified]);
if (pipeline) {
  title.push("Cleanup over loaded idle MiB (limit 96)");
  rows.forEach((row, i) => row.push(fmt(data[i].cleanup)));
}
const csv = [title, ...rows].map(r => r.join(",")).join("\n") + "\n";
const upper = Math.max(275, ...data.map(d => d.delta ?? 0)), x = n => 84 + 475 * Math.max(0, n) / upper;
const chart = `<svg viewBox="0 0 640 ${58 + rows.length * 27}" role="img" aria-label="Peak complete ${browserLabel} private memory above the blank baseline per attempted job">
<title>Peak complete ${browserLabel} private memory above blank per job</title>
<line x1="${x(250)}" y1="22" x2="${x(250)}" y2="${40 + rows.length * 27}" stroke="#8a2433" stroke-dasharray="5 4"/><text x="${x(250) - 45}" y="16">250 MiB limit</text>
${data.map((d, i) => `<text x="6" y="${43 + i * 27}">S${d.session} J${d.job}</text>${d.delta === null ? "" : `<rect x="84" y="${30 + i * 27}" width="${x(d.delta) - 84}" height="15" fill="${d.delta > 250 ? "#a32e3e" : "#1c5b97"}"/>`}<text x="${x(d.delta ?? 0) + 6}" y="${43 + i * 27}">${fmt(d.delta)}</text>`).join("\n")}</svg>`;
const rolesHtml = peakRoles.map(s => `<p>Session ${s.session} early role matches at its native peak (diagnostic only): ${s.matches.map(m => `${m.role}, PID ${m.pid}, ${fmt(m.privateMiB)} MiB`).join("; ") || "none"}. All processes still count.</p>\n`).join("");
const roleLabel = value => /^[a-zA-Z0-9_.-]{1,256}$/.test(value ?? "") ? value : "unavailable";
const edgeFailureHtml = edgeFailures.map(s => `<p>Session ${s.session}: first sampled over-limit point at ${fmt(s.firstOverLimitSeconds)} s, peak ${fmt(s.wholeTreePeakMiB)} MiB at ${fmt(s.wholeTreePeakSeconds)} s from conversion start. A later role census matched these same native births at the peak: ${s.roles.map(row => `${roleLabel(row.utilitySubtype ?? row.role)} (${fmt(row.privateMiBAtOverallPeak)} MiB)`).join("; ") || "none"}. This identifies processes, not what triggered them. All processes still count.</p>\n`).join("");
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Served static MKV repeat gate</title>
<style>body{font:16px system-ui;max-width:68rem;margin:2rem auto;padding:0 1rem}svg{width:min(100%,42rem)}th,td{padding:.4rem;text-align:left;border-bottom:1px solid #ccd}section{overflow-x:auto}code{overflow-wrap:anywhere}</style>
<h1>Served static MKV repeat gate</h1><p>${report.status}. Measurements use the original stable blank for each session. Jobs without a complete validated output do not count.</p>${chart}
<section><table><thead><tr>${title.map(t => `<th scope="col">${t}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></section>
${rolesHtml}${edgeFailureHtml}<p>No substituted responses or public release acceptance. Archived report SHA-256: <code>${sha(bytes)}</code>.</p></html>\n`;
const outputs = { ".csv": csv, ".html": html };
if (transferred && !near) {
  const sessions = await sessionDiagnostics(read, [report]);
  const details = sessions.map((s, index) => {
    const p = s.largestAtPeak;
    const arm = report.arms[index];
    assert.deepEqual(arm.fileWorker, recovery.fileWorker);
    assert.equal(arm.fileWorkerBinding.sha256, recovery.fileWorker.sha256);
    assert.equal(arm.fileWorkerBinding.bytes, recovery.fileWorker.bytes);
    assert.equal(arm.fileWorkerEvents.created, arm.fileWorkerEvents.closed);
    assert.ok(arm.browserCleanup.status === "owned-observed-pids-absent" || arm.birthCleanup?.allObservedBirthsAbsent);
    return `<p>Session ${s.session}: ${s.activeOverLimitSamples} active readings exceeded 250 MiB.
      At the highest observed point, the largest process was ${roleLabel(p.role)} (PID ${p.pid},
      ${fmt(p.privateMiB)} MiB, created ${fmt(p.browserAgeAtBirthMs / 1000)} seconds after browser startup).
      No process was excluded. File workers closed: ${arm.fileWorkerEvents.closed} of ${arm.fileWorkerEvents.created}.</p>`;
  }).join("");
  outputs["-sessions.json"] = JSON.stringify({ file, sha256: sha(bytes), sessions }, null, 2) + "\n";
  outputs[".html"] = html.replace("<h1>Served static MKV repeat gate</h1>",
    `<h1>5.35 GB MKV → MP4 · transferred writer</h1>
    <p>Private stream copy. Only completed saves matching the previously decoded MP4 count.
    The graph shows total private memory over blank. Process sizes are absolute, not increments.</p>${details}`);
}
if (near) {
  const original = JSON.parse(await read(report.pipelineOriginalReference.file));
  const middle = JSON.parse(await read(pipeline5Gb.file));
  // Aborted jobs may have no terminal metrics. Preserve the independent
  // journal peak without inferring an output, throughput or cleanup value.
  for (const entry of data) {
    const job = report.arms[entry.session - 1].cases[entry.job - 1];
    if (!job.memory) job.memory = { incrementalPrivateMiB: entry.delta };
  }
  const summary = summarizePipelineSizes(original, middle, report);
  summary.receipts = [report.pipelineOriginalReference, pipeline5Gb, { file, sha256: sha(bytes) }];
  const sessions = await sessionDiagnostics(read, [original, middle, report]);
  summary.sessions = sessions;
  outputs["-sessions.json"] = JSON.stringify({ receipts: summary.receipts, sessions }, null, 2) + "\n";
  for (const [ext, contents] of Object.entries(formatPipelineSizes(summary)))
    outputs["-comparison." + ext] = contents;
}
for (const [suffix, contents] of Object.entries(outputs)) {
  const target = path.join(root, file.replace(/\.json$/, suffix));
  try { await writeFile(target, contents, { flag: "wx" }); }
  catch (error) { if (error.code !== "EEXIST") throw error; assert.equal(await readFile(target, "utf8"), contents); }
}
console.log(JSON.stringify(transferred ? { jobs: data, peakRoles, postCancelCensus: edgeFailures }
  : edgeFailures.length ? { jobs: data, peakRoles, edgeFailures } : peakRoles.length ? { jobs: data, peakRoles } : data));
