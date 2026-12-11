import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { summarizeMkvSuspensionAb } from "../scripts/lib/mkv-suspension-ab.mjs";
import { summarizeProtectedWindow } from "../scripts/lib/mkv-protected-repeat-contract.mjs";

const root = new URL("../", import.meta.url);
const file = "evidence/2026-12-11T06-07-34-734Z-mkv-hevc-header-core-production-static-suspension-ab.json";
const cleanupFile = "evidence/2026-12-11T06-20-00-344Z-mkv-hevc-header-core-production-static-suspension-cleanup.json";
const read = relative => readFileSync(new URL(relative, root));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const report = JSON.parse(read(file));
const mib = 1048576;

function archive(arm) {
  const packed = read(arm.archive.file);
  assert.equal(packed.length, arm.archive.bytes);
  assert.equal(sha(packed), arm.archive.sha256);
  const raw = gunzipSync(packed, { maxOutputLength: 16 * mib });
  assert.equal(sha(raw), arm.archive.decodedSha256);
  return JSON.parse(raw);
}

test("corrected sustained campaign replays exact conversion memory and never reports a paired win", () => {
  assert.equal(report.status, "failed-not-acceptance");
  assert.equal(report.executedHead, "8f7cbc8f2f64b95b812b01576f09aea0947834f9");
  assert.equal(report.fixture.bytes, 142615516);
  assert.deepEqual(report.originalAfter, report.originalBefore);
  assert.equal(report.originalAfter.sha256, "31f36695b5b44c62125a9e4264e84dc085accd21c02cc3487aae597f54b9db34");
  assert.ok(report.fixtureRuntimeRemoved && report.toolDownloadRemoved);
  assert.deepEqual(report.arms.map(a => a.suspensionMode), ["asyncify", "jspi", "jspi"]);
  const observations = summarizeMkvSuspensionAb(report.arms, report.fixture);
  assert.deepEqual(observations.observations.map(a => a.qualified), [true, true, false]);
  assert.equal(observations.comparable, false);
  assert.equal(observations.pairs, undefined);
  const outputHash = "0bdeb092bc39da25ad379a2783d82da7bdc352e3f873cd4528fc1d8e4dada0c0";
  assert.equal(report.arms[0].cases[0].validation.completeDecodedVideoAndPcmEqual, true);
  for (const arm of report.arms) {
    const [job] = arm.cases;
    assert.equal(arm.cases.length, 1);
    assert.ok(job.outputRemoved && arm.ownedRuntimeRemoved && job.validation.candidateGate.passed);
    assert.equal(job.validation.outputSha256, outputHash);
    assert.equal(job.metrics.outputBytes, 142687663);
    assert.deepEqual(arm.forbiddenRequests, []);
    const { start, end } = job.conversionMemory;
    const rows = archive(arm);
    assert.deepEqual(summarizeProtectedWindow(rows, { start, end }, arm.blank.privateBytes), job.conversionMemory);
    assert.equal(job.conversionMemory.unavailableSamples, 0);
    const monitored = rows.filter(row => Date.parse(row.timestamp) >= arm.memory.start && Date.parse(row.timestamp) <= arm.memory.end);
    const valid = monitored.filter(row => row.privateBytes !== null && Array.isArray(row.processes));
    assert.equal(valid.length, arm.memory.validSamples);
    assert.equal(monitored.length - valid.length, arm.memory.unavailableSamples);
    assert.equal((Math.max(...valid.map(row => row.privateBytes)) - arm.blank.privateBytes) / mib, arm.memory.incrementalPrivateMiB);
  }
});

test("failed JSPI cleanup growth reconciles to a same-birth renderer and browser", () => {
  const arm = report.arms[2], rows = archive(arm);
  assert.equal((arm.cleanupStable.privateBytes - arm.loaded.privateBytes) / mib, 120.40625);
  assert.equal(arm.memory.cleanupAboveIdleMiB, 120.40625);
  assert.equal(arm.cases[0].conversionMemory.incrementalPrivateMiB, 212.796875);
  assert.equal(arm.browserCleanup.status, "owned-observed-pids-absent");
  const lookup = state => rows.find(row => row.timestamp === arm[state].lastTimestamp).processes;
  const loaded = lookup("loaded"), cleanup = lookup("cleanupStable");
  const births = procs => procs.map(p => p.creationFileTime).sort();
  assert.deepEqual(births(loaded), births(cleanup));
  const census = arm.observer.birthTypeCapture;
  assert.equal(census.primarySamplesMutated, false);
  for (const [pid, rawType, role, growthBytes] of [[24792, "unknown", "renderer", 67649536], [32844, "browser", "browser", 50647040]]) {
    const before = loaded.find(p => p.pid === pid), after = cleanup.find(p => p.pid === pid);
    assert.equal(before.creationFileTime, after.creationFileTime);
    assert.equal(before.type, rawType);
    assert.equal(after.type, rawType);
    const record = census.records.find(p => ["pid", "parentPid", "creationFileTime", "createdAt"].every(key => p[key] === before[key]));
    assert.equal(record.status, "classified");
    assert.equal(record.type, role);
    assert.equal(after.privateBytes - before.privateBytes, growthBytes);
  }
});

