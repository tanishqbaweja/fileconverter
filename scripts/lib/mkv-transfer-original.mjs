import assert from "node:assert/strict";
import { auditPipelineOriginal } from "./mkv-pipeline-original.mjs";

// Never let a same-thread copy writer qualify a transferred file-worker
// build. This receipt pins both browser sessions, the raw OS observations
// and the served small recovery with this exact nested worker.
export const transferOriginalReceipt = Object.freeze({
  file: "evidence/2026-12-21T01-52-54-732Z-mkv-transfer-original-repeats.json",
  sha256: "83b1aa420e0cfaa1b6b6f9a29086243d21127480356eb3df4e578542505d247f",
});

export async function requireTransferredOriginal(current) {
  const { passed, report, recovery, jobs } = await auditPipelineOriginal(
    transferOriginalReceipt.file, transferOriginalReceipt.sha256);
  assert.ok(passed && recovery.fileWorker && jobs.length === 4);
  assert.deepEqual(report.failures, []);
  assert.notDeepEqual(report.arms[0].identity, report.arms[1].identity);
  assert.ok(jobs.every(j => j.schedule === "transfer" && j.complete && j.memoryPassed && j.valid > 0 && j.missing === 0));
  // New driver revisions need their own freshly authenticated recovery.
  // Keep every shared code, delivery, validator and platform pin otherwise.
  for (const [file, hash] of Object.entries(report.sourcePins)) {
    if (file.startsWith("evidence/") || file === "scripts/qualify-mkv-direct-reuse.mjs") continue;
    assert.equal(current.sourcePins[file], hash, file);
  }
  const next = current.productionDirectRecoveryReference;
  assert.deepEqual(next, { ...recovery, file: next.file, sha256: next.sha256 });
  return transferOriginalReceipt;
}
