import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { deriveScalingRepeatWindow } from "./mkv-large-scaling-repeat-report.mjs";
import { mkvProtectedCopy } from "./mkv-protected-copy-contract.mjs";
import { validateNativeBatch } from "./persistent-chromium-memory.mjs";
import { validateCensusProofs } from "./windows-census-monitor.mjs";

const sha = data => createHash("sha256").update(data).digest("hex");
const read = name => readFile(path.resolve(import.meta.dirname, "../..", name));
const trials = {
  "offline": [
    "evidence/2026-12-21T06-24-24-655Z-mkv-aac-offline.json",
    "e52cca7e1eda393c3e53f0cbc8279a6b8127e0ad8449102cc0e2c1e784685cb3"
  ],
  "rawClean": [
    "evidence/2026-12-21T06-15-04-868Z-mkv-raw-clean.json",
    "28de6a61b5989312f8c066b2923dceee855dfc3ab87c291b396ad43a117ea09d"
  ],
  "rawStress": [
    "evidence/2026-12-21T06-17-34-266Z-mkv-raw-stress.json",
    "5779c0501a115b5413df81f1ef26a580c4806d39d840868da5d730c2cda94062"
  ],
  "rawRecovery": [
    "evidence/2026-12-21T06-19-27-907Z-mkv-raw-recovery.json",
    "90902972d6aa31e77b0bac685ec0cf8954704ca4c56ea0d58553bd3bf04d0269"
  ],
  "general": [
    "evidence/2026-12-21T05-43-45-397Z-mkv-aac-choice.json",
    "6b6e55adcf4e9b4e2983d968c4fb132b9b096cde86a709046ee034fff9389d61"
  ],
  "cache": [
    "evidence/2026-12-21T05-49-09-042Z-mkv-aac-choice.json",
    "d0c508323285d31443a221b700f9b3527883cfc23e89fead0e68fd493b8bbaed"
  ],
  "specialist": [
    "evidence/2026-12-21T05-58-35-665Z-mkv-aac-choice.json",
    "9b56c9249b263b108c710edd06a6420c21e5ad453187779ce37c682b62dc0707"
  ],
  "grouped": [
    "evidence/2026-12-21T06-12-32-470Z-mkv-aac-choice.json",
    "84b22594b7f84a7bf7bb08a6d7ff6edd6602ff5b60dc9aedc65fa8d46695d574"
  ],
  "fullSpecialist": [
    "evidence/2026-12-21T06-01-51-303Z-mkv-aac-original.json",
    "6234c7d970110d00e88a92d2cc721f4466c5e9a6a6d536d74126c942f5754d44"
  ],
  "fullGeneral": [
    "evidence/2026-12-21T06-05-41-537Z-mkv-aac-original.json",
    "4333843a3e73f6b5783e9cff355b27600dbb192143b5f4fe6537797c618494c0"
  ],
  "fullRecovery": [
    "evidence/2026-12-21T06-07-38-777Z-mkv-aac-recovery.json",
    "328fe7c641dec47ca23bf59051210232d97523fcbf5a2f6714542116a1582fec"
  ],
  "fullClean": [
    "evidence/2026-12-21T06-09-37-118Z-mkv-aac-clean.json",
    "ce6f8fa103053f11b3aeb2ca2588824deda2f01927e9e5ac10ee99c8368375dd"
  ]
};

