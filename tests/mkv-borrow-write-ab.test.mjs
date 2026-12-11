import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { mkvBorrowWriteAbOrder, summarizeMkvBorrowWriteAb } from "../scripts/lib/mkv-suspension-ab.mjs";
import { summarizeProtectedWindow } from "../scripts/lib/mkv-protected-repeat-contract.mjs";
import { privateMkvHeaderPackageLayout } from "../scripts/verify-mkv-hevc-header-reproduction.mjs";
import { readArchivedGitSource } from "./helpers/archived-git-source.mjs";

const read = name => readFile(new URL(`../${name}`, import.meta.url));
const sha = value => createHash("sha256").update(value).digest("hex");
const smallFile = "evidence/2026-12-11T18-43-25-902Z-mkv-unshared-borrow-small.json";
const smallSha = "ff57ab4d1aa6a36384503aa9bfa5f5928790195ce5beeebbb7ceee54c908dcd9";
const executedHead = "6aa2df3ec1d929016fcbcf93dfcfbedec6343740";

async function replayNative(arm) {
  const zipped = await read(arm.archive.file), native = gunzipSync(zipped, { maxOutputLength: 8 * 1048576 });
  assert.equal(sha(zipped), arm.archive.sha256);
  assert.equal(sha(native), arm.archive.decodedSha256);
  const rows = JSON.parse(native);
  assert.ok(rows.filter(row => row.privateBytes !== null).every(row => row.processes.reduce((n, p) => n + p.privateBytes, 0) === row.privateBytes));
  return rows;
}

const fixture = { bytes: 142615516, sha256: "f".repeat(64) };
const output = { outputBytes: 142687663, outputSha256: "e".repeat(64) };
const make = () => mkvBorrowWriteAbOrder.map((strategy, index) => ({
  suspensionMode: "jspi", writeTransferMode: strategy, status: "passed-loop-source-fidelity-control",
  ownedRuntimeRemoved: true, browserCleanup: { status: "owned-observed-pids-absent" },
  memory: { validSamples: 50, unavailableSamples: 0, incrementalPrivateMiB: 100, cleanupAboveIdleMiB: 33 },
  productionPageBinding: { sha256: "a".repeat(64) }, releaseWorker: { sha256: "b".repeat(64) },
  mediaInspection: { sha256: "c".repeat(64) },
  staticPackage: { assets: Object.values(privateMkvHeaderPackageLayout()).map(relative => ({ relative, sha256: "d".repeat(64) })),
    browserResponseBodiesOverridden: 0 },
  forbiddenRequests: [], fixtureSha256: fixture.sha256,
  cases: [{
    selection: { selectedFileBytes: fixture.bytes }, state: "complete", outputRemoved: true,
    validation: { candidateGate: { passed: true }, outputSha256: output.outputSha256 },
    conversionMemory: { validSamples: 12, unavailableSamples: 0, incrementalPrivateMiB: [110, 95, 100, 102][index] },
    metrics: { outputBytes: output.outputBytes, elapsedMs: [1100, 1000, 950, 1000][index], sharedArrayBufferBytes: 4,
      mkvOutputTransfer: { strategy, copiedBytes: strategy === "copy" ? output.outputBytes + 8 : 0,
        borrowedBytes: strategy === "borrow" ? output.outputBytes + 8 : 0 } },
  }],
}));

test("borrow comparison accepts only counterbalanced exact work with the same compiled assets and strict whole-tree gates", () => {
  const r = summarizeMkvBorrowWriteAb(make(), fixture, output);
  assert.ok(r.comparable && r.candidateFasterByAtLeast5PercentInBothPairs && r.candidateLowerMemoryInBothPairs);
  assert.equal(r.publicAcceptance, false);
  assert.equal(r.pairs[1].elapsedRatio, 0.95);
  const differentCore = make();
  differentCore[1].staticPackage.assets[0].sha256 = "a".repeat(64);
  assert.throws(() => summarizeMkvBorrowWriteAb(differentCore, fixture, output));
  const differentBytes = make();
  differentBytes[1].cases[0].metrics.mkvOutputTransfer.borrowedBytes++;
  assert.throws(() => summarizeMkvBorrowWriteAb(differentBytes, fixture, output), /same write workload/);
  const failedCleanup = make();
  failedCleanup[2].memory.cleanupAboveIdleMiB = 97;
  assert.equal(summarizeMkvBorrowWriteAb(failedCleanup, fixture, output).comparable, false);
  const leakedCopy = make();
  leakedCopy[1].cases[0].metrics.mkvOutputTransfer.copiedBytes = 1;
  assert.equal(summarizeMkvBorrowWriteAb(leakedCopy, fixture, output).comparable, false);
});

