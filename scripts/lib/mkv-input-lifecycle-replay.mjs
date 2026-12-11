// Sub-windows describe observations, never substitute for the original gate.
import assert from "node:assert/strict";
import { reconcileNativeBirthRole } from "./native-birth-role.mjs";

const mib = 1048576;
const phaseNames = ["startup", "native", "reader-release", "writer-or-ui-terminal", "output-validation-and-removal"];

export function replayMkvInputLifecycle(arm, rows) {
  assert.ok(arm.inputLifecycleTrace?.phaseEvidenceIsNotAcceptance && arm.cases.length <= 5);
  assert.ok(rows.length <= 3000 && arm.inputLifecycleTrace.workers.length <= 16);
  assert.equal(arm.blank.stable, true);
  const time = row => Date.parse(row.timestamp);
  const completedAt = row => Date.parse(row.completedAt);
  assert.ok(rows.every((row, index) => Number.isFinite(time(row)) && completedAt(row) >= time(row) &&
    (index === 0 || time(row) >= time(rows[index - 1]))));
  const valid = row => row.privateBytes !== null && Array.isArray(row.processes);
  for (const row of rows.filter(valid)) assert.equal(row.processes.reduce((n, p) => n + p.privateBytes, 0), row.privateBytes);
  const { start, end } = arm.memory;
  const active = rows.filter(row => time(row) >= start && time(row) <= end);
  const accepted = active.filter(valid);
  const peak = accepted.reduce((a, b) => a.privateBytes >= b.privateBytes ? a : b);
  assert.deepEqual(peak, arm.memory.peak);
  assert.equal(accepted.length, arm.memory.validSamples);
  assert.equal(active.length - accepted.length, arm.memory.unavailableSamples);
  assert.equal((peak.privateBytes - arm.blank.privateBytes) / mib, arm.memory.incrementalPrivateMiB);

  const windows = [];
  let previousEnd = null;
  const jobs = arm.cases.map((job, index) => {
    const host = job.inputLifecycleWindow, native = job.metrics?.mkvInputLifecycle;
    if (!host || !native) return { job: index + 1, state: job.state ?? null, observed: false };
    const limits = [host.clickStartedAt, native.nativeReadyAt, native.nativeSettledAt, native.inputFinalizedAt, host.terminalObservedAt, host.outputRemovedAt];
    let phases = [];
    if (limits.every(Number.isSafeInteger)) {
      assert.ok(limits.every((value, i) => i === 0 || value >= limits[i - 1]));
      assert.ok(previousEnd === null || limits[0] >= previousEnd);
      previousEnd = limits.at(-1);
      phases = phaseNames.map((phase, i) => {
        const left = limits[i], right = limits[i + 1];
        windows.push({ job: index + 1, phase, start: left, end: right });
        // Samples whose process walk straddles a boundary are still counted
        // in the original primary window but not assigned to a diagnostic stage.
        const samples = rows.filter(row => time(row) >= left && time(row) < right && completedAt(row) < right);
        const available = samples.filter(valid);
        return { phase, durationMs: right - left, validSamples: available.length, unavailableSamples: samples.length - available.length,
          peakIncrementalPrivateMiB: available.length ? (Math.max(...available.map(row => row.privateBytes)) - arm.blank.privateBytes) / mib : null };
      });
    }
    return { job: index + 1, state: job.state ?? null, observed: true, opened: native.opened, released: native.released,
      releaseFailures: native.releaseFailures, completeWindowObserved: phases.length === phaseNames.length, phases };
  });
  const at = time(peak);
  const where = windows.find(window => at >= window.start && at < window.end && completedAt(peak) < window.end);
  const workerEvents = arm.inputLifecycleTrace.workers;
  assert.ok(workerEvents.every(row => Number.isSafeInteger(row.appearedAt) && (row.closedAt === null || Number.isSafeInteger(row.closedAt) && row.closedAt >= row.appearedAt)));
  const peakRenderers = peak.processes.flatMap(process => reconcileNativeBirthRole(process, arm.observer?.birthTypeCapture).type === "renderer"
    ? [{ pid: process.pid, privateMiB: process.privateBytes / mib }] : []);
  return { phaseEvidenceIsNotAcceptance: true, processesExcluded: false, jobs,
    wholeTree: { incrementalPrivateMiB: arm.memory.incrementalPrivateMiB, validSamples: accepted.length, unavailableSamples: active.length - accepted.length,
      peakPhase: where?.phase ?? null, peakJob: where?.job ?? null, peakRenderers,
      observedWorkerTargetsOpenAtPeak: workerEvents.filter(row => row.appearedAt <= at && (row.closedAt === null || row.closedAt > at)).length,
      peakSequence: peak.sequence },
    workerTargets: { observed: workerEvents.length, closed: workerEvents.filter(row => row.closedAt !== null).length } };
}
