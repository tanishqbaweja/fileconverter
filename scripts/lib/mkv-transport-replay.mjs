import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { deriveScalingRepeatWindow } from "./mkv-large-scaling-repeat-report.mjs";
import { mkvProtectedCopy } from "./mkv-protected-copy-contract.mjs";
import { verifyTransportCopy } from "./check-original-mpeg-ts.mjs";
import { validateNativeBatch } from "./persistent-chromium-memory.mjs";
import { validateCensusProofs } from "./windows-census-monitor.mjs";

const sha = data => createHash("sha256").update(data).digest("hex");
const read = name => readFile(path.resolve(import.meta.dirname, "../..", name));
export function jobsIn(report) {
  return report.repeats ?? [...(report.interruptions ?? []), report.transport];
}

export async function replayTransport(name, digest, missing = 0) {
  assert.match(name, /^evidence\/\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-mpeg-ts-(original|recovery|repeats|census)$/);
  const raw = await read(name + ".json");
  assert.equal(sha(raw), digest);
  const r = JSON.parse(raw);
  assert.deepEqual(r.originalBefore, { bytes: mkvProtectedCopy.bytes, sha256: mkvProtectedCopy.sha256 });
  assert.deepEqual(r.originalAfter, r.originalBefore);
  assert.deepEqual(r.forbiddenRequests, []);
  assert.deepEqual(r.pageErrors, []);
  assert.ok(r.headless && r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  assert.ok(r.blank.stable && r.loaded.stable && r.host.safeToStart && r.preLaunch.safeToStart);
  assert.equal(r.archive.file, name + "-native.json.gz");
  const packed = await read(r.archive.file);
  assert.equal(sha(packed), r.archive.sha256);
  const rows = JSON.parse(gunzipSync(packed, { maxOutputLength: 32 * 1048576 }));
  const jobs = jobsIn(r);
  if (name.endsWith("-census")) {
    assert.ok(r.privateBuild.privateOnly && !r.privateBuild.productionDistReplaced);
    assert.equal(r.observer.backend, "SystemProcessInformation-x64");
    assert.equal(r.observer.intervalMs, 50);
    assert.equal(r.observer.sequence, rows.length);
    validateCensusProofs({ birthFallbackQueries: 0, ownershipProofs: r.observer.proofs });
    for (let i = 0; i < rows.length; i += 128)
      validateNativeBatch({ samples: rows.slice(i, i + 128), observerCpuMs: r.observer.observerCpuMs, overflow: false },
        r.browserBirth.pid, i);
  }
  let gaps = 0, completed = 0;
  for (const job of jobs) {
    assert.ok(job.outputRemoved && job.selection.completeOriginalSelected && !job.selection.sourceCopyCreated);
    assert.match(job.plan, /skip 105\.375 ms.*Exclude.*SubRip.*Exclude.*PNG/is);
    const timing = { start: job.start, end: job.end };
    const actual = deriveScalingRepeatWindow(rows, timing, r.blank.privateBytes);
    for (const key of Object.keys(actual)) assert.deepEqual(job.memory[key], actual[key]);
    gaps += actual.unavailableSamples;
    assert.equal(job.cleanupAboveIdleMiB, (job.after.privateBytes - r.loaded.privateBytes) / 1048576);
    if (job.cleanup.cancellationRequested) {
      assert.equal(job.cleanup.terminalState, "cancelled");
      assert.equal(job.output, undefined);
      continue;
    }
    const m = job.metrics, l = m.mkvInputLifecycle;
    assert.ok(l.opened > 0 && l.opened === l.released && !l.releaseFailures);
    assert.deepEqual([m.peakPendingOperations, m.pendingOperations, m.queuedBytes], [1, 0, 0]);
    assert.ok(m.peakQueuedBytes <= 262144 && m.maxReadChunkBytes <= 262144 && m.maxWriteChunkBytes <= 262144);
    if (job.fault) {
      assert.ok(job.emptyOrAbsent && !job.output);
      assert.equal(job.state, job.fault === "write" ? "error" : "cancelled");
      if (job.fault === "write") assert.match(job.error, /destination rejected a bounded write/);
      else assert.ok(job.savedBeforeCancel >= 8 * 1048576);
    } else if (job.comparison) {
      assert.equal(job.state, "complete");
      assert.equal(m.transportWrites.acknowledgedBytes, m.outputBytes);
      assert.deepEqual(job.comparison, verifyTransportCopy(r.source, job.output, m.outputBytes));
      assert.equal(job.output.streams[1].tags.language, r.source.streams[1].tags.language);
      assert.deepEqual([job.output.streams[0].start_time, job.output.firstAudioPts], ["0.105000", "0.000000"]);
      completed++;
    }
  }
  assert.equal(gaps, missing);
  assert.equal(completed, r.conversions);
  if (r.status.startsWith("passed-")) {
    assert.deepEqual(r.failures, []);
    assert.equal(gaps, 0);
    assert.ok(jobs.every(j => j.memory.incrementalPrivateMiB <= 250 && j.cleanupAboveIdleMiB <= 96));
    assert.equal(completed, r.repeats ? 3 : 1);
    if (r.repeats) assert.ok(jobs.every(j => /^[a-f0-9]{64}$/.test(j.sha256) && j.sha256 === jobs[0].sha256));
  } else assert.equal(r.status, "failed-original-mpeg-ts");
  return r;
}