test("headless borrowed-write recovery proves zero app copy without changing the small remux bytes", async () => {
  const bytes = await read(smallFile);
  assert.equal(sha(bytes), smallSha);
  const r = JSON.parse(bytes), [a] = r.arms, b = r.experimentalSuspensionCandidate;
  assert.equal(r.executedHead, executedHead);
  for (const name of ["app/converter/ConverterApp.tsx", "lib/conversion-protocol.ts", "workers/conversion.worker.ts", "workers/mkv-corrected-direct-output.ts", "scripts/qualify-mkv-direct-reuse.mjs"])
    readArchivedGitSource(r.executedHead, name, r.sourcePins[name]);
  assert.equal(r.status, "passed-private-brave-unshared-jspi-borrow-small");
  assert.deepEqual(r.failures, []);
  assert.deepEqual(b.actualBuild.wasmMemory, [{ imported: true, initialPages: 384, maximumPages: 1024, shared: false }]);
  assert.equal(b.actualBuild.job.GITHUB_RUN_ID, "48770883256");
  assert.equal(b.usesUnchangedOwnedWriterCopy, false);
  assert.deepEqual(a.cases.map(c => c.state), ["complete", "cancelled", "complete", "error", "complete"]);
  for (const c of a.cases) {
    assert.ok(c.destination.borrowedWrites && c.destination.realFileHandle && c.outputRemoved);
    assert.equal(c.metrics.sharedArrayBufferBytes, 4);
    assert.equal(c.metrics.mkvOutputTransfer.strategy, "borrow");
    assert.equal(c.metrics.mkvOutputTransfer.copiedBytes, 0);
    assert.equal(c.metrics.peakPendingOperations, 1);
    assert.equal(c.metrics.pendingOperations, 0);
    if (c.state === "complete") {
      assert.ok(c.validation.completeEncodedStreamHashesEqual && c.validation.completeDecodedVideoAndPcmEqual);
      assert.equal(c.metrics.mkvOutputTransfer.borrowedBytes, 11894121);
      assert.equal(c.validation.outputSha256, "19adadcc74ba2a2acde01de262303ba2dcc43035de371999160c115eb7d750e9");
    }
  }
  assert.equal(a.cases[1].cancellationBefore.outputBytes, 10907600);
  assert.equal(a.cases[3].metrics.mkvOutputTransfer.borrowedBytes, 3727);
  assert.match(a.cases[3].error, /destination rejected a bounded write/);
  assert.deepEqual(a.engineResponses, { module: 5, wasm: 5 });
  const rows = await replayNative(a), measured = summarizeProtectedWindow(rows, a.memory, a.blank.privateBytes);
  assert.equal(rows.length, 477);
  for (const field of ["peak", "validSamples", "unavailableSamples", "incrementalPrivateMiB"])
    assert.deepEqual(measured[field], a.memory[field]);
  assert.equal(measured.validSamples, 297);
  assert.equal(measured.unavailableSamples, 0);
  assert.equal(measured.incrementalPrivateMiB, 216.28125);
  assert.equal((a.cleanupStable.privateBytes - a.loaded.privateBytes) / 1048576, 72.92578125);
  assert.deepEqual(a.forbiddenRequests, []);
  assert.equal(a.browserCleanup.rootKillAttempted, false);
  assert.equal(a.birthCleanup.observedPidCount, 27);
  assert.ok(a.birthCleanup.allObservedBirthsAbsent && a.birthCleanup.noProcessesKilled && a.birthCleanup.unresolved.length === 0);
  assert.ok(a.serverCleanup.ownedRootAbsent && a.ownedRuntimeRemoved && r.fixtureRuntimeRemoved && r.toolDownloadRemoved);
  assert.deepEqual(r.originalAfter, r.originalBefore);
  for (const flag of ["headed", "browserServicesDisabled", "nativeConversionUsed", "originalMediaSelected", "speedGainProven", "publicAcceptance"])
    assert.equal(r[flag], false, flag);
});

