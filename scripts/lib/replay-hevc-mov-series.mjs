import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";
import { matchMovControl } from "./check-hevc-mov-repeats.mjs";
import { verifyOriginalMov } from "./hevc-mov-original-evidence.mjs";
import { replayChromiumBurstRoles, sameChromiumBirth } from "./replay-chromium-burst-role.mjs";

const read = file => readFile(new URL("../../" + file, import.meta.url));
const sha = data => createHash("sha256").update(data).digest("hex");

export async function replayMovSeries(file, digest, recovery) {
  return replayIsoSeries(file, digest, recovery, "mov", verifyOriginalMov, matchMovControl);
}

export async function replayPackedMp4Series(file, digest, recovery) {
  const { mp4Original, verifyHevcMp4Original, matchPackedControl } = await import("./hevc-mp4-original-evidence.mjs");
  const { checkHevcSlot } = await import("./check-hevc-mp4.mjs");
  const result = await replayIsoSeries(file, digest, recovery, "mp4-packed", verifyHevcMp4Original, matchPackedControl);
  const { report, samples } = result;
  assert.equal(report.decodeReference.file, mp4Original.file);
  assert.equal(report.decodeReference.pin, mp4Original.pin);
  assert.equal(report.packedHevc, recovery ? "recovery" : "repeats");
  assert.equal(report.observer.sequence, samples.length);
  assert.deepEqual([...new Set(report.engineRequests)].sort(),report.served.map(a=>"/"+a.relative).sort());
  assert.equal(report.observer.memoryFormulaChanged, false);
  assert.equal(report.observer.processNameOrSandboxExclusions, false);
  for (const job of report.jobs) if (job.state === "complete") checkHevcSlot(job.metrics, true);
  return result;
}

async function replayIsoSeries(file, digest, recovery, extension, verify, match) {
  const raw = await read(file);
  assert.equal(sha(raw), digest);
  const r = JSON.parse(raw);
  assert.equal(r.status, "passed-private-hevc-" + extension + "-" + (recovery ? "recovery" : "repeats"));
  assert.deepEqual([r.failures, r.forbiddenRequests, r.pageErrors], [[], [], []]);
  assert.ok(r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent && r.headless && r.windowsHide);
  assert.ok(r.blank.stable && r.loaded.stable && r.publicEngineReplacement === false);
  assert.deepEqual(r.originalAfter, r.originalBefore);
  const control = await verify(r.decodeReference.file, r.decodeReference.pin);
  const reference = await match(control.report, r);
  const archived = await read(r.archive.file);
  assert.equal(sha(archived), r.archive.sha256);
  assert.equal(r.archive.file, file.replace(".json", "-native.json.gz"));
  const samples = JSON.parse(gunzipSync(archived, { maxOutputLength: 64 * 1048576 }));
  assert.deepEqual(r.jobs.map(j => j.state), recovery ? ["cancelled", "complete", "error", "complete"] : ["complete", "complete", "complete"]);
  assert.equal(r.conversions, recovery ? 2 : 3);
  for (const j of r.jobs) {
    const measured = summarizeProtectedWindow(samples, { start: j.start, end: j.end }, r.blank.privateBytes);
    assert.deepEqual(measured, j.memory);
    assert.ok(!measured.unavailableSamples && measured.validSamples);
    assert.ok(j.workerClosedAt >= j.start && j.outputRemoved && j.storageAfter.usage === 0);
    assert.equal(j.cleanupAboveIdleMiB, (j.after.privateBytes - r.loaded.privateBytes) / 1048576);
    assert.ok(j.cleanupAboveIdleMiB <= 96);
    assert.ok(j.selection.completeOriginalSelected && !j.selection.sourceCopyCreated);
    const m = j.metrics, reader = m.mkvInputLifecycle;
    assert.ok(reader.opened && reader.opened === reader.released && !reader.releaseFailures);
    assert.deepEqual([m.queuedBytes, m.pendingOperations], [0, 0]);
    if (j.state === "complete") {
      assert.equal(j.action, "save");
      assert.deepEqual(j.timeline, reference.validation.timeline);
      assert.ok(j.binding.uniquePhysicalMatch && !j.binding.convertedCopyCreated);
      assert.equal(j.sha256, reference.validation.sha256);
      assert.equal(m.outputBytes, reference.metrics.outputBytes);
      assert.equal(m.inputBytes, r.originalBefore.bytes);
      assert.deepEqual([m.peakPendingOperations, m.peakWasmMemoryBytes, m.activeWorkerCount, m.sharedArrayBufferBytes],
        [1, 25165824, 1, 4]);
      assert.ok(m.maxReadChunkBytes <= 262144 && m.maxWriteChunkBytes <= 1048576 && m.peakQueuedBytes <= 1048576);
      const p = m.mkvOutputTransfer.pipeline;
      assert.ok(p.readsDuringWrite > 0 && p.submitted === p.completed && p.completedBytes >= m.outputBytes);
    } else {
      assert.ok(j.emptyOrAbsent);
      if (j.state === "cancelled") {
        assert.equal(j.action, "cancel");
        assert.ok(j.acknowledged >= 16 * 1048576);
      } else {
        assert.equal(j.action, "reject");
        assert.match(j.error, /destination rejected a bounded write/i);
      }
    }
  }
  return { report: r, samples, control };
}

