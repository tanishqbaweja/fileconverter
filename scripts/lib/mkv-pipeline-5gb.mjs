import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { requirePipelineOriginal } from "./mkv-pipeline-original.mjs";
import { replayMkvProductionRecovery } from "./mkv-current-production-recovery.mjs";
import { largeScalingReference, readLargeScalingReference } from "./mkv-large-scaling-reference.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";

export const pipeline5Gb = Object.freeze({
  file: "evidence/2026-12-20T13-58-53-240Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.json",
  sha256: "0c5b0a9fcb9e8c3655202926aa7b64edf63d3aa70cb3d6eb93e106218ca09f1e",
});
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

// Authenticate the entire previous chain. A near-10 GB repeat has a new
// harness, so require its own recovery and identical production assets.
export async function requirePipeline5Gb(read, current) {
  const bytes = await read(pipeline5Gb.file);
  assert.equal(sha(bytes), pipeline5Gb.sha256);
  const r = JSON.parse(bytes);
  assert.equal(r.status, "passed-production-static-5gb-repeats-not-public-acceptance");
  assert.ok(r.fixtureRuntimeRemoved);
  const original = r.pipelineOriginalReference;
  const recovery = await requirePipelineOriginal(original.file, original.sha256);
  assert.deepEqual(await replayMkvProductionRecovery(r, read), recovery);
  assert.deepEqual(r.productionDirectRecoveryReference, recovery);
  const ref = readLargeScalingReference(await read(largeScalingReference.file), current.candidateBuild);
  assert.deepEqual(r.productionDirectScaleContentReference, ref);
  assert.equal(r.fixture.sha256, ref.sourceSha256);
  assert.equal(r.fixture.bytes, ref.sourceBytes);
  assert.deepEqual(r.arms.map(a => a.cases.length), [3, 1]);
  assert.notDeepEqual(r.arms[0].identity, r.arms[1].identity);
  for (const a of r.arms) {
    assert.ok(a.blank.stable && a.loaded.stable && a.ownedRuntimeRemoved && a.serverCleanup.ownedRootAbsent);
    assert.deepEqual(a.forbiddenRequests, []);
    assert.equal(a.mediaInspection.closed, a.cases.length);
    assert.equal(a.mediaInspection.created, a.cases.length);
    const packed = await read(a.archive.file);
    assert.equal(sha(packed), a.archive.sha256);
    const raw = gunzipSync(packed, { maxOutputLength: 32 * 1048576 });
    assert.equal(sha(raw), a.archive.decodedSha256);
    const samples = JSON.parse(raw);
    for (const c of a.cases) {
      const measured = summarizeProtectedWindow(samples, c.conversionWindow, a.blank.privateBytes);
      assert.deepEqual(measured, c.memory);
      assert.ok(measured.incrementalPrivateMiB <= 250);
      assert.equal(c.cleanupAboveIdleMiB, (c.cleanupStable.privateBytes - a.loaded.privateBytes) / 1048576);
      assert.ok(c.cleanupAboveIdleMiB <= 96);
      assert.ok(c.outputRemoved && c.validation.candidateGate.passed && c.destination.pipeline);
      assert.equal(c.metrics.outputBytes, ref.outputBytes);
      assert.equal(c.validation.outputSha256, ref.outputSha256);
      assert.equal(c.metrics.peakPendingOperations, 1);
      assert.ok(c.metrics.peakQueuedBytes <= 1048576);
    }
  }
  // The only changed shared runner file is explicitly requalified by the
  // fresh small gate. Even source-only changes in the product are rejected.
  for (const [file, hash] of Object.entries(r.sourcePins)) {
    if (file.startsWith("evidence/") || file === "scripts/qualify-mkv-direct-reuse.mjs") continue;
    assert.equal(current.sourcePins[file], hash, file);
  }
  const next = current.productionDirectRecoveryReference;
  assert.deepEqual(next, { ...recovery, file: next.file, sha256: next.sha256 });
  return original;
}
