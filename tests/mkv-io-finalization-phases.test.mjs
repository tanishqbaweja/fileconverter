import assert from "node:assert/strict";
import test from "node:test";
import { describeIoFinalization } from "../scripts/lib/mkv-io-finalization-phases.mjs";

const mib = 1048576;
const epoch = 1796970000000;
const iso = offset => new Date(epoch + offset).toISOString();
const row = (sequence, offset, rootMiB, childMiB) => ({
  sequence, timestamp: iso(offset), privateBytes: (rootMiB + childMiB) * mib,
  processes: [
    { pid: 10, parentPid: 1, createdAt: iso(-1000), creationFileTime: "134414430000000000", type: "browser", privateBytes: rootMiB * mib },
    { pid: 11, parentPid: 10, createdAt: iso(-100), creationFileTime: "134414430000001000", type: "renderer", privateBytes: childMiB * mib },
  ],
});

function run(mode = "commit") {
  const phases = [
    row(1, 0, 55, 150), row(3, 4000, 71, 151), row(4, 6000, 76, 151),
    row(5, 8000, 77, 152), row(6, 10000, 74, 143),
  ];
  const samples = [phases[0], ...Array.from({ length: 33 }, (_, i) => row(10 + i, 100 + i * 100, 66, 140)), ...phases.slice(1)];
  const stable = r => ({ stable: true, lastTimestamp: r.timestamp, privateBytes: r.privateBytes });
  return { samples, arm: {
    mode, identity: { pid: 10 }, hostStart: epoch + 50, gateEnded: epoch + 10000,
    blank: { privateBytes: 180 * mib },
    io: { start: epoch + 100, committed: mode === "commit", finalizationWindow: { operation: mode, started: epoch + 4100, ended: epoch + 4250 } },
    prepared: { at: epoch + 3500 }, validationWindow: { started: epoch + 6100, ended: epoch + 6200 },
    unlinkWindow: { started: epoch + 8100, ended: epoch + 8200 },
    ...Object.fromEntries(["loaded", "preFinalization", "postFinalization", "postValidation", "cleanup"].map((name, index) => [name, stable(phases[index])])),
  } };
}

test("keeps phase endpoint browser bytes distinct from whole-tree stable values", () => {
  for (const mode of ["commit", "abort"]) {
    const { arm, samples } = run(mode);
    const result = describeIoFinalization(arm, samples);
    assert.equal(result.diagnosticOnly, true);
    assert.equal(result.endpointRootIsNotMetric, true);
    assert.equal(result.fullWindowPeakMiB, 49);
    assert.equal(result.validSamples, 37);
    assert.deepEqual(result.phases.map(p => p.browserDeltaFromPreviousMiB), [null, 16, 5, 1, -3]);
    assert.deepEqual(result.phases.map(p => p.treeStableDeltaFromLoadedMiB), [0, 17, 22, 24, 12]);
  }
});

test("refuses reordered operations, substituted process births, and hidden process bytes", () => {
  for (const mutate of [
    a => { a.arm.prepared.at = epoch + 5000; },
    a => { a.samples.at(-1).processes[0].creationFileTime = "134414430000100000"; },
    a => { a.samples.at(-1).privateBytes += 1; },
    a => { a.arm.io.committed = false; },
  ]) {
    const { arm, samples } = run();
    mutate({ arm, samples });
    assert.throws(() => describeIoFinalization(arm, samples));
  }
});
