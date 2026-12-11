import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createHeadroomReport, headroomReportPath } from "../scripts/report-mkv-repeat-change-headroom.mjs";
import { replayRepeatChangeHeadroom } from "../scripts/lib/mkv-repeat-change-headroom.mjs";

const mib = 1048576;
const timestamp = ms => new Date(ms).toISOString();
const processSample = (pid, birthNumber, privateMiB) => ({ pid, parentPid: 10,
  createdAt: `2026-12-11T12:00:00.000000${birthNumber}Z`, creationFileTime: `13441450200000000${birthNumber}`,
  privateBytes: privateMiB * mib });
const row = (sequence, processes) => ({ sequence, timestamp: timestamp(sequence), processes,
  privateBytes: processes ? processes.reduce((sum, p) => sum + p.privateBytes, 0) : null });

test("counterfactual uses simultaneous rows and never credits unknown, new, or recycled process births", () => {
  const renderer = processSample(20, 1, 10), reused = processSample(20, 2, 240), newcomer = processSample(40, 1, 60);
  const unknown = processSample(30, 1, 20);
  const records = [renderer, newcomer].map(p => ({ ...p, status: "classified", attempts: 1, error: null, type: "renderer", utilitySubtype: null, sandboxType: null }));
  const capture = { records, globalError: null, classificationPrecisionNanoseconds: 1000, acceptanceMetric: false,
    memoryFormulaChanged: false, processesExcluded: false, primarySamplesMutated: false };
  const samples = [row(0, [renderer, unknown]), row(1, [{ ...renderer, privateBytes: 280 * mib }, unknown]),
    row(2, [reused, newcomer, unknown]), row(3, null)];
  const config = { samples, window: { start: 1, end: 3 }, originalBlankBytes: 30 * mib, loadedAt: timestamp(0),
    capture, imaginedCutBytes: 24 * mib };
  const r = replayRepeatChangeHeadroom(config);
  assert.equal(r.recordedPeak.actualIncrementBytes / mib, 290);
  assert.equal(r.recordedPeak.sequence, 2);
  assert.equal(r.recordedPeak.knownIdleRendererGrowthBytes, 0);
  assert.equal(r.hypotheticalIdleRendererOnly.peak.hypotheticalResidualBytes / mib, 290);
  assert.equal(r.hypotheticalIdleRendererOnly.highestRequiredPermille, null);
  assert.equal(r.imaginedUniformCut.remainingPeakOverLimitBytes / mib, 16);
  assert.equal(r.overLimitSamples, 2);
  assert.equal(r.hypotheticalIdleRendererOnly.overLimitSamples, 1);
  assert.equal(r.unavailableSamples, 1);
  assert.throws(() => replayRepeatChangeHeadroom({ ...config, capture: { ...capture, records: [] } }), /No birth-proven loaded renderers/);
  assert.throws(() => replayRepeatChangeHeadroom({ ...config, samples: [...samples, row(0, [renderer])] }), /Exact loaded-idle endpoint/);
  assert.throws(() => replayRepeatChangeHeadroom({ ...config, samples: [...samples, { ...row(4, [renderer]), privateBytes: mib }],
    window: { start: 1, end: 4 } }), /Process sum does not match/);
});

test("four authentic failures still fail, and the best-case renderer-only envelope cannot cover December Chrome", async () => {
  const bytes = await readFile(new URL(`../${headroomReportPath}`, import.meta.url));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), "62c6a8ff3d7df5a84d565678781b4779fd243d058f5074bcf1fc78ea6a6be429");
  const report = await createHeadroomReport();
  assert.deepEqual(report, JSON.parse(bytes));
  for (const key of ["acceptanceMetricChanged", "archivedSamplesMutated", "processesExcludedFromAcceptance", "browserLaunched"]) assert.equal(report[key], false);
  assert.deepEqual(report.traces.map(r => [r.browser, r.failedJob, r.validSamples, r.unavailableSamples,
    r.recordedPeak.actualIncrementBytes / mib, r.imaginedUniformCut.remainingPeakOverLimitBytes / mib,
    r.hypotheticalIdleRendererOnly.peak.hypotheticalResidualBytes / mib, r.hypotheticalIdleRendererOnly.overLimitSamples,
    r.hypotheticalIdleRendererOnly.highestRequiredPermille]), [
    ["chrome", 3, 113, 0, 250.78125, 0, 51.70703125, 0, 4],
    ["chrome", 2, 65, 1, 343.39453125, 69.39453125, 316.77734375, 9, 4453],
    ["edge", 1, 1337, 3, 303.0390625, 29.0390625, 185.53125, 0, 448],
    ["brave", 1, 889, 0, 307.49609375, 33.49609375, 193.0546875, 0, 503],
  ]);
  assert.equal(report.traces[1].recordedPeak.sequence, 1661);
  assert.equal(report.traces[1].hypotheticalIdleRendererOnly.peak.sequence, 1665);
});
