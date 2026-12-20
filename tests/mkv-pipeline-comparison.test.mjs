import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { formatPipelineSizes, sessionDiagnostics, summarizePipelineSizes } from "../scripts/lib/mkv-pipeline-comparison.mjs";
import { near10GbContentReference, readNear10GbContentReference } from "../scripts/lib/mkv-near10gb-content-reference.mjs";
import { requirePipeline5Gb } from "../scripts/lib/mkv-pipeline-5gb.mjs";

const base = "evidence/2026-12-20T14-09-16-945Z-mkv-pipeline-scale-near10gb-repeats";
const read = file => readFile(new URL("../" + file, import.meta.url));
const receipt = await read(base + ".json");
const r = JSON.parse(receipt), [a] = r.arms;

test("the near-10 GB repeat fails after one complete externally verified remux; the partial job is not a save", async () => {
  assert.equal(createHash("sha256").update(receipt).digest("hex"), "798c685d4080dcbe2f36164d1dc49372f756f4dec87d0163d9a78a9178fd5d26");
  assert.deepEqual(await requirePipeline5Gb(read, r), r.pipelineOriginalReference);
  const ref = readNear10GbContentReference(await read(near10GbContentReference.file), r.candidateBuild);
  assert.equal(r.status, "failed-not-acceptance");
  assert.deepEqual(r.originalBefore, r.originalAfter);
  assert.equal(r.fixture.sha256, ref.sourceSha256);
  assert.equal(a.cases.length, 2);
  const [first, cancelled] = a.cases;
  assert.equal(first.validation.outputSha256, ref.outputSha256);
  assert.equal(first.metrics.outputBytes, ref.outputBytes);
  assert.equal(first.metrics.mkvOutputTransfer.pipeline.completedBytes, ref.outputBytes);
  assert.equal(first.metrics.peakPendingOperations, 1);
  assert.ok(first.metrics.peakQueuedBytes <= 1048576);
  assert.equal(first.memory.incrementalPrivateMiB, 203.34375);
  assert.equal(first.cleanupAboveIdleMiB, 48.8828125);
  assert.equal(cancelled.validation, undefined);
  assert.ok(a.budgetFailureRoleDiagnostic.quiescence.cancellationRequested);
  assert.equal(a.budgetFailureRoleDiagnostic.quiescence.terminalState, "cancelled");
  assert.equal(a.browserCleanup.status, "owned-observed-pids-absent");
  assert.ok(first.outputRemoved && a.ownedRuntimeRemoved && a.serverCleanup.ownedRootAbsent && r.fixtureRuntimeRemoved);
  assert.deepEqual(a.forbiddenRequests, []);
});

test("replay separates the unclassified inter-job peak from the birth-matched in-job service spike", async () => {
  const original = JSON.parse(await read(r.pipelineOriginalReference.file));
  const middle = JSON.parse(await read(r.pipeline5GbReference.file));
  const sessions = await sessionDiagnostics(read, [original, middle, r]);
  const [,, large,, failed] = sessions;
  assert.deepEqual([large.activePeakMiB, large.observedPeakMiB, large.peakDuringJob], [171.51171875, 347.00390625, null]);
  assert.equal(large.largestAtPeak.role, null);
  assert.equal(large.outsideJobOverLimitSamples, 20);
  assert.equal(failed.largestAtPeak.role, "on_device_model.mojom.OnDeviceModelService");
  assert.equal(failed.largestAtPeak.privateMiB, 265.18359375);
  assert.equal(failed.activePeakMiB, 382.53515625);
  assert.equal(failed.activeOverLimitSamples, 9);
  assert.equal(failed.peakDuringJob, 2);
  const comparison = JSON.parse(await read(base + "-comparison.json"));
  assert.deepEqual(sessions, comparison.sessions);
  assert.deepEqual(sessions, JSON.parse(await read(base + "-sessions.json")).sessions);
  assert.equal(comparison.allThreeSizesPassed, false);
  assert.equal(comparison.rows.filter(row => row.verified).length, 9);
  const last = comparison.rows.at(-1);
  assert.equal(last.peakMiB, failed.activePeakMiB);
  for (const field of ["seconds", "outputBytes", "outputMiBps", "cleanupMiB"]) assert.equal(last[field], null);
  const jobs = summarizePipelineSizes(original, middle, r);
  assert.deepEqual(jobs.rows.slice(0, -1), comparison.rows.slice(0, -1));
  for (const [ext, result] of Object.entries(formatPipelineSizes(comparison)))
    assert.equal((await read(base + "-comparison." + ext)).toString(), result);
});