// The failed job never reached its final summary because cleanup exceeded
// its own threshold. Rebuild both measurements, retaining every process.
export async function replayRejectedMovRepeats() {
  const file = "evidence/2026-12-20T20-02-25-088Z-mkv-hevc-mov-repeats.json";
  const raw = await read(file);
  assert.equal(sha(raw), "75a371f986e7550c36596d62b0cadd76c6ed3972b63fcc460e8185b5ee354767");
  const r = JSON.parse(raw);
  assert.equal(r.status, "failed-private-hevc-mov");
  assert.match(r.failures[0], /cleanupAboveIdleMiB <= 96/);
  return replayRejectedSeries(r, false);
}

export async function replayRejectedMp4Repeats() {
  const file = "evidence/2026-12-21T14-09-13-706Z-mkv-hevc-mp4-repeats.json";
  const raw = await read(file);
  assert.equal(sha(raw), "fbd7b37bcdca785c445e5f156222d705cbdbc559654a65032a8f365a0e709364");
  const r = JSON.parse(raw);
  assert.equal(r.status, "failed-private-hevc-mp4-repeats");
  assert.match(r.failures[0], /exceeded unchanged 250 MiB gate/);
  assert.equal(r.archive.file, file.replace(".json", "-native.json.gz"));
  assert.ok(r.headless && r.windowsHide && !r.publicEngineReplacement);
  assert.deepEqual(r.pageErrors, []);
  return replayRejectedSeries(r, true);
}

