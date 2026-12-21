import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import test from "node:test";
import { assertSnapshotMetrics, readSnapshotRecovery, snapshotRecovery, snapshotSourcePins } from "../scripts/lib/mkv-current-production-recovery.mjs";
import { summarizeProtectedWindow } from "../scripts/lib/mkv-protected-repeat-contract.mjs";
import { loadQualifiedHeaderNativeCache } from "../scripts/lib/mkv-header-native-cache.mjs";

const sha = data => createHash("sha256").update(data).digest("hex");
const bytes = await readFile(snapshotRecovery.file);
const r = JSON.parse(bytes), [a] = r.arms;

test("allow pinned worker suffixes without admitting traversal or changed source files", async () => {
  const pins = await snapshotSourcePins(r, name => r.sourcePins[name]);
  assert.equal(Object.keys(pins).length, 14);
  assert.equal(pins["workers/conversion.worker.ts"], r.sourcePins["workers/conversion.worker.ts"]);
  await assert.rejects(snapshotSourcePins(r, () => "0".repeat(64)));
  for (const invalid of ["workers/../other.ts", "workers/file.arbitrary.ts", "lib//config.ts", "app/C:/test.ts"]) {
    let opened = false;
    await assert.rejects(snapshotSourcePins({ sourcePins: { [invalid]: "bad" } }, () => { opened = true; }));
    assert.equal(opened, false);
  }
});

test("Windows snapshot reached real delivery, two interruption recoveries, and stayed under both budgets", async () => {
  const { proof } = await loadQualifiedHeaderNativeCache(process.cwd());
  assert.equal(readSnapshotRecovery(bytes, proof, r.sourcePins).workerSha256, a.releaseWorker.sha256);
  for (const name of ["workers/mkv-transfer.worker.ts", "workers/mkv-output-pipeline.ts", "workers/mkv-corrected-direct-output.ts"]) {
    assert.throws(() => readSnapshotRecovery(bytes, proof, { ...r.sourcePins, [name]: "0".repeat(64) }));
  }
  const packed = await readFile(a.archive.file);
  assert.equal(sha(packed), a.archive.sha256);
  const raw = gunzipSync(packed, { maxOutputLength: 16 * 1048576 });
  assert.equal(sha(raw), a.archive.decodedSha256);
  const { start, end, cleanupAboveIdleMiB, ...memory } = a.memory;
  assert.ok(a.blank.stable && a.loaded.stable && a.cleanupStable.stable);
  const replay = summarizeProtectedWindow(JSON.parse(raw), { start, end }, a.blank.privateBytes);
  assert.deepEqual(replay, { start, end, ...memory });
  assert.equal((a.cleanupStable.privateBytes - a.loaded.privateBytes) / 1048576, cleanupAboveIdleMiB);
  assert.deepEqual([replay.validSamples, replay.unavailableSamples, replay.incrementalPrivateMiB, cleanupAboveIdleMiB],
    [281, 0, 173.4453125, 38.15625]);
  assert.deepEqual(a.cases.map(job => job.metrics.mkvOutputTransfer.snapshot.acknowledged), [14,20,14,1,14]);
});

test("transfer control, multiple allocations and mismatched acknowledgements cannot certify a snapshot", () => {
  for (const bad of [undefined, { slotAllocations: 2 }, { heapBindings: 2 }, { acknowledged: 13 }]) {
    const m = structuredClone(a.cases[0].metrics);
    m.mkvOutputTransfer.snapshot = bad && { ...m.mkvOutputTransfer.snapshot, ...bad };
    assert.throws(() => assertSnapshotMetrics(m));
  }
});
