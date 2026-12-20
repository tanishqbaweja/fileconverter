import assert from "node:assert/strict";
import test from "node:test";
import { replayMovSeries, replayRejectedMovRepeats } from "../scripts/lib/replay-hevc-mov-series.mjs";
import { matchMovControl } from "../scripts/lib/check-hevc-mov-repeats.mjs";

test("repeat evidence cannot cross browser, engine, app, input or process identities", () => {
  const control = { browser: { version: "exact" }, browserBirth: { createdAt: "first" }, staged: { build: { pin: 1 } },
    originalBefore: { bytes: 2958573265 }, sourcePins: { "workers/media-remux.ts": 1 }, fullJob: {} };
  const actual = { ...control, browserBirth: { createdAt: "second" } };
  assert.equal(matchMovControl(control, actual), control.fullJob);
  for (const override of [{ browser: {} }, { browserBirth: control.browserBirth }, { staged: { build: {} } },
    { originalBefore: { bytes: 1 } }, { sourcePins: {} }])
    assert.throws(() => matchMovControl(control, { ...actual, ...override }));
});

test("a failed third MOV must retain the active and cleanup breaches and the unclassified child", async () => {
  const { report: r, rejected: stop } = await replayRejectedMovRepeats();
  assert.deepEqual([stop.samples, stop.over, stop.peakMiB], [295, 9, 329.30859375]);
  assert.deepEqual([stop.child.type, stop.child.atPeakMiB, stop.child.atCleanupEndpointMiB], [null, 132.08203125, 240.54296875]);
  assert.equal(r.jobs[2].cleanupAboveIdleMiB, 274.359375);
});

test("both complete saves after real MOV interruptions match the independently decoded control", async () => {
  const { report } = await replayMovSeries("evidence/2026-12-20T20-07-27-735Z-mkv-hevc-mov-recovery.json",
    "56a537db1322795935f1a45b888919410bf3246478b9961f79badf67ec79d7f1", true);
  assert.equal(report.jobs[0].acknowledged, 45374928);
  assert.equal(report.jobs[0].metrics.outputBytes, 65857098);
  assert.equal(Math.max(...report.jobs.map(j => j.memory.incrementalPrivateMiB)), 171.4609375);
});
