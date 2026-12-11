import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { reconcileChromiumBirths } from "../scripts/lib/reconcile-chromium-births.mjs";
import { readArchivedGitSource } from "./helpers/archived-git-source.mjs";

const read = file => readFile(new URL(`../${file}`, import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

test("physical DOCX table-shading saves bind exact cell styles, span patch, recovery and full browser memory", async () => {
  const receipt = await read("evidence/2026-12-11T11-01-47-136Z-docx-html-qualification.json");
  assert.equal(sha(receipt), "5814e52de37a50c62dc19a25ffb8cc2eb1b40075a39460e4136a570399e0ba96");
  const r = JSON.parse(receipt);
  assert.equal(r.executedHead, "2424973a7f8f0e9142f504e43432018684349efe");
  for (const file of ["workers/docx-html-conversion.ts", "workers/docx-outline.ts", "workers/docx-colors.ts",
    "scripts/qualify-docx-html.mjs", "scripts/lib/docx-row-span-fixtures.py", "scripts/lib/reconcile-chromium-births.mjs"])
    readArchivedGitSource(r.executedHead, file, r.sourcePins[file]);
  assert.equal(r.status, "passed-private-docx-table-shading-and-recovery-not-scaling-or-promotion");
  assert.equal(r.tableFixture.shadingDeclarations, 8);
  assert.deepEqual(r.cases.map(c => c.kind), ["complete", "complete", "complete", "payload-cancel", "write-error", "complete"]);
  for (const c of r.cases.filter(c => c.kind === "complete")) {
    assert.equal(c.metrics.inputBytes, 37731);
    assert.equal(c.outputBytes, 217007);
    assert.equal(c.validated.sha256, "34093ec03dbdd1de0994e1aabfa306e9011c4e0fba827aa74f3be3b23e702c01");
    assert.deepEqual(c.validated.cellStyles, ["bada55", "102030", "ccddee", "4f81bd", null, null, "778899"]
      .map(rgb => rgb === null ? null : `background-color:#${rgb}`));
    assert.equal(c.validated.tableShadingCases, 7);
    assert.deepEqual(c.validated.columnSpans, [2]); assert.deepEqual(c.validated.rowSpans, [2]);
    assert.equal(c.validated.rowSpanDigitsByteOffset, 564);
    assert.ok(c.validated.allShadingScopesAndPatchedMergeVerified && c.validated.allTextAndPostPatchTailVerified);
    assert.ok(c.destinationObservation.actualFileHandle);
    assert.equal(c.metrics.maxWriteChunkBytes, 65536);
    assert.equal(c.metrics.peakPendingOperations, 1);
    assert.equal(c.metrics.pendingOperations, 0);
  }
  assert.equal(r.cases[3].armedMetrics.outputBytes, 1638400);
  assert.match(r.cases[4].message, /destination rejected a bounded write/);
  for (const c of r.cases.slice(3, 5)) assert.deepEqual(c.leftovers, []);
  assert.equal(r.validatorControls.length, 14);
  assert.deepEqual(r.validatorControls.map(c => c.exitCode), [0, ...Array(13).fill(1)]);
  assert.deepEqual(r.failures, []);
  assert.deepEqual(r.forbiddenRequests, []);
  for (const flag of ["headed", "nativePickerVerified", "nativeConversionUsed", "publicPromotion", "largeFileScalingVerified", "speedImprovementProven"])
    assert.equal(r[flag], false, flag);
  const packed = await read(r.nativeArchive.file), raw = gunzipSync(packed, { maxOutputLength: 4194304 });
  assert.equal(sha(packed), r.nativeArchive.sha256);
  assert.equal(sha(raw), r.nativeArchive.decodedSha256);
  const samples = JSON.parse(raw);
  const measured = samples.filter(s => Date.parse(s.timestamp) >= Date.parse(r.memory.windowStart) &&
    Date.parse(s.timestamp) <= Date.parse(r.memory.windowEnd));
  assert.equal(measured.length, 442);
  assert.ok(measured.every(s => s.privateBytes !== null && s.processes.length &&
    s.processes.reduce((sum, p) => sum + p.privateBytes, 0) === s.privateBytes));
  assert.equal((Math.max(...measured.map(s => s.privateBytes)) - r.blankBaseline.privateBytes) / 1048576, 98.6171875);
  assert.equal(Math.max(...r.cases.flatMap(c => c.smallRunMemory ? [c.smallRunMemory.cleanupDeltaFromLoadedMiB] : [])), 33.36328125);
  const { identity, observedPids, observations, rootIdentityMatched, individualChildKills } = r.browserCleanup;
  assert.ok(rootIdentityMatched);
  assert.equal(individualChildKills, false);
  assert.deepEqual(reconcileChromiumBirths({ identity, observedPids, samples, current: observations.at(-1).current }),
    r.browserBirthReconciliation);
  assert.equal(r.browserBirthReconciliation.allObservedBirthsAbsent, true);
  assert.equal(r.browserBirthReconciliation.observedPidCount, 42);
  assert.equal(r.browserBirthReconciliation.reused.length, 1);
  assert.ok(r.serverCleanup.ownedRootAbsent && r.ownedRuntimeRemoved);
  assert.deepEqual(r.protectedOriginalAfter, r.protectedOriginalBefore);
  assert.equal(r.protectedOriginalAfter.sha256, "31f36695b5b44c62125a9e4264e84dc085accd21c02cc3487aae597f54b9db34");
});
