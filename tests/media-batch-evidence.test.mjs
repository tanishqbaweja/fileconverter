import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import test from "node:test";
import { summarizeProtectedWindow } from "../scripts/lib/mkv-protected-repeat-contract.mjs";
import { inspectMediaSource } from "../lib/media-source-inspection.ts";
import { openAsBlob } from "node:fs";

const read = file => readFile(new URL("../" + file, import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
async function replay(file, expected) {
  const bytes = await read(file);
  assert.equal(sha(bytes), expected);
  const report = JSON.parse(bytes);
  assert.equal(report.status, "failed-media-batch");
  assert.ok(report.headless && report.blank.stable && report.loaded.stable);
  assert.deepEqual(report.forbiddenRequests, []);
  assert.ok(report.birthCleanup.allObservedBirthsAbsent && report.outputsRemoved && report.ownedRuntimeRemoved);
  assert.deepEqual(report.inspectors, { created: 2, retired: 2 });
  for (const s of [report.publicSelection, report.directorySelection]) {
    assert.ok(s.reviewDoesNotBypassBlock && s.exclusionsDisclosed && s.bothTracksCopiedInBothPlans);
    assert.equal(s.selectedLocalPathCount, 2);
    assert.equal(s.contentPayloadsSent, 0);
  }
  const archive = await read(report.archive.file);
  assert.equal(sha(archive), report.archive.sha256);
  const samples = JSON.parse(gunzipSync(archive, { maxOutputLength: 16 * 1048576 }));
  if (report.end) {
    assert.deepEqual(report.memory, summarizeProtectedWindow(samples, { start: report.start, end: report.end }, report.blank.privateBytes));
    assert.equal(report.cleanupAboveIdleMiB, (report.after.privateBytes - report.loaded.privateBytes) / 1048576);
    assert.ok(report.cleanupAboveIdleMiB <= 96);
  }
  return { report, samples };
}

test("the first batch remains a full-tree failure; refreshed workers pass memory, not exact audio", async () => {
  const { report: early, samples } = await replay("evidence/2026-12-20T14-37-56-731Z-media-batch.json",
    "08e25227ea9770d5bc33f98e2db188cb5eb30cb60c590bad6dea284c7106a47f");
  assert.match(early.failures[0], /250 MiB/);
  assert.equal(early.cleanup.terminalState, "cancelled");
  const peak = samples.filter(s => s.privateBytes !== null && Date.parse(s.timestamp) >= early.start)
    .reduce((a, b) => a.privateBytes > b.privateBytes ? a : b);
  assert.equal(peak.privateBytes, peak.processes.reduce((total, p) => total + p.privateBytes, 0));
  assert.equal((peak.privateBytes - early.blank.privateBytes) / 1048576, 278.16796875);
  const { report } = await replay("evidence/2026-12-20T14-40-53-986Z-media-batch.json",
    "6f99d2150997d0a3cf81f236c8287f4a70a7e8e0a481cf9caa8871609211713b");
  assert.equal(report.memory.incrementalPrivateMiB, 238.6484375);
  assert.deepEqual(report.inputs, early.inputs);
  assert.ok(report.codecWorkers[1].closed <= report.codecWorkers[2].created);
  assert.equal(report.outputs.length, 2);
  for (const [i, o] of report.outputs.entries()) {
    assert.equal(o.facts.decoded[0], report.inputs[i].facts.decoded[0]);
    assert.notEqual(o.facts.decoded[1], report.inputs[i].facts.decoded[1]);
  }
});

test("manual transport copy preserves AAC packets but not MKV CodecDelay; neither selection silently defaults to it", async () => {
  const { report: r } = await replay("evidence/2026-12-20T14-44-21-891Z-media-batch.json",
    "3641daf50e16a961395373211c44171b061d5e8e3e1e40bfa7b2893e6bfdb787");
  assert.equal(r.publicSelection.initial, "");
  assert.equal(r.publicSelection.trimWarnings, 2);
  assert.equal(r.directorySelection.trimWarnings, 2);
  assert.equal(r.memory.incrementalPrivateMiB, 236.0546875);
  assert.match(r.failures[0], /Decoded PCM differs/);
  assert.equal(r.outputs.length, 2);
  for (const [i, { facts, binding }] of r.outputs.entries()) {
    const file = i ? "within-test-synthetic-hevc-aac.mkv" : "remux-source.mkv";
    const preview = await inspectMediaSource(await openAsBlob(new URL("../fixtures/media/" + file, import.meta.url)), "mkv");
    const delayNs = preview.streams[1].codecDelayNs;
    assert.equal(delayNs, 21333333);
    const source = r.inputs[i].facts;
    assert.equal(Math.round(delayNs * Number(source.streams[1].sample_rate) / 1e9), source.skipSamples);
    assert.equal(source.skipSamples, 1024);
    assert.equal(facts.skipSamples, 0);
    assert.ok(binding.uniquePhysicalMatch && !binding.convertedCopyCreated);
    assert.deepEqual(facts.streams, source.streams);
    assert.equal(facts.accessUnits, source.accessUnits);
    assert.equal(facts.decoded[0], source.decoded[0]);
    assert.notEqual(facts.decoded[1], source.decoded[1]);
    assert.equal("1,a,SHA256=" + facts.trimmed, source.decoded[1]);
  }
});
