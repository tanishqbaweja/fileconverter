import assert from "node:assert/strict";
import { auditPipelineOriginal } from "./mkv-pipeline-original.mjs";

// Never let a same-thread copy writer qualify a transferred file-worker
// build. This receipt pins both browser sessions, the raw OS observations
// and the served small recovery with this exact nested worker.
export const transferOriginalReceipt = Object.freeze({
  file: "evidence/2026-12-21T01-52-54-732Z-mkv-transfer-original-repeats.json",
  sha256: "83b1aa420e0cfaa1b6b6f9a29086243d21127480356eb3df4e578542505d247f",
});

export async function requireTransferredOriginal(current, original = transferOriginalReceipt) {
  assert.match(original.file, /^evidence\/\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-mkv-transfer-original-repeats\.json$/);
  assert.match(original.sha256, /^[a-f0-9]{64}$/);
  // The archived Windows receipt also replays on its own; only the
  // subsequent scale driver can include that receipt in its source pins.
  if (original.file === transferOriginalReceipt.file) assert.equal(original.sha256, transferOriginalReceipt.sha256);
  else assert.equal(current.sourcePins[original.file], original.sha256);
  const { passed, report, recovery, jobs } = await auditPipelineOriginal(
    original.file, original.sha256);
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
  if (original.file !== transferOriginalReceipt.file) {
    assert.equal(current.sourcePins["scripts/qualify-mkv-direct-reuse.mjs"], report.sourcePins["scripts/qualify-mkv-direct-reuse.mjs"]);
    assert.ok(report.sourcePins["workers/mkv-minimum-read.ts"]);
    for (const c of report.arms.flatMap(a => a.cases)) {
      const { minimumReads: reads, packing } = c.metrics.mkvOutputTransfer;
      assert.ok(reads.calls > 0 && reads.bytes === c.metrics.mediaReadBytes && reads.maxBytes <= 262144);
      assert.deepEqual([reads.allocations, reads.short, packing.discardedBytes], [1, 0, 0]);
    }
  }
  return original;
}