export async function replayAac(id) {
  const [file, hash] = trials[id];
  const data = await read(file);
  assert.equal(sha(data), hash, file);
  const r = JSON.parse(data);
  assert.deepEqual(r.originalBefore, { bytes: mkvProtectedCopy.bytes, sha256: mkvProtectedCopy.sha256 });
  assert.deepEqual(r.originalAfter, r.originalBefore);
  assert.deepEqual(r.forbiddenRequests, []);
  assert.deepEqual(r.pageErrors, []);
  assert.ok(r.host.safeToStart && r.headless && r.windowsHide && r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  assert.ok(r.blank.stable && r.loaded.stable);
  assert.equal(r.archive.file, file.slice(0, -5) + "-native.json.gz");
  const packed = await read(r.archive.file);
  assert.equal(sha(packed), r.archive.sha256);
  const rows = JSON.parse(gunzipSync(packed, { maxOutputLength: 32 * 1048576 }));
  const ob = r.observer;
  assert.equal(ob.backend, "SystemProcessInformation-x64");
  assert.equal(ob.intervalMs, 50);
  assert.equal(ob.sequence, rows.length);
  assert.equal(ob.memoryFormulaChanged, false);
  assert.equal(ob.processNameOrSandboxExclusions, false);
  validateCensusProofs({ birthFallbackQueries: 0, ownershipProofs: ob.proofs });
  for (let i = 0; i < rows.length; i += 128)
    validateNativeBatch({ samples: rows.slice(i, i + 128), observerCpuMs: ob.observerCpuMs, overflow: false },
      r.browserBirth.pid, i);
  if (r.staged) {
    for (const asset of r.served) {
      assert.ok(asset.securityHeadersVerified && r.engineRequests.includes("/" + asset.relative));
      const bytes = await read("public/" + asset.relative);
      assert.equal(sha(bytes), asset.sha256);
      assert.equal(bytes.length, asset.bytes);
    }
    assert.equal(r.served.length, 2);
  }
  const failed = id === "general" || id === "cache";
  if (failed) assert.match(r.failures[0], /exceeded unchanged 250 MiB/);
  else assert.deepEqual(r.failures, []);
  for (const j of r.jobs) {
    const window = deriveScalingRepeatWindow(rows, { start: j.start, end: j.end }, r.blank.privateBytes);
    assert.ok(window.validSamples > 0 && window.unavailableSamples === 0);
    assert.equal(window.incrementalPrivateMiB > 250, failed && j.ext === "m4a");
    if (window.incrementalPrivateMiB <= 250) assert.deepEqual(j.memory, window);
    const cleanup = (j.after.privateBytes - r.loaded.privateBytes) / 1048576;
    assert.equal(cleanup, j.cleanupMiB ?? j.cleanupAboveIdleMiB);
    assert.ok(cleanup <= 96 && (j.removed ?? j.outputRemoved));
    const m = j.metrics;
    assert.deepEqual([m.pendingOperations, m.queuedBytes], [0, 0]);
    if (j.state !== "complete") { assert.ok(j.emptyOrAbsent); continue; }
    assert.equal(m.peakPendingOperations, 1);
    for (const k of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"]) assert.ok(m[k] > 0 && m[k] <= 262144);
    assert.equal(m.outputBytes, j.binding.logicalBytes);
    assert.ok(j.binding.uniquePhysicalMatch && !j.binding.nativeConversionUsed && !j.binding.convertedCopyCreated);
    if (r.staged) {
      const life = m.mkvInputLifecycle;
      assert.ok(life.opened > 0 && life.opened === life.released && !life.releaseFailures);
      assert.equal(m.peakWasmMemoryBytes, (r.staged.general ? 32 : 24) * 1048576);
      const fixed = m.sharedArrayBufferBytes - (r.staged.general ? m.peakWasmMemoryBytes : 0);
      assert.ok(fixed > 0 && fixed < 1048576);
      const input = m.audioInputTransport;
      assert.deepEqual([input.peakInFlight, input.inFlight, input.explicitBufferAllocations], [1, 0, 1]);
    }
    j.measured = window;
  }
  assert.equal(r.conversions, r.jobs.filter(j => j.state === "complete").length);
  return { file, hash, ...r };
}

// Only full-source jobs can establish the advertised maximum. Keep
// interruptions separate from the three uninterrupted saves.
export async function aacRelease(profileId) {
  const raw = profileId === "mkv-to-aac";
  assert.ok(raw || profileId === "mkv-to-m4a");
  const ids = raw ? ["rawStress", "rawClean", "rawRecovery"] : ["fullGeneral", "fullClean", "fullRecovery"];
  const [stress, clean, recovery] = await Promise.all(ids.map(replayAac));
  const series = [stress, clean, recovery];
  for (const r of series) {
    assert.deepEqual(r.browser, clean.browser);
    assert.deepEqual(r.sourcePins, clean.sourcePins);
    assert.deepEqual(r.staged, clean.staged);
    assert.equal(r.staged.general === true, !raw);
    assert.match(r.status, /^passed-/);
  }
  const proof = clean.jobs[0].validation;
  if (raw) {
    assert.equal(proof.packets, 289221);
    assert.equal(proof.sourcePayload, proof.payload);
    assert.match(proof.payload, /^SHA256=[a-f0-9]{64}$/);
    assert.equal(proof.missingSkipSamples, 5058);
    assert.equal(proof.trimmedPcm, "0,a,SHA256=fb471aa05453872ec23aa688a15c4bc79657826a08edb26b7f42aea311286f43");
    for (const r of [stress, recovery]) assert.equal(r.contentReference.sha256, clean.hash);
  } else {
    for (const r of [clean, recovery]) assert.equal(r.sameSessionReference.sha256, stress.hash);
    assert.equal(proof.sha256, "a85babe893a484f4d4f68ea20c9b85fe31729aee421f208fbbb3c5fd87203157");
  }
  assert.deepEqual(stress.jobs.map(j => j.state), ["complete", "complete", "complete"]);
  assert.deepEqual(clean.jobs.map(j => j.state), ["complete"]);
  assert.deepEqual(recovery.jobs.map(j => j.state), ["cancelled", "complete", "error", "complete"]);
  assert.ok(recovery.jobs[0].acknowledgedBeforeCancel >= 1048576);
  assert.match(recovery.jobs[2].error, /destination rejected a bounded write/i);
  function convert(j) {
    const { state, metrics: m, cleanupAboveIdleMiB, validation: v } = j;
    const base = { state, cleanupAboveIdleMiB, removed: j.outputRemoved,
      incrementalPrivateMiB: j.memory.incrementalPrivateMiB };
    const readers = m.mkvInputLifecycle;
    assert.ok(readers.opened > 0 && readers.opened === readers.released && !readers.releaseFailures);
    if (state !== "complete") return base;
    assert.ok(v.passed && v.sha256 === proof.sha256);
    assert.equal(m.inputBytes, stress.originalBefore.bytes);
    if (raw) {
      assert.match(j.trimWarning, /cannot carry.*105\.375 ms/);
      assert.deepEqual(m.transportWrites, { capacityBytes: 262144, nativeWrites: 289222,
        destinationWrites: 952, acknowledgedBytes: 248826595 });
    } else assert.equal(v.timeline.tracks[0].edits[0].mediaTimeTicks, "5058");
    return { ...base, sourceBytes: m.inputBytes, outputBytes: m.outputBytes, validationBytes: j.binding.logicalBytes,
      sha256: v.sha256, elapsedMs: m.elapsedMs, peakPendingOperations: m.peakPendingOperations,
      maxReadChunkBytes: m.maxReadChunkBytes, maxWriteChunkBytes: m.maxWriteChunkBytes,
      peakQueuedBytes: m.peakQueuedBytes, peakWasmMemoryBytes: m.peakWasmMemoryBytes };
  }
  const runs = stress.jobs.map(convert), additional = [...clean.jobs, ...recovery.jobs].map(convert);
  return { profileId, source: stress.originalBefore, limitMiB: 250, passed: true, runs, additional,
    incrementalPrivateMiB: Math.max(...[...runs, ...additional].map(j => j.incrementalPrivateMiB)),
    checks: { processTreePrivateMemory: true, repeatableOutputHash: true, pendingOperations: true, queuedBytes: true,
      readChunkBytes: true, writeChunkBytes: true, wasmMemoryBytes: true, cleanupRecovery: true },
    browser: stress.browser.version, directDirectoryAdapter: true, headless: true, windowsHide: true,
    receipts: ids.map(id => trials[id]), scope: raw ? "HE-AAC copy, raw ADTS loses startup trim; not video." :
      "HE-AAC copy with an edit list, not video." };
}
