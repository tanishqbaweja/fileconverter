import assert from "node:assert/strict";
import { sameChromiumBirth } from "./replay-chromium-burst-role.mjs";

const mib = 1048576;
const timestamp = s => Date.parse(s.lastTimestamp);

// Compare phase endpoints bearing the same browser birth. Stable medians
// remain whole-tree figures; per-process values are actual endpoint samples.
export function describeIoFinalization(arm, samples) {
  const phases = ["loaded", "preFinalization", "postFinalization", "postValidation", "cleanup"];
  assert.ok(["commit", "abort"].includes(arm.mode));
  assert.equal(arm.io.finalizationWindow.operation, arm.mode);
  assert.equal(arm.io.committed, arm.mode === "commit");
  assert.equal(arm.gateEnded, timestamp(arm.cleanup));
  const { started, ended } = arm.io.finalizationWindow;
  const order = [timestamp(arm.loaded), arm.hostStart, arm.io.start, arm.prepared.at, timestamp(arm.preFinalization),
    started, ended, timestamp(arm.postFinalization), arm.validationWindow.started, arm.validationWindow.ended,
    timestamp(arm.postValidation), arm.unlinkWindow.started, arm.unlinkWindow.ended, timestamp(arm.cleanup)];
  assert.ok(order.every((value, index) => Number.isFinite(value) && (index === 0 || value >= order[index - 1])), "File observation order changed");
  const valid = row => Number.isSafeInteger(row.privateBytes) && row.privateBytes > 0 && Array.isArray(row.processes);
  const captured = phases.map(name => {
    assert.ok(arm[name].stable);
    const row = samples.find(s => s.timestamp === arm[name].lastTimestamp && valid(s));
    assert.ok(row);
    const roots = row.processes.filter(p => p.pid === arm.identity.pid);
    assert.equal(roots.length, 1);
    assert.equal(roots[0].type, "browser");
    return { name, row, root: roots[0] };
  });
  const [loaded] = captured;
  const whole = samples.filter(s => Date.parse(s.timestamp) >= arm.hostStart && Date.parse(s.timestamp) <= arm.gateEnded);
  const measured = whole.filter(valid);
  assert.ok(measured.length >= 30);
  for (const row of measured) assert.equal(row.processes.reduce((n, p) => n + p.privateBytes, 0), row.privateBytes);
  const peak = measured.reduce((a, b) => a.privateBytes >= b.privateBytes ? a : b);
  return { diagnosticOnly: true, endpointRootIsNotMetric: true, observationOrderPreserved: true,
    fullWindowPeakMiB: (peak.privateBytes - arm.blank.privateBytes) / mib,
    peakSequence: peak.sequence, validSamples: measured.length, unavailableSamples: whole.length - measured.length,
    phases: captured.map(({ name, row, root }, index) => {
      assert.ok(sameChromiumBirth(loaded.root, root), "Different browser birth at observed phase");
      return { name, sequence: row.sequence, timestamp: row.timestamp,
        browserPrivateMiB: root.privateBytes / mib,
        browserDeltaFromLoadedMiB: (root.privateBytes - loaded.root.privateBytes) / mib,
        browserDeltaFromPreviousMiB: index === 0 ? null : (root.privateBytes - captured[index - 1].root.privateBytes) / mib,
        treeStableDeltaFromLoadedMiB: (arm[name].privateBytes - arm.loaded.privateBytes) / mib };
    }) };
}
