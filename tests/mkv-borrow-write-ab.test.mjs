import assert from "node:assert/strict";
import test from "node:test";
import { mkvBorrowWriteAbOrder, summarizeMkvBorrowWriteAb } from "../scripts/lib/mkv-suspension-ab.mjs";
import { privateMkvHeaderPackageLayout } from "../scripts/verify-mkv-hevc-header-reproduction.mjs";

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