test("the real matched borrowed-write result records mixed speed and peak-memory outcomes without relaxing any gate", async () => {
  const bytes = await read("evidence/2026-12-11T18-46-13-139Z-mkv-unshared-borrow-write-ab.json");
  assert.equal(sha(bytes), "a64c43e6eed49b4d3dbb5d853dd5de0347b3e5e655f70219efde4b4cc4b68ead");
  const r = JSON.parse(bytes);
  assert.equal(r.executedHead, executedHead);
  assert.equal(r.status, "completed-private-brave-unshared-borrow-write-ab-not-scale-or-public-acceptance");
  assert.deepEqual(r.borrowWriteAb.smallRecovery, { file: smallFile, sha256: smallSha });
  assert.deepEqual(r.arms.map(a => a.writeTransferMode), mkvBorrowWriteAbOrder);
  assert.equal(r.fixture.sha256, "bf51f5ec97ebfb1d901d5c5492cf7a12a4f6756c8b577249481062734754ef3b");
  assert.equal(r.fixture.bytes, 142615516);
  for (const file of ["scripts/lib/mkv-suspension-ab.mjs", "scripts/qualify-mkv-direct-reuse.mjs", "workers/mkv-corrected-direct-output.ts"])
    readArchivedGitSource(r.executedHead, file, r.sourcePins[file]);
  const oracle = r.borrowWriteAb.outputOracle;
  assert.deepEqual({ outputBytes: oracle.outputBytes, outputSha256: oracle.outputSha256 }, {
    outputBytes: 142687663, outputSha256: "0bdeb092bc39da25ad379a2783d82da7bdc352e3f873cd4528fc1d8e4dada0c0",
  });
  assert.equal(sha(await read(oracle.file)), oracle.sha256);
  const paired = summarizeMkvBorrowWriteAb(r.arms, r.fixture, oracle);
  assert.deepEqual(paired, r.borrowWriteAb.result);
  assert.ok(paired.comparable && paired.candidateCleanupLowerInBothPairs);
  assert.equal(paired.candidateFasterByAtLeast5PercentInBothPairs, false);
  assert.equal(paired.candidateLowerMemoryInBothPairs, false);
  assert.deepEqual(paired.pairs.map(p => p.incrementalPrivateDeltaMiB), [0.4609375, -31.63671875]);
  assert.deepEqual(paired.pairs.map(p => p.cleanupDeltaMiB), [-14.70703125, -3.46484375]);
  assert.deepEqual(paired.observations.map(p => Math.round(p.elapsedMs)), [2486, 2584, 2022, 4842]);
  assert.equal(paired.publicAcceptance, false);
  assert.equal(r.speedGainProven, false);
  const rowCounts = [], activeCounts = [];
  for (const a of r.arms) {
    const rows = await replayNative(a), [job] = a.cases, { clickStartedAt, terminalObservedAt } = job.inputLifecycleWindow;
    const active = summarizeProtectedWindow(rows, { start: clickStartedAt, end: terminalObservedAt }, a.blank.privateBytes);
    assert.deepEqual(job.conversionMemory, active);
    assert.equal(active.unavailableSamples, 0);
    activeCounts.push(active.validSamples);
    rowCounts.push(rows.length);
    assert.equal((a.cleanupStable.privateBytes - a.loaded.privateBytes) / 1048576, a.memory.cleanupAboveIdleMiB);
    assert.ok(job.outputRemoved && a.ownedRuntimeRemoved && a.serverCleanup.ownedRootAbsent);
    assert.equal(a.browserCleanup.status, "owned-observed-pids-absent");
    assert.equal(a.browserCleanup.rootKillAttempted, false);
    assert.deepEqual(a.forbiddenRequests, []);
  }
  assert.deepEqual(activeCounts, [24, 24, 19, 45]);
  assert.deepEqual(rowCounts, [377, 492, 446, 402]);
  assert.ok(r.toolDownloadRemoved && r.fixtureRuntimeRemoved);
  assert.deepEqual(r.originalAfter, r.originalBefore);
  assert.equal(r.publicAcceptance, false);
});