async function replayRejectedSeries(r, mp4) {
  assert.deepEqual([r.conversions, r.jobs.length], [2, 3]);
  assert.deepEqual(r.originalBefore, r.originalAfter);
  assert.deepEqual(r.forbiddenRequests, []);
  assert.ok(r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent && r.blank.stable && r.loaded.stable);
  const { verifyHevcMp4Original, matchMp4Control, mp4Original } = await import("./hevc-mp4-original-evidence.mjs");
  const { checkHevcSlot } = await import("./check-hevc-mp4.mjs");
  if (mp4) {
    assert.equal(r.decodeReference.file, mp4Original.file);
    assert.equal(r.decodeReference.pin, mp4Original.pin);
  }
  const control = await (mp4 ? verifyHevcMp4Original : verifyOriginalMov)(r.decodeReference.file, r.decodeReference.pin);
  const reference = (mp4 ? matchMp4Control : matchMovControl)(control.report, r);
  const archive = await read(r.archive.file);
  assert.equal(sha(archive), r.archive.sha256);
  const samples = JSON.parse(gunzipSync(archive, { maxOutputLength: 64 * 1048576 }));
  for (const [i, j] of r.jobs.entries()) {
    assert.ok(j.outputRemoved && j.storageAfter.usage === 0 && j.workerClosedAt >= j.start);
    assert.equal(j.cleanupAboveIdleMiB, (j.after.privateBytes - r.loaded.privateBytes) / 1048576);
    if (i === 2) break;
    if (mp4) checkHevcSlot(j.metrics);
    assert.equal(j.state, "complete");
    assert.equal(j.sha256, reference.validation.sha256);
    assert.equal(j.metrics.outputBytes, reference.metrics.outputBytes);
    assert.deepEqual(j.timeline, reference.validation.timeline);
    assert.deepEqual(j.memory, summarizeProtectedWindow(samples, { start: j.start, end: j.end }, r.blank.privateBytes));
    assert.ok(j.cleanupAboveIdleMiB <= 96 && !j.memory.unavailableSamples);
  }
  const j = r.jobs[2];
  assert.equal(j.state, "running");
  assert.ok(j.cleanup.cancellationRequested && j.cleanup.terminalState === "cancelled");
  assert.equal(j.sha256, undefined);
  if (mp4) assert.ok(j.cleanupAboveIdleMiB <= 96);
  else assert.ok(j.cleanupAboveIdleMiB > 96);
  const delta = s => (s.privateBytes - r.blank.privateBytes) / 1048576;
  const active = samples.filter(s => Date.parse(s.timestamp) >= j.start && Date.parse(s.timestamp) <= j.end);
  for (const s of active) {
    assert.ok(s.privateBytes && s.processes);
    assert.equal(s.privateBytes, s.processes.reduce((sum, p) => sum + p.privateBytes, 0));
  }
  const over = active.filter(s => delta(s) > 250);
  const peak = active.reduce((a, b) => a.privateBytes >= b.privateBytes ? a : b);
  assert.ok(over.length && delta(peak) > 250);
  if (mp4) {
    assert.equal(r.observer.sequence, samples.length);
    assert.equal(r.observer.memoryFormulaChanged, false);
    assert.equal(r.observer.processNameOrSandboxExclusions, false);
    assert.equal(j.firstOverLimit.sequence, over[0].sequence);
    assert.equal(j.firstOverLimit.incrementalMiB, delta(over[0]));
    const roles = replayChromiumBurstRoles(r.burstRoleWitness, samples);
    const model = roles.find(p => p.role === "on_device_model.mojom.OnDeviceModelService");
    assert.ok(model && model.parentPid === r.browserBirth.pid && Date.parse(model.createdAt) > j.start);
    const child = peak.processes.find(p => sameChromiumBirth(p, model));
    assert.ok(child && child.privateBytes > 250 * 1048576);
    const before = active.filter(s => Date.parse(s.timestamp) < Date.parse(model.createdAt));
    const rejected = { samples: active.length, over: over.length, peakMiB: delta(peak),
      beforeMiB: Math.max(...before.map(delta)), modelMiB: child.privateBytes / 1048576 };
    return { report: r, samples, rejected, control };
  }
  const after = samples.find(s => s.timestamp === j.after.lastTimestamp);
  const child = after.processes.find(p => p.pid === 22260);
  assert.equal(child.parentPid, r.browserBirth.pid);
  assert.ok(Date.parse(child.createdAt) > j.start);
  const same = p => p.pid === child.pid && p.creationFileTime === child.creationFileTime;
  const role = r.observer.birthTypeCapture.records.find(same);
  assert.equal(role.status, "query-unavailable");
  const rejected = {
    samples: active.length, over: over.length, peakMiB: delta(peak), firstOverAt: over[0].timestamp,
    child: { pid: child.pid, type: null, bornAt: child.createdAt,
      atPeakMiB: peak.processes.find(same).privateBytes / 1048576, atCleanupEndpointMiB: child.privateBytes / 1048576 },
  };
  return { report: r, samples, rejected, control };
}
