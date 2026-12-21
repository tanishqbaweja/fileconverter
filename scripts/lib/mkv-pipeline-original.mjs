// Recompute full-tree peaks from the captured journals, including failed
// jobs. Do not substitute a partial output's byte count or time for a save.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { headerProtectedReference, readHeaderProtectedReference } from "./mkv-header-protected-reference.mjs";
import { assertMkvRecoveryPage, assertPipelineProgress, assertTransferredWriter, readPipelineMkvRecovery } from "./mkv-current-production-recovery.mjs";
import { mkvProtectedCopy } from "./mkv-protected-copy-contract.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const read = file => readFile(path.join(root, file));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const MiB = 1048576;
export async function auditPipelineOriginal(file, expectedSha256) {
  assert.match(file, /^evidence\/\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-mkv-(?:pipeline-original-(?:ab|repeats)|transfer-original-repeats)\.json$/);
  const transferred = file.endsWith("-mkv-transfer-original-repeats.json");
  const bytes = await read(file);
  if (expectedSha256 !== undefined) assert.equal(sha(bytes), expectedSha256);
  const report = JSON.parse(bytes);
  assert.deepEqual(report.originalBefore, { bytes: mkvProtectedCopy.bytes, sha256: mkvProtectedCopy.sha256 });
  assert.deepEqual(report.originalAfter, report.originalBefore);
  for (const flag of ["headed", "browserServicesDisabled", "productionFilesReplaced", "nativeConversionUsed", "publicAcceptance"])
    assert.equal(report[flag], false);
  assert.ok(report.toolDownloadRemoved && report.originalMediaSelected);
  assert.equal(report.peakLimitMiB, 250);
  assert.equal(report.cleanupLimitMiB, 96);
  const reference = readHeaderProtectedReference(await read(headerProtectedReference.file), report.candidateBuild);
  const { file: small, sha256 } = report.productionDirectRecoveryReference;
  assert.match(small, /^evidence\/\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-mkv-(?:pipeline|transfer)-small\.json$/);
  assert.equal(small.endsWith("-mkv-transfer-small.json"), transferred);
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
    if (transferred && (report.status !== "failed-not-acceptance" || arm.status !== "failed-not-acceptance")) {
      assert.equal(arm.schedule, "pipeline");
      assert.ok(recovery.fileWorker);
      assertTransferredWriter(arm, recovery.fileWorker);
    }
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
      jobs.push({ session, job: number + 1, schedule: transferred ? "transfer" : arm.schedule, complete, delta,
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
    assert.ok(jobs.every(j => j.schedule === (transferred ? "transfer" : "pipeline") && j.complete && j.memoryPassed && (!transferred || !j.missing)));
    for (const arm of report.arms) {
      assert.deepEqual(arm.failures, []);
      assert.equal(arm.status, "passed-protected-repeat-session");
      assert.ok(Number.isFinite(arm.memory.cleanupAboveIdleMiB) && arm.memory.cleanupAboveIdleMiB <= 96);
      if ("app/globals.css" in report.sourcePins) assertPipelineProgress(arm, report.sourcePins);
      assert.equal(arm.mediaInspection.created, arm.cases.length);
      assert.equal(arm.mediaInspection.closed, arm.mediaInspection.created);
    }
  } else assert.equal(report.status, "failed-not-acceptance");
  return { jobs, passed, report, recovery, reference };
}

export async function requirePipelineOriginal(file, expectedSha256) {
  assert.match(file, /^evidence\/\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-mkv-pipeline-original-repeats\.json$/);
  assert.match(expectedSha256, /^[a-f0-9]{64}$/);
  const { passed, report, recovery } = await auditPipelineOriginal(file, expectedSha256);
  assert.ok(passed, "No scaling until the full original passes all 3 + 1 jobs");
  assert.deepEqual(report.failures, []);
  assert.ok(report.sourcePins["app/globals.css"]);
  return recovery;
}
