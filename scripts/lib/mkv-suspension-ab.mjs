import assert from "node:assert/strict";
import { MKV_INPUT_READ_BYTES, MKV_INPUT_STREAM_BYTES } from "../../lib/mkv-corrected-direct-qualification.ts";
import { privateMkvHeaderPackageLayout } from "../verify-mkv-hevc-header-reproduction.mjs";

export const mkvSuspensionAbOrder = Object.freeze(["asyncify", "jspi", "jspi", "asyncify"]);
export const mkvInputWindowAbOrder = Object.freeze(["tail", "window", "window", "tail"]);
export const mkvBorrowWriteAbOrder = Object.freeze(["copy", "borrow", "borrow", "copy"]);
export const mkvSuspensionAbExtent = Object.freeze({ minBytes: 128 * 1048576, maxBytes: 256 * 1048576 });

const sha = /^[a-f0-9]{64}$/;
const within = (value, cap) => Number.isFinite(value) && value <= cap;
const { minBytes, maxBytes } = mkvSuspensionAbExtent;
const hasExtent = bytes => Number.isSafeInteger(bytes) && bytes >= minBytes && bytes <= maxBytes;
const layout = privateMkvHeaderPackageLayout();

// Decline paired claims when a gate or identity is missing. Preserve incomplete
// arms for diagnosis without calculating a ratio or recommending a scale run.
export function summarizeMkvSuspensionAb(arms, fixture) {
  return summarize(arms, fixture);
}

export function summarizeMkvInputWindowAb(arms, fixture, exactOutput) {
  assert.ok(sha.test(exactOutput?.outputSha256) && hasExtent(exactOutput?.outputBytes));
  return summarize(arms, fixture, exactOutput);
}

export function summarizeMkvBorrowWriteAb(arms, fixture, exactOutput) {
  assert.ok(sha.test(exactOutput?.outputSha256) && hasExtent(exactOutput?.outputBytes));
  return summarize(arms, fixture, exactOutput, true);
}