test("post-gate Brave cleanup trace separates the retained renderer, browser and GPU without rebasing acceptance", () => {
  const bytes = read(cleanupFile);
  assert.equal(sha(bytes), "ad81d4939be3b45d04c33e5a394f3d6a5e25117b9b4078a9c94b3762cb6a30ff");
  const r = JSON.parse(bytes), [arm] = r.arms, [job] = arm.cases, trace = arm.cleanupTrace;
  assert.equal(r.status, "completed-private-brave-cleanup-diagnostic-not-acceptance");
  assert.equal(r.publicAcceptance, false);
  assert.equal(r.fixture.sha256, report.fixture.sha256);
  assert.deepEqual(r.originalAfter, r.originalBefore);
  assert.ok(r.fixtureRuntimeRemoved && r.toolDownloadRemoved && arm.ownedRuntimeRemoved && job.outputRemoved);
  assert.deepEqual(arm.forbiddenRequests, []);
  assert.equal(arm.browserCleanup.status, "owned-observed-pids-absent");
  assert.equal(arm.browserCleanup.rootKillAttempted, false);
  assert.equal(job.validation.outputSha256, report.arms[0].cases[0].validation.outputSha256);
  assert.equal(trace.diagnosticOnly, true);
  assert.equal(trace.nativeAcceptanceCutoffUnchanged, arm.memory.end);
  assert.equal(trace.initialAboveLoadedIdleMiB, 76.5625);
  assert.equal(trace.initialAboveLoadedIdleMiB, arm.memory.cleanupAboveIdleMiB);
  assert.deepEqual(trace.entries.map(e => [e.phase, e.aboveLoadedIdleMiB]), [
    ["idle-hold", 92.0078125], ["remove-selection", 83.9921875], ["navigate-away", 54.55078125],
  ]);
  const [conversion, idle] = arm.inputLifecycleTrace.workers;
  assert.ok(conversion.closedAt < trace.nativeAcceptanceCutoffUnchanged && idle.appearedAt > conversion.closedAt);
  assert.ok(idle.closedAt >= trace.entries[2].started && idle.closedAt <= trace.entries[2].finished);
  const rows = archive(arm), { start, end } = job.conversionMemory;
  assert.deepEqual(summarizeProtectedWindow(rows, { start, end }, arm.blank.privateBytes), job.conversionMemory);
  const endpoints = [arm.loaded, arm.cleanupStable, ...trace.entries.map(e => e.stable)].map(stable => {
    const row = rows.find(r => r.timestamp === stable.lastTimestamp);
    assert.equal(row.processes.reduce((total, p) => total + p.privateBytes, 0), row.privateBytes);
    return row.processes;
  });
  for (const [pid, role, removeDelta, navigationDelta] of [
    [24856, "renderer", -10.89453125, -7.27734375],
    [24836, "browser", 0.0625, -4.1484375],
    [31376, "gpu-process", 2.61328125, -35.08984375],
  ]) {
    const matches = endpoints.map(processes => processes.find(p => p.pid === pid));
    assert.equal(new Set(matches.map(p => p.creationFileTime)).size, 1);
    const record = arm.observer.birthTypeCapture.records.find(p =>
      ["pid", "parentPid", "createdAt", "creationFileTime"].every(key => p[key] === matches[0][key]));
    assert.equal(record.status, "classified");
    assert.equal(record.type, role);
    assert.equal((matches[3].privateBytes - matches[2].privateBytes) / mib, removeDelta);
    assert.equal((matches[4].privateBytes - matches[3].privateBytes) / mib, navigationDelta);
  }
});
