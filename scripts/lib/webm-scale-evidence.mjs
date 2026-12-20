// Offline only. Recompute process-tree peaks from captured rows including
// every process. A single job, even a valid one, never raises a limit.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { validateNativeBatch } from "./persistent-chromium-memory.mjs";
import { compareWebmTracks } from "./check-webm-scale.mjs";
import { traceLateChildren } from "./late-chromium-child.mjs";

const MiB = 1048576;
const sha = x => createHash("sha256").update(x).digest("hex");
const load = name => readFile(new URL("../../" + name, import.meta.url));
export const control = ["evidence/2026-12-20T20-59-51-016Z-webm-scale-control.json",
  "7222f037357a110ea63151ec9214f00f06d06706316a275297d3a199ea00177b"];

export function verifyScaleOutput(r) {
  const { seconds, reference: src } = r.fixture;
  const { validation: out, binding, metrics: m } = r.webm;
  assert.equal(r.webm.state, "complete");
  assert.equal(r.webm.cleanup.terminalState, "complete");
  assert.ok(binding.uniquePhysicalMatch && !binding.convertedCopyCreated && !binding.nativeConversionUsed);
  assert.deepEqual([src.kind, out.kind], ["matroska", "webm"]);
  assert.equal(m.inputBytes, src.bytes);
  assert.equal(m.outputBytes, out.bytes);
  assert.equal(binding.logicalBytes, out.bytes);
  assert.ok(Math.abs(src.bytes - out.bytes) < src.bytes / 100);
  assert.deepEqual(src.streams.map(t => t.codec_name), ["vp8", "opus"]);
  assert.equal(src.streams[1].tags.language, "eng");
  assert.deepEqual(src.packets.map(p => p.count), [25 * seconds, 50 * seconds + 1]);
  assert.equal(src.decoded.length, 2);
  for (const t of src.packets) for (const k of ["payload", "clock"]) assert.match(t[k], /^[a-f0-9]{64}$/);
  compareWebmTracks(out, src);
  assert.deepEqual([m.inputBytes, m.outputBytes, m.pendingOperations, m.queuedBytes],
    [Number(src.format.size), Number(out.format.size), 0, 0]);
  assert.equal(m.peakPendingOperations, 1);
  assert.ok(m.elapsedMs > 0);
  for (const k of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"]) assert.ok(m[k] > 0 && m[k] <= 262144);
}

export async function replayScale([file, digest]) {
  assert.match(file, /^evidence\/\d{4}-\d\d-\d\dT[0-9-]+Z-webm-scale-(control|5gb)\.json$/);
  const bytes = await load(file);
  assert.equal(sha(bytes), digest);
  const r = JSON.parse(bytes), j = r.webm;
  const src = r.fixture.reference, m = j.metrics;
  assert.ok(r.headless && r.windowsHide && !r.publicEngineReplacement && !j.publicAcceptance);
  assert.equal(j.id, "mkv-to-webm-av1");
  assert.equal(j.selection.selectedFileBytes, src.bytes);
  assert.equal(j.selection.contentPayloadsSent, 0);
  assert.ok(r.host.safeToStart && r.preLaunch.safeToStart && r.availableBytes > src.bytes * 3);
  assert.match(j.sizeNotice, /No automatic switch/);
  assert.match(j.plan, /copy.*VP8.*copy.*Opus/is);
  assert.deepEqual(r.forbiddenRequests, []);
  assert.ok(j.outputRemoved && r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  assert.ok(r.blank.stable && r.loaded.stable && j.after.stable);
  assert.equal(r.archive.file, file.replace(".json", "-native.json.gz"));
  const raw = await load(r.archive.file);
  assert.equal(sha(raw), r.archive.sha256);
  assert.equal(raw.length, r.archive.bytes);
  const rows = JSON.parse(gunzipSync(raw, { maxOutputLength: 96 * MiB }));
  assert.ok(rows.length && rows.length <= 10000);
  let previous = 0;
  for (const row of rows) {
    previous = validateNativeBatch({ samples: [structuredClone(row)], overflow: false, observerCpuMs: 0 },
      r.browserBirth.pid, previous);
  }
  const at = row => Date.parse(row.timestamp);
  for (const baseline of [r.blank, r.loaded, j.after]) {
    const observed = rows.filter(row => row.timestamp === baseline.firstTimestamp || row.timestamp === baseline.lastTimestamp);
    assert.equal(observed.length, 2);
    assert.ok(observed.every(row => Math.abs(row.privateBytes - baseline.privateBytes) <= baseline.spreadBytes));
    assert.ok(baseline.spreadBytes <= baseline.privateBytes * 0.02);
  }
  assert.ok(Date.parse(r.blank.lastTimestamp) < Date.parse(r.loaded.firstTimestamp));
  assert.ok(Date.parse(r.loaded.lastTimestamp) <= j.start);
  const end = j.end ?? Date.parse(j.peak.timestamp);
  const window = rows.filter(row => at(row) >= j.start && at(row) <= end);
  const live = window.filter(row => row.privateBytes !== null);
  assert.ok(live.length);
  const peak = live.reduce((a, b) => a.privateBytes >= b.privateBytes ? a : b);
  const total = (peak.privateBytes - r.blank.privateBytes) / MiB;
  const cleanup = (j.after.privateBytes - r.loaded.privateBytes) / MiB;
  assert.equal(cleanup, j.cleanupAboveIdleMiB);
  if (j.memory) {
    assert.equal(total, j.memory.incrementalPrivateMiB);
    assert.equal(j.memory.validSamples, live.length);
    assert.deepEqual(peak, j.memory.peak);
  }
  const old = file === control[0];
  if (old) {
    assert.equal(r.failures.length, 1);
    assert.match(r.failures[0], /tags: \{\}/);
    verifyScaleOutput(r);
  } else if (!r.failures.length) {
    assert.ok(j.end && total <= 250 && cleanup <= 96 && window.length === live.length);
    assert.deepEqual(r.pageErrors, []);
    verifyScaleOutput(r);
  }
  const validated = old || !r.failures.length;
  const traced = traceLateChildren({ ...r, jobs: [{ start: j.start, end }] }, rows);
  const service = traced.children.find(c => c.role === "on_device_model.mojom.OnDeviceModelService");
  if (!validated) {
    assert.match(r.failures[0], /Full browser tree exceeded 250 MiB/);
    assert.ok(j.cleanup.cancellationRequested && j.cleanup.terminalState === "cancelled");
    assert.ok(total > 250 && !j.end && !j.validation);
    assert.equal(peak.sequence, j.peak.sequence);
    assert.equal(service?.activePeak?.sequence, peak.sequence);
    assert.equal(service.origin, "bracketed CDP");
  }
  return { file, digest, status: r.status, complete: validated, validationReplayOnly: old,
    sourceBytes: src.bytes, outputBytes: validated ? m.outputBytes : null, observedOutputBytes: m.outputBytes,
    elapsedMs: m.elapsedMs, completedMBps: validated ? src.bytes / m.elapsedMs / 1000 : null,
    peakPrivateMiB: total, blankMiB: r.blank.privateBytes / MiB, idleMiB: r.loaded.privateBytes / MiB,
    loadedAboveBlankMiB: (r.loaded.privateBytes - r.blank.privateBytes) / MiB,
    conversionAboveIdleMiB: (peak.privateBytes - r.loaded.privateBytes) / MiB,
    peakRssMiB: Math.max(...live.map(row => row.rssBytes)) / MiB, cleanupMiB: cleanup,
    valid: live.length, missing: window.length - live.length, peakSequence: peak.sequence,
    sessionPeakMiB: traced.peakAfterBlankMiB, sessionMissing: traced.missing,
    serviceAtCutoffMiB: service?.activePeak?.processMiB ?? null,
    servicePeakMiB: service?.peak.processMiB ?? null,
    window: j.end ? "start through terminal status" : "start through detected cutoff peak",
    workers: m.activeWorkerCount, wasm: m.peakWasmMemoryBytes, queued: m.peakQueuedBytes,
    maxRead: m.maxReadChunkBytes, maxWrite: m.maxWriteChunkBytes, pending: m.peakPendingOperations };
}
