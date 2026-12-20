// Scalar-only portable evidence. Do not retain source paths, probe data,
// media payloads or validator output. Original reports, when present,
// must still match the exact named SHA and produce these same scalars.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import path from "node:path";

export const formula = "peak complete Chromium process-tree private memory during conversion - stable clean blank-Chromium process-tree private memory";
export const sha = data => createHash("sha256").update(data).digest("hex");
export const bundleFile = "evidence/public-stress-measurements.json.gz";
const MiB = 1048576;
const required = ["processTreePrivateMemory", "repeatableOutputHash", "pendingOperations", "queuedBytes",
  "readChunkBytes", "writeChunkBytes", "wasmMemoryBytes", "cleanupRecovery"];
const positive = n => Number.isSafeInteger(n) && n > 0;

export function checkReference(ref) {
  assert.match(ref.report, /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-[a-zA-Z0-9_-]+-stress\.json$/);
  assert.match(ref.reportSha256, /^[a-f0-9]{64}$/);
  assert.ok(positive(ref.runs) && positive(ref.sourceBytes));
  assert.ok(Number.isFinite(ref.incrementalPrivateMiB) && ref.incrementalPrivateMiB > 0 && ref.incrementalPrivateMiB <= 250);
}

export async function readNamedReport(root, dir, ref) {
  checkReference(ref);
  const file = path.resolve(root, dir, ref.report);
  let stat;
  try { stat = await lstat(file); }
  catch (e) { if (e.code === "ENOENT") return null; throw e; }
  assert.ok(stat.isFile() && stat.size > 0 && stat.size <= 16 * MiB, ref.report);
  assert.equal(await realpath(file), file, "Stress reports cannot be redirected");
  const raw = await readFile(file);
  assert.equal(sha(raw), ref.reportSha256, "Changed retained report: " + ref.report);
  return JSON.parse(raw);
}

export function checkReport(report, id, ref) {
  assert.equal(report.profileId, id);
  assert.equal(report.limitMiB, 250);
  assert.equal(report.passed, true);
  assert.equal(report.source.bytes, ref.sourceBytes);
  assert.equal(report.incrementalPrivateMiB, ref.incrementalPrivateMiB);
  assert.equal(report.runs.length, ref.runs);
  for (const key of required) assert.equal(report.checks[key], true, id + ": " + key);
  assert.ok(Object.values(report.checks).every(v => v === true));
}

export function checkRun(run, first, sourceBytes) {
  assert.equal(run.sourceBytes, sourceBytes);
  assert.match(run.sha256, /^[0-9a-f]{64}$/);
  assert.equal(run.sha256, first.sha256, "Output hashes differ");
  assert.equal(run.outputBytes, first.outputBytes, "Output lengths differ");
  assert.ok(positive(run.outputBytes) && positive(run.validationBytes));
  assert.equal(run.peakPendingOperations, 1);
  for (const k of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"])
    assert.ok(positive(run[k]) && run[k] <= MiB, k);
  assert.ok(Number.isSafeInteger(run.peakWasmMemoryBytes) && run.peakWasmMemoryBytes >= 0 &&
    run.peakWasmMemoryBytes <= 128 * MiB, "peakWasmMemoryBytes");
  assert.ok(Number.isFinite(run.incrementalPrivateMiB) && run.incrementalPrivateMiB <= 250);
}

const fields = ["sourceBytes", "outputBytes", "validationBytes", "sha256", "elapsedMs",
  "peakPendingOperations", "maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes",
  "peakWasmMemoryBytes", "sharedArrayBufferBytes", "activeWorkerCount", "peakRssBytes",
  "peakPrivateBytes", "cleanupPrivateBytes", "incrementalPrivateMiB", "conversionOnlyPrivateMiB",
  "cleanupDeltaFromLoadedMiB"];

export function projectStressReport(report, id, ref) {
  checkReport(report, id, ref);
  assert.ok(report.blankBaseline.stable === true && report.loadedIdle.stable === true);
  assert.equal(report.formula, formula);
  const item = {
    id, report: ref.report, reportSha256: ref.reportSha256,
    blank: report.blankBaseline.privateBytes, loaded: report.loadedIdle.privateBytes,
    peak: report.peakPrivateBytes, cleanupLimit: report.cleanupRecoveryLimitMiB,
    runs: report.runs.map(run => Object.fromEntries(fields.map(k => [k, run[k]]))),
  };
  verifyMeasurements(item, id, ref);
  return item;
}

export function verifyMeasurements(item, id, ref) {
  checkReference(ref);
  assert.equal(item.id, id);
  assert.equal(item.report, ref.report);
  assert.equal(item.reportSha256, ref.reportSha256);
  assert.equal(item.runs.length, ref.runs);
  assert.ok(positive(item.blank) && positive(item.loaded) && positive(item.peak));
  assert.ok(positive(item.cleanupLimit) && item.cleanupLimit <= 96);
  for (const run of item.runs) {
    checkRun(run, item.runs[0], ref.sourceBytes);
    assert.ok(positive(run.peakPrivateBytes) && positive(run.cleanupPrivateBytes) && positive(run.peakRssBytes));
    assert.ok(positive(run.activeWorkerCount) && Number.isSafeInteger(run.sharedArrayBufferBytes) &&
      run.sharedArrayBufferBytes >= 0 && Number.isFinite(run.elapsedMs) && run.elapsedMs > 0);
    assert.equal(run.incrementalPrivateMiB, (run.peakPrivateBytes - item.blank) / MiB, id + " blank delta");
    assert.equal(run.conversionOnlyPrivateMiB, (run.peakPrivateBytes - item.loaded) / MiB, id + " loaded delta");
    assert.equal(run.cleanupDeltaFromLoadedMiB, (run.cleanupPrivateBytes - item.loaded) / MiB, id + " cleanup delta");
    assert.ok(run.cleanupDeltaFromLoadedMiB <= item.cleanupLimit, id + " cleanup limit");
  }
  assert.equal(item.peak, Math.max(...item.runs.map(run => run.peakPrivateBytes)));
  assert.equal((item.peak - item.blank) / MiB, ref.incrementalPrivateMiB, id + " report peak");
}
