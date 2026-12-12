import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { reconcileChromiumBirths } from "../scripts/lib/reconcile-chromium-births.mjs";
import { readArchivedGitSource } from "./helpers/archived-git-source.mjs";

const read = file => readFile(new URL(`../${file}`, import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const pilotFile = "evidence/2026-12-11T19-12-56-566Z-docx-html-qualification.json";
const pilotSha = "1d7d16116a4dc0a6320f3018e6bdb92adf77637fcca21591a7ff2f232fc9692f";

async function authenticated(file, digest) {
  const bytes = await read(file);
  assert.equal(sha(bytes), digest, file);
  return JSON.parse(bytes);
}

async function nativeSamples(archive) {
  const packed = await read(archive.file);
  assert.equal(packed.length, archive.bytes);
  assert.equal(sha(packed), archive.sha256);
  const raw = gunzipSync(packed, { maxOutputLength: 8388608 });
  assert.equal(raw.length, archive.decodedBytes);
  assert.equal(sha(raw), archive.decodedSha256);
  return JSON.parse(raw);
}

test("packed and named DOCX masks are independently confirmed on physically saved HTML", async () => {
  const file = "evidence/2026-12-12T01-23-02-911Z-docx-html-qualification.json";
  const result = await authenticated(file, "414ba03b4df953364dd01e526028a3dc2597dec4810f64ae64e5fb26e5f70a28");
  assert.equal(result.executedHead, "c9bf15fec1998575473462f18eed4a40aed28caf");
  for (const source of ["workers/docx-table-style.ts", "workers/docx-html-conversion.ts", "scripts/qualify-docx-html.mjs", "scripts/lib/docx-row-span-fixtures.py"])
    readArchivedGitSource(result.executedHead, source, result.sourcePins[source]);
  assert.equal(result.status, "passed-private-docx-explicit-table-conditions-and-recovery-not-scaling-or-promotion");
  assert.equal(result.tableFixture.conditionalMaskDeclarations, 6);
  assert.deepEqual(result.savedTableCss.colors, ["rgb(1, 2, 3)", "rgb(52, 86, 120)", "rgb(34, 68, 102)",
    "rgb(17, 34, 51)", "rgb(153, 170, 187)", "rgb(170, 187, 204)", "rgb(17, 34, 51)", "rgba(0, 0, 0, 0)",
    "rgb(170, 187, 204)", "rgb(68, 85, 102)", "rgb(68, 85, 102)", "rgb(85, 102, 119)"]);
  assert.equal(result.savedTableCss.physicallyReadBytes, 5115);
  assert.equal(result.savedTableCss.fullOutputBuffered, false);
  assert.deepEqual(result.cases.map(row => row.kind), ["complete", "complete", "complete", "payload-cancel", "write-error", "complete"]);
  for (const row of result.cases) if (row.kind === "complete") {
    assert.equal(row.outputBytes, 218175);
    assert.equal(row.validated.sha256, "09ddffadda60885716cb5d64ef5fd6d37c23bef49f65404e2bc2183565ba3a85");
    assert.equal(row.validated.explicitConditionalFillCases, 5);
    assert.equal(row.metrics.peakPendingOperations, 1);
  } else assert.deepEqual(row.leftovers, []);
  assert.deepEqual(result.validatorControls.map(row => row.exitCode), [0, ...Array(20).fill(1)]);
  const samples = await nativeSamples(result.nativeArchive);
  const start = Date.parse(result.memory.windowStart), end = Date.parse(result.memory.windowEnd);
  const active = samples.filter(row => Date.parse(row.timestamp) >= start && Date.parse(row.timestamp) <= end);
  assert.equal(active.length, 418);
  assert.ok(active.every(row => row.privateBytes !== null && row.privateBytes === row.processes.reduce((n, p) => n + p.privateBytes, 0)));
  assert.equal((Math.max(...active.map(row => row.privateBytes)) - result.blankBaseline.privateBytes) / 1048576, 89.328125);
  assert.equal(result.browserServicesDisabled, false);
  assert.deepEqual(result.forbiddenRequests, []);
  assert.ok(result.ownedRuntimeRemoved && result.serverCleanup.ownedRootAbsent);
  assert.equal(result.browserCleanup.status, "owned-observed-pids-absent");
  assert.equal(result.browserCleanup.rootKillAttempted, false);
  assert.deepEqual(result.protectedOriginalAfter, result.protectedOriginalBefore);
});

test("table-style pilot stops at the original blank gate and releases only its verified scratch", async () => {
  const pilot = await authenticated(pilotFile, pilotSha);
  assert.equal(pilot.executedHead, "b41353781cf0488106461e0c8ac94d0f0043755d");
  for (const file of ["workers/docx-table-style.ts", "workers/docx-html-conversion.ts", "scripts/qualify-docx-html.mjs", "scripts/lib/docx-row-span-fixtures.py"])
    readArchivedGitSource(pilot.executedHead, file, pilot.sourcePins[file]);
  assert.equal(pilot.status, "failed-not-acceptance");
  assert.match(pilot.failures[0], /Unchanged30s\/five-sample\/8s\/2% stable baseline unavailable/);
  assert.deepEqual(pilot.cases, []);
  assert.equal(pilot.requestCount, 0);
  assert.deepEqual(pilot.validatorControls.map(control => control.exitCode), [0, ...Array(17).fill(1)]);
  assert.equal(pilot.tableFixture.shadingDeclarations, 9);
  assert.equal(pilot.ownedRuntimeRemoved, undefined);
  assert.ok(pilot.serverCleanup.ownedRootAbsent);
  assert.deepEqual(pilot.protectedOriginalAfter, pilot.protectedOriginalBefore);
  assert.equal(pilot.protectedOriginalAfter.sha256, "31f36695b5b44c62125a9e4264e84dc085accd21c02cc3487aae597f54b9db34");
  const samples = await nativeSamples(pilot.nativeArchive);
  const { identity, observedPids } = pilot.browserCleanup;
  const held = await authenticated("evidence/2026-12-11T19-19-57-623Z-docx-table-style-owned-recovery.json",
    "88cc2251189729d7bc6bee2d3959ddc6a73ee5271ed664be53d735cb0598210e");
  const removed = await authenticated("evidence/2026-12-11T19-23-25-041Z-docx-table-style-owned-recovery.json",
    "d32aa08cbfda90700d92a06434a96810ec3559e4f071fe834a1556f35d6e145d");
  for (const r of [held, removed]) {
    assert.equal(r.source, pilotFile);
    assert.equal(r.sourceSHA, pilotSha);
    assert.equal(r.observedPids, 37);
    assert.ok(r.noForcedStop && r.originalFailedStatusUnchanged);
    for (const { current, ...replayed } of r.observations)
      assert.deepEqual(reconcileChromiumBirths({ identity, observedPids, samples, current }), replayed);
  }
  assert.equal(held.observations.at(-1).unresolved.length, 2);
  assert.equal(held.ownedScratchRemoved, false);
  assert.equal(removed.observations.at(-1).allObservedBirthsAbsent, true);
  assert.equal(removed.ownedScratchRemoved, true);
});

test("table-style retry still fails before any app request and recovers without acting on recycled PIDs", async () => {
  const file = "evidence/2026-12-11T19-24-02-699Z-docx-html-qualification.json";
  const digest = "4ff001b0189c1d4b4bde8cba27d1f01389ee623df9ac1d7b1c4c2fce0642b513";
  const retry = await authenticated(file, digest);
  for (const script of ["scripts/qualify-docx-html.mjs", "scripts/lib/graceful-owned-chromium-cleanup.mjs"])
    readArchivedGitSource(retry.executedHead, script, retry.sourcePins[script]);
  assert.equal(retry.executedHead, "72bfc12c84f17e50337f8bf033f820bc880461d8");
  assert.equal(retry.status, "failed-not-acceptance");
  assert.match(retry.failures[0], /Unchanged30s\/five-sample\/8s\/2% stable baseline unavailable/);
  assert.equal(retry.requestCount, 0);
  assert.deepEqual(retry.cases, []);
  assert.equal(retry.browserDataCleanupSkippedOutsideAppOrigin, true);
  assert.equal(retry.browserCleanup.gracefulClose.requestAttempted, true);
  assert.equal(retry.browserCleanup.rootKillAttempted, false);
  assert.equal(retry.ownedRuntimeRemoved, undefined);
  assert.equal(retry.serverCleanup.ownedRootAbsent, true);
  assert.deepEqual(retry.protectedOriginalAfter, retry.protectedOriginalBefore);
  assert.equal(retry.protectedOriginalAfter.sha256, "31f36695b5b44c62125a9e4264e84dc085accd21c02cc3487aae597f54b9db34");
  const samples = await nativeSamples(retry.nativeArchive);
  assert.equal(samples.length, 272);
  assert.ok(samples.every(sample => sample.privateBytes !== null && sample.processes.length &&
    sample.processes.reduce((total, process) => total + process.privateBytes, 0) === sample.privateBytes));
  assert.equal(Math.min(...samples.map(sample => sample.privateBytes)) / 1048576, 271.02734375);
  assert.equal(Math.max(...samples.map(sample => sample.privateBytes)) / 1048576, 514.671875);
  const recovered = await authenticated("evidence/2026-12-11T19-27-34-076Z-docx-table-style-owned-recovery.json",
    "cb2d0d250e9a9e4e7cba80c14b24e9dfc021f0ad7ab6a56a8d69637a1406d7c0");
  assert.equal(recovered.source, file);
  assert.equal(recovered.sourceSHA, digest);
  assert.ok(recovered.ownedScratchRemoved && recovered.noForcedStop && recovered.originalFailedStatusUnchanged);
  const { identity, observedPids } = retry.browserCleanup;
  const { current, ...replayed } = recovered.observations.at(-1);
  assert.equal(replayed.observedPidCount, 48);
  assert.equal(replayed.reused.length, 2);
  assert.equal(replayed.allObservedBirthsAbsent, true);
  assert.deepEqual(reconcileChromiumBirths({ identity, observedPids, samples, current }), replayed);
});

test("original blank startup reaches a real DOCX save, but the old misplaced reference rejects it", async () => {
  const file = "evidence/2026-12-12T00-26-12-156Z-docx-html-qualification.json";
  const r = await authenticated(file, "6965c47990a98e6b57bb546a1a900691dd756b3d9bfadb097bd9caed9217449e");
  assert.equal(r.executedHead, "b89b5f16cd68fd69f933c4608d2281e1318ba4d3");
  for (const file of ["scripts/qualify-docx-html.mjs", "scripts/lib/docx-row-span-fixtures.py", "workers/docx-html-conversion.ts"])
    readArchivedGitSource(r.executedHead, file, r.sourcePins[file]);
  assert.equal(r.status, "failed-not-acceptance");
  assert.ok(r.blankBaseline.stable && r.loadedIdle.stable && r.originalBlankNavigationUnchanged);
  assert.ok(r.startupReference.sameChromeVersion && r.startupReference.sameProductionWorker);
  assert.equal(r.startupReference.baselineReused, false);
  assert.deepEqual(r.cases.map(c => [c.kind, c.outputBytes, c.destinationObservation.actualFileHandle]), [["complete-unvalidated", 218450, true]]);
  assert.equal(r.savedTableCss, undefined);
  assert.equal(r.memory, undefined);
  assert.equal(r.failures.length, 1);
  assert.match(r.failures[0], /actual.events == expected.events/);
  const events = r.failures[0].split(/\r?\n/u).find(line => line.startsWith("AssertionError: ["));
  const style = sha("Style table checks"), tail = sha("tail Ω ".repeat(9000)), end = sha("After patch");
  assert.ok(events.indexOf(style) >= 0 && events.indexOf(style) < events.indexOf(tail) && events.indexOf(tail) < events.indexOf(end));
  const samples = await nativeSamples(r.nativeArchive);
  assert.ok(samples.some(sample => sample.timestamp === r.blankBaseline.lastTimestamp));
  assert.equal(r.browserCleanup.observedPids.length, 42);
  assert.deepEqual(r.browserCleanup.observations.at(-1).current, []);
  assert.ok(r.ownedRuntimeRemoved && r.serverCleanup.ownedRootAbsent);
  assert.deepEqual(r.protectedOriginalAfter, r.protectedOriginalBefore);
});

test("saved DOCX table-style colors, byte-identical recovery, and full-tree memory replay", async () => {
  const r = await authenticated("evidence/2026-12-12T00-29-48-751Z-docx-html-qualification.json",
    "dac39271cc4694d7cbbf909f8f643c339f23872fe39b4d1920bd4bea89e3d15a");
  assert.equal(r.executedHead, "2c690cfdef03ead2305dc26efc70b939bcbf4237");
  for (const file of ["scripts/qualify-docx-html.mjs", "scripts/lib/docx-row-span-fixtures.py", "workers/docx-html-conversion.ts",
    "workers/docx-outline.ts", "workers/docx-table-style.ts", "scripts/lib/graceful-owned-chromium-cleanup.mjs"])
    readArchivedGitSource(r.executedHead, file, r.sourcePins[file]);
  assert.equal(r.status, "passed-private-docx-table-style-shading-and-recovery-not-scaling-or-promotion");
  assert.ok(r.blankBaseline.stable && r.originalBlankNavigationUnchanged && r.startupReference.sameProductionWorker);
  assert.equal(r.startupReference.baselineReused, false);
  assert.deepEqual(r.cases.map(c => c.kind), ["complete", "complete", "complete", "payload-cancel", "write-error", "complete"]);
  for (const c of r.cases.filter(c => c.kind === "complete")) {
    assert.equal(c.outputBytes, 218450);
    assert.equal(c.validated.sha256, "b097d7698cea79e2095d70e63567c894101e916416c710680c997e2c880a0129");
    assert.equal(c.validated.tableCells, 19);
    assert.equal(c.validated.styleCellCases, 12);
    assert.deepEqual(c.validated.rowSpans, [2]);
    assert.deepEqual(c.validated.columnSpans, [2]);
    assert.equal(c.validated.rowSpanDigitsByteOffset, 712);
    assert.ok(c.validated.allTextAndPostPatchTailVerified && c.validated.styleCascadeAndFinalRowCssVerified);
    assert.ok(c.destinationObservation.actualFileHandle);
    assert.deepEqual([c.validated.styleFragmentStartByte, c.validated.styleFragmentEndByte], [145113, 146407]);
    assert.equal(c.metrics.peakPendingOperations, 1);
    assert.equal(c.metrics.maxWriteChunkBytes, 65536);
  }
  assert.deepEqual(r.savedTableCss, {
    colors: ["rgb(1, 2, 3)", "rgb(52, 86, 120)", "rgb(52, 86, 120)", "rgb(17, 34, 51)",
      "rgb(102, 119, 136)", "rgb(170, 187, 204)", "rgb(17, 34, 51)", "rgba(0, 0, 0, 0)",
      "rgb(170, 187, 204)", "rgb(68, 85, 102)", "rgb(68, 85, 102)", "rgb(85, 102, 119)"],
    windowBytes: 4096, start: 145113, end: 146407, physicallyReadBytes: 5390, fullOutputBuffered: false,
  });
  assert.equal(r.cases[3].armedMetrics.outputBytes, 1900544);
  assert.match(r.cases[4].message, /destination rejected a bounded write/);
  for (const c of r.cases.slice(3, 5)) assert.deepEqual(c.leftovers, []);
  assert.deepEqual(r.validatorControls.map(c => c.exitCode), [0, ...Array(18).fill(1)]);
  assert.equal(r.validatorControls.at(-1).name, "style-table-after-tail");
  const samples = await nativeSamples(r.nativeArchive);
  const active = samples.filter(row => Date.parse(row.timestamp) >= Date.parse(r.memory.windowStart) && Date.parse(row.timestamp) <= Date.parse(r.memory.windowEnd));
  assert.equal(active.length, 383);
  assert.ok(active.every(s => s.privateBytes !== null && s.processes.length && s.processes.reduce((sum, p) => sum + p.privateBytes, 0) === s.privateBytes));
  assert.equal(r.memory.unavailableSamples, 0);
  assert.equal((Math.max(...active.map(s => s.privateBytes)) - r.blankBaseline.privateBytes) / 1048576, 109.5390625);
  assert.equal(r.memory.incrementalPrivateMiB, 109.5390625);
  assert.equal(Math.max(...r.cases.flatMap(c => c.smallRunMemory ? [c.smallRunMemory.cleanupDeltaFromLoadedMiB] : [])), 50.31640625);
  assert.deepEqual(r.failures, []);
  assert.deepEqual(r.forbiddenRequests, []);
  assert.equal(r.browserCleanup.observedPids.length, 41);
  assert.equal(r.browserCleanup.status, "owned-observed-pids-absent");
  assert.equal(r.browserCleanup.rootKillAttempted, false);
  assert.ok(r.ownedRuntimeRemoved && r.serverCleanup.ownedRootAbsent);
  assert.deepEqual(r.protectedOriginalAfter, r.protectedOriginalBefore);
  for (const flag of ["headed", "nativePickerVerified", "nativeConversionUsed", "publicPromotion", "largeFileScalingVerified", "speedImprovementProven"])
    assert.equal(r[flag], false);
});
