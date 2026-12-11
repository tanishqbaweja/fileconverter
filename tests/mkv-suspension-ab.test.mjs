import test from "node:test";
import assert from "node:assert/strict";
import { mkvInputWindowAbOrder, mkvSuspensionAbOrder, summarizeMkvInputWindowAb, summarizeMkvSuspensionAb } from "../scripts/lib/mkv-suspension-ab.mjs";
import { privateMkvHeaderPackageLayout } from "../scripts/verify-mkv-hevc-header-reproduction.mjs";

const pin = c => c.repeat(64);
const fixture = { sha256: pin("f"), bytes: 141000000 };
const layout = privateMkvHeaderPackageLayout();
function arms() {
  return mkvSuspensionAbOrder.map((suspensionMode, i) => ({
    suspensionMode, status: "passed-loop-source-fidelity-control", ownedRuntimeRemoved: true,
    browserCleanup: { status: "owned-observed-pids-absent" },
    fixtureSha256: fixture.sha256, forbiddenRequests: [],
    memory: { incrementalPrivateMiB: [220, 211, 212, 225][i], cleanupAboveIdleMiB: 61, validSamples: 62, unavailableSamples: 0 },
    productionPageBinding: { sha256: pin("a") }, releaseWorker: { sha256: pin("b") },
    mediaInspection: { sha256: pin("c") },
    staticPackage: { browserResponseBodiesOverridden: 0, assets: [
      ["within-direct.mjs", suspensionMode === "jspi" ? "1" : "2"],
      ["within-direct.wasm", suspensionMode === "jspi" ? "3" : "4"], ["LICENSE.ffmpeg-lgpl3", "d"],
    ].map(([name, c]) => ({ relative: layout[name], sha256: pin(c) })) },
    cases: [{ state: "complete", outputRemoved: true, selection: { selectedFileBytes: fixture.bytes },
      conversionMemory: { incrementalPrivateMiB: [217, 209, 210, 222][i], validSamples: 20, unavailableSamples: 0 },
      metrics: { elapsedMs: [2100, 2000, 2200, 2400][i], outputBytes: 142000000 },
      validation: { outputSha256: pin("e"), candidateGate: { passed: true }, completeDecodedVideoAndPcmEqual: i === 0 } }],
  }));
}

test("reports both counterbalanced pairs without promoting or ordering a scale run", () => {
  const result = summarizeMkvSuspensionAb(arms(), fixture);
  assert.equal(result.comparable, true);
  assert.equal(result.candidateFasterByAtLeast5PercentInBothPairs, false);
  assert.equal(result.candidateLowerMemoryInBothPairs, true);
  assert.deepEqual(result.pairs.map(p => p.incrementalPrivateDeltaMiB), [-8, -12]);
  assert.equal(result.candidateWorstPeakMiB, 210);
  assert.equal(result.observations[2].monitoredWindowPeakMiB, 212);
  assert.equal(result.publicAcceptance, false);
});

test("withholds paired metrics on an incomplete, over-budget, missing-sample or unvalidated run", () => {
  for (const mutate of [
    a => a.pop(),
    a => { a[2].memory.incrementalPrivateMiB = 250.01; },
    a => { a[2].memory.cleanupAboveIdleMiB = 96.01; },
    a => { a[2].memory.unavailableSamples = null; },
    a => { a[2].cases[0].conversionMemory.unavailableSamples = 1; },
    a => { a[2].cases[0].conversionMemory.validSamples = 4; },
    a => { a[2].cases[0].conversionMemory.incrementalPrivateMiB = 250.01; },
    a => { a[2].cases[0].validation.candidateGate.passed = false; },
    a => { a[2].cases[0].outputRemoved = false; },
    a => { a[2].cases[0].selection.selectedFileBytes--; },
    a => { a[2].cases = []; },
    a => { a[2].staticPackage.assets[1].relative = "unbound/within-direct.wasm"; },
    a => { a[2].browserCleanup.status = "owned-observed-pids-not-proven-absent"; },
  ]) {
    const cases = arms();
    mutate(cases);
    const result = summarizeMkvSuspensionAb(cases, fixture);
    assert.equal(result.comparable, false);
    assert.equal(result.pairs, undefined);
  }
});

test("rejects a changed output, production build, native repeat or order", () => {
  for (const mutate of [
    a => { a[1].cases[0].validation.outputSha256 = pin("0"); },
    a => { a[1].productionPageBinding.sha256 = pin("0"); },
    a => { a[2].staticPackage.assets[1].sha256 = pin("0"); },
    a => { [a[1], a[3]] = [a[3], a[1]]; },
    a => { a[0].cases[0].validation.completeDecodedVideoAndPcmEqual = false; },
  ]) {
    const cases = arms();
    mutate(cases);
    assert.throws(() => summarizeMkvSuspensionAb(cases, fixture));
  }
});

test("window experiment binds both arms to the same native code and exact content oracle", () => {
  const cases = arms();
  for (const [index, a] of cases.entries()) {
    a.suspensionMode = "jspi";
    a.staticPackage.assets = structuredClone(cases[1].staticPackage.assets);
    a.inputWindowMode = mkvInputWindowAbOrder[index];
    if (a.inputWindowMode === "window") a.cases[0].metrics.mkvInputWindow = {
      limitBytes: 8388608, maximumBlobSpanBytes: 8388608, maximumReadBytes: 262144, boundaryReopens: 12, readCalls: 99,
    };
  }
  const oracle = { outputSha256: pin("e"), outputBytes: 142000000 };
  const result = summarizeMkvInputWindowAb(cases, fixture, oracle);
  assert.equal(result.comparable, true);
  assert.equal(result.candidateCleanupLowerInBothPairs, false);
  assert.equal(result.publicAcceptance, false);
  assert.throws(() => summarizeMkvInputWindowAb(cases, fixture, { ...oracle, outputBytes: 142000001 }));
  const unbounded = structuredClone(cases);
  unbounded[1].cases[0].metrics.mkvInputWindow.maximumBlobSpanBytes++;
  assert.equal(summarizeMkvInputWindowAb(unbounded, fixture, oracle).comparable, false);
  cases[1].staticPackage.assets[1].sha256 = pin("9");
  cases[2].staticPackage.assets[1].sha256 = pin("9");
  assert.throws(() => summarizeMkvInputWindowAb(cases, fixture, oracle), /same native code/);
});