function summarize(arms, fixture, exactOutput, borrowExperiment = false) {
  const windowExperiment = exactOutput !== undefined && !borrowExperiment;
  const order = borrowExperiment ? mkvBorrowWriteAbOrder : windowExperiment ? mkvInputWindowAbOrder : mkvSuspensionAbOrder;
  const modeOf = arm => borrowExperiment ? arm.writeTransferMode : windowExperiment ? arm.inputWindowMode : arm.suspensionMode;
  assert.ok(sha.test(fixture.sha256) && hasExtent(fixture.bytes));
  assert.ok(arms.length <= order.length);
  assert.deepEqual(arms.map(modeOf), order.slice(0, arms.length));
  const observations = arms.map(a => {
    const job = a.cases[0];
    const identity = { page: a.productionPageBinding?.sha256, worker: a.releaseWorker?.sha256,
      inspector: a.mediaInspection?.sha256 };
    const served = a.staticPackage?.assets ?? [];
    const native = Object.fromEntries(Object.entries(layout).map(([name, relative]) =>
      [name, served.find(asset => asset.relative === relative)?.sha256 ?? null]));
    const closed = a.browserCleanup?.status === "owned-observed-pids-absent" ||
      (a.birthCleanup?.allObservedBirthsAbsent === true && a.birthCleanup.noProcessesKilled === true &&
        a.birthCleanup.unresolved?.length === 0);
    const input = job?.metrics?.mkvInputWindow;
    const validWindow = !windowExperiment || (a.suspensionMode === "jspi" &&
      (a.inputWindowMode === "tail" ? input === undefined : input?.limitBytes === MKV_INPUT_STREAM_BYTES &&
        input.maximumBlobSpanBytes === input.limitBytes && input.maximumReadBytes > 0 && input.maximumReadBytes <= MKV_INPUT_READ_BYTES &&
        input.boundaryReopens > 0 && input.readCalls > input.boundaryReopens));
    const transfer = job?.metrics?.mkvOutputTransfer;
    const validTransfer = !borrowExperiment || (a.suspensionMode === "jspi" && input === undefined &&
      job?.metrics?.sharedArrayBufferBytes === 4 && transfer?.strategy === a.writeTransferMode &&
      (a.writeTransferMode === "borrow" ?
        transfer.copiedBytes === 0 && transfer.borrowedBytes >= job.metrics.outputBytes :
        transfer.borrowedBytes === 0 && transfer.copiedBytes >= job.metrics.outputBytes));
    const qualified = validWindow && validTransfer && a.status === "passed-loop-source-fidelity-control" && a.ownedRuntimeRemoved === true &&
      closed && a.memory?.validSamples > 0 && Number.isSafeInteger(a.memory.unavailableSamples) && a.memory.unavailableSamples >= 0 &&
      within(a.memory.incrementalPrivateMiB, 250) && within(a.memory.cleanupAboveIdleMiB, 96) &&
      a.forbiddenRequests?.length === 0 && a.staticPackage?.browserResponseBodiesOverridden === 0 &&
      a.fixtureSha256 === fixture.sha256 && a.cases.length === 1 && job.selection?.selectedFileBytes === fixture.bytes &&
      job.state === "complete" && job.outputRemoved === true && job.validation?.candidateGate?.passed === true &&
      job.conversionMemory?.validSamples >= 5 && job.conversionMemory.unavailableSamples === 0 &&
      within(job.conversionMemory.incrementalPrivateMiB, 250) &&
      sha.test(job.validation.outputSha256) && hasExtent(job.metrics?.outputBytes) &&
      Number.isFinite(job.metrics?.elapsedMs) && job.metrics.elapsedMs > 0 &&
      Object.values(identity).every(pin => sha.test(pin)) &&
      served.length === Object.keys(layout).length && Object.values(native).every(pin => sha.test(pin));
    return { mode: modeOf(a), status: a.status, qualified, identity, native,
      elapsedMs: job?.metrics?.elapsedMs ?? null, incrementalPrivateMiB: job?.conversionMemory?.incrementalPrivateMiB ?? null,
      monitoredWindowPeakMiB: a.memory?.incrementalPrivateMiB ?? null, monitoredUnavailableSamples: a.memory?.unavailableSamples ?? null,
      cleanupAboveIdleMiB: a.memory?.cleanupAboveIdleMiB ?? null, outputBytes: job?.metrics?.outputBytes ?? null,
      outputSha256: job?.validation?.outputSha256 ?? null, ...(windowExperiment ? { inputWindow: input ?? null } : {}),
      ...(borrowExperiment ? { outputTransfer: transfer ?? null } : {}) };
  });
  if (observations.length !== order.length || observations.some(a => !a.qualified)) {
    return { comparable: false, decision: "incomplete-or-gate-failed", observations };
  }
  const [a, b, c, d] = observations;
  for (const row of [b, c, d]) {
    assert.deepEqual(row.identity, a.identity, "Production page, worker and inspector must match");
    assert.equal(row.native["LICENSE.ffmpeg-lgpl3"], a.native["LICENSE.ffmpeg-lgpl3"]);
    assert.equal(row.outputBytes, a.outputBytes);
    assert.equal(row.outputSha256, a.outputSha256, "Every finished byte must match the validated fixture output");
  }
  assert.deepEqual(a.native, d.native); assert.deepEqual(b.native, c.native);
  if (windowExperiment || borrowExperiment) {
    assert.deepEqual(a.native, b.native, "Both strategies must use the same native code");
    assert.equal(a.outputBytes, exactOutput.outputBytes);
    assert.equal(a.outputSha256, exactOutput.outputSha256);
    if (borrowExperiment) for (const [control, candidate] of [[a, b], [d, c]])
      assert.equal(control.outputTransfer.copiedBytes, candidate.outputTransfer.borrowedBytes, "Candidate must submit the same write workload including patches");
  } else {
    for (const name of ["within-direct.mjs", "within-direct.wasm"]) assert.notEqual(a.native[name], b.native[name]);
    assert.ok(arms[0].cases[0].validation.completeDecodedVideoAndPcmEqual, "First control must independently validate complete decoded video and PCM");
  }
  const pairs = [[a, b], [d, c]].map(([control, candidate]) => ({
    elapsedRatio: candidate.elapsedMs / control.elapsedMs,
    incrementalPrivateDeltaMiB: candidate.incrementalPrivateMiB - control.incrementalPrivateMiB,
    ...(windowExperiment || borrowExperiment ? { cleanupDeltaMiB: candidate.cleanupAboveIdleMiB - control.cleanupAboveIdleMiB } : {}),
  }));
  const worst = rows => Math.max(...rows.map(row => row.incrementalPrivateMiB));
  return { comparable: true, decision: "diagnostic-only-no-automatic-scale-or-promotion", observations, pairs,
    candidateFasterByAtLeast5PercentInBothPairs: pairs.every(pair => pair.elapsedRatio <= 0.95),
    candidateLowerMemoryInBothPairs: pairs.every(pair => pair.incrementalPrivateDeltaMiB < 0),
    candidateWorstPeakMiB: worst([b, c]), controlWorstPeakMiB: worst([a, d]),
    ...(windowExperiment || borrowExperiment ? { candidateNoMoreThan5PercentSlowerInBothPairs: pairs.every(pair => pair.elapsedRatio <= 1.05),
      candidateCleanupLowerInBothPairs: pairs.every(pair => pair.cleanupDeltaMiB < 0) } : {}),
    osCacheControlled: false, publicAcceptance: false };
}
