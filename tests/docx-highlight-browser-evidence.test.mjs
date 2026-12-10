import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { readArchivedGitSource } from "./helpers/archived-git-source.mjs";

const file = "evidence/2026-12-10T19-32-39-470Z-docx-html-qualification.json";
const read = name => readFile(new URL(`../${name}`, import.meta.url));
const sha = b => createHash("sha256").update(b).digest("hex");

test("private DOCX highlight control binds real saved bytes, adverse recovery and the unchanged full-tree gate", async () => {
  const bytes = await read(file), r = JSON.parse(bytes);
  assert.equal(sha(bytes), "9b52d4485f2bc66e534050d9a61026bf61dba5f31d0aa6b31ed9d836346efa11");
  assert.equal(r.executedHead, "5101b2dadfe7ee32dbbf65f8810d6accefe3cad8");
  for (const source of ["workers/docx-html-conversion.ts", "workers/docx-outline.ts", "lib/capability-registry.ts",
    "scripts/lib/docx-color-fixtures.py", "scripts/qualify-docx-html.mjs"])
    assert.equal(sha(readArchivedGitSource(r.executedHead, source)), r.sourcePins[source]);
  assert.equal(r.status, "passed-private-docx-highlight-and-recovery-not-scaling-or-promotion");
  assert.deepEqual(r.failures, []);
  for (const flag of ["headed", "browserServicesDisabled", "nativeConversionUsed", "publicPromotion", "nativePickerVerified", "largeFileScalingVerified", "speedImprovementProven"])
    assert.equal(r[flag], false);
  assert.equal(r.fixture.bytes, 38057);
  assert.deepEqual(r.cases.map(c => c.kind), ["complete", "complete", "complete", "payload-cancel", "write-error", "complete"]);
  for (const c of r.cases.filter(c => c.kind === "complete")) {
    assert.equal(c.outputBytes, 295642);
    assert.equal(c.validated.sha256, "7b474bf87909b92bed299965217f110c8cfe686f23d9f2213b155ddac2ab8f80");
    assert.equal(c.validated.highlightSegments, 14);
    assert.equal(c.validated.allRunHighlightingAndClearsVerified, true);
    assert.ok(c.metrics.maxReadChunkBytes <= 262144 && c.metrics.maxWriteChunkBytes <= 65536 && c.metrics.peakQueuedBytes <= 65536);
    assert.equal(c.metrics.peakPendingOperations, 1);
  }
  assert.equal(r.cases[3].armedMetrics.outputBytes, 1966080);
  assert.deepEqual(r.cases[3].leftovers, []);
  assert.match(r.cases[4].message, /destination rejected a bounded write/);
  assert.deepEqual(r.cases[4].leftovers, []);
  assert.equal(r.validatorControls.length, 15);
  assert.ok(r.validatorControls.every(x => x.expectedAccepted ? x.exitCode === 0 : x.exitCode !== 0));
  assert.deepEqual(r.forbiddenRequests, []);
  assert.equal(r.browserCleanup.observedPids.length, 45);
  assert.equal(r.browserCleanup.rootIdentityMatched, true);
  assert.equal(r.browserCleanup.status, "owned-observed-pids-absent");
  assert.ok(r.ownedRuntimeRemoved && r.serverCleanup.ownedRootAbsent);
  assert.deepEqual(r.protectedOriginalAfter, r.protectedOriginalBefore);

  const packed = await read(r.nativeArchive.file);
  assert.equal(packed.length, r.nativeArchive.bytes); assert.equal(sha(packed), r.nativeArchive.sha256);
  const raw = gunzipSync(packed, { maxOutputLength: 8 * 1048576 });
  assert.equal(raw.length, r.nativeArchive.decodedBytes); assert.equal(sha(raw), r.nativeArchive.decodedSha256);
  const rows = JSON.parse(raw);
  assert.equal(rows.length, 577);
  for (const row of rows.filter(s => s.privateBytes !== null))
    assert.equal(row.processes.reduce((sum, p) => sum + p.privateBytes, 0), row.privateBytes);
  const selected = rows.filter(s => Date.parse(s.timestamp) >= Date.parse(r.memory.windowStart) && Date.parse(s.timestamp) <= Date.parse(r.memory.windowEnd));
  const valid = selected.filter(s => s.privateBytes !== null), peak = valid.reduce((a, b) => a.privateBytes >= b.privateBytes ? a : b);
  assert.deepEqual(peak, r.memory.peak);
  assert.equal(valid.length, 404); assert.equal(selected.length, valid.length);
  assert.equal((peak.privateBytes - r.blankBaseline.privateBytes) / 1048576, 111.53125);
  assert.equal(Math.max(...r.cases.flatMap(c => c.smallRunMemory ? [(c.smallRunMemory.cleanupStable.privateBytes - r.loadedIdle.privateBytes) / 1048576] : [])), 14.43359375);
});
