import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { summarizeTimedTextMemory } from "../scripts/lib/timed-text-browser-control.mjs";
import { readArchivedGitSource } from "./helpers/archived-git-source.mjs";

const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const read = file => readFile(new URL(`../evidence/${file}`, import.meta.url));
const from = "7d720dc566d18d00c2c90a2a235e73699cabd175";
const to = "dd7d18b6a1409978f0d63f2bf03805e5f23890aa";
const worker = "workers/xml-conversion.ts";

test("XML benchmark replays both local workloads and the matched browser output scope", async () => {
  const node = await read("2026-12-11T23-18-42-782Z-xml-token-batches-timing.json");
  const browser = await read("2026-12-11T23-22-00-478Z-xml-token-batches-browser.json");
  assert.equal(hash(node), "7ec00ac2b9cb6025c0b082b74ee9562e1cb0319f2bcc92e56a6e261b331d44e7");
  assert.equal(hash(browser), "782bf808cf42e2b37a4ac66d2d4a7939a4b843a9b67f55085d8aa9ba325467cc");
  const raw = JSON.parse(node), r = JSON.parse(browser);
  assert.equal(raw.baselineHead, from);
  assert.equal(r.baselineCommit, from);
  assert.equal(r.executedHead, to);
  readArchivedGitSource(from, worker, raw.baselineSourceSha256);
  assert.equal(raw.candidateSourceSha256, r.sourcePins[worker]);
  for (const [file, sha] of Object.entries(r.sourcePins)) readArchivedGitSource(to, file, sha);
  assert.equal(raw.trialsPerArm, 8);
  assert.equal(raw.order, "AB/BA alternating");
  assert.ok(raw.rows[0].medianMs.candidate < raw.rows[0].medianMs.baseline);
  assert.ok(raw.rows[1].medianMs.candidate > raw.rows[1].medianMs.baseline, "Retain the mixed Node result");
  for (const c of raw.rows) for (const arm of ["baseline", "candidate"]) {
    const sorted = c.elapsed[arm].slice().sort((a, b) => a - b);
    assert.equal(sorted.length, 8);
    assert.equal(c.medianMs[arm], (sorted[3] + sorted[4]) / 2);
    assert.equal(c.peakPendingWrites, 1);
    assert.equal(c.maxWrite, 262144);
  }
  assert.equal(r.status, "passed-matched-browser-timing-not-memory-acceptance");
  assert.ok(r.headless && r.ownedScratchRemoved);
  assert.equal(r.fullTreeMeasured, false);
  assert.equal(r.releaseQualification, false);
  assert.equal(r.measuredPairsPerFixture, 3);
  assert.deepEqual(r.cases.map(c => [c.name, c.verifiedChunksPerOutput, c.inputBytes, c.outputBytes]),
    [["short-structured-events", 36, 1962019, 9198164], ["long-unicode-and-entities", 18, 4726099, 4462148]]);
  for (const c of r.cases) {
    assert.equal(c.baseline.length, 3);
    assert.equal(c.candidate.length, 3);
    assert.equal(c.medianBeforeMs, c.baseline.slice().sort((a, b) => a - b)[1]);
    assert.equal(c.medianAfterMs, c.candidate.slice().sort((a, b) => a - b)[1]);
    assert.equal(c.speedup, c.medianBeforeMs / c.medianAfterMs);
    assert.ok(c.speedup > 1.10);
    assert.deepEqual([c.maximumRead, c.maximumWrite, c.peakPending], [262144, 262144, 1]);
  }
  assert.deepEqual(r.correctnessChecks[0].observedError,
    { message: "XML DTDs and custom or external entities are not supported.", partialOutputBytes: 786432, leftovers: 0 });
});

test("the exact matched XML worker passes a production scale and full-tree replay without rebasing", async () => {
  const bytes = await read("2026-12-11T23-25-59-387Z-xml-token-batches-scale.json");
  assert.equal(hash(bytes), "cef20cc1e5a6521bbd77fd6086d212c2fd58a0d085295c0d9b192e89cebb2c65");
  const r = JSON.parse(bytes);
  assert.equal(r.executedHead, "eb36850f79d5ebba1fc4d1a87faaf587f9f269e2");
  for (const [file, sha] of Object.entries(r.sourcePins)) readArchivedGitSource(r.executedHead, file, sha);
  const timed = JSON.parse(await read("2026-12-11T23-22-00-478Z-xml-token-batches-browser.json"));
  assert.equal(r.workerSha256, timed.candidateSha);
  assert.equal(r.sourcePins[worker], timed.sourcePins[worker]);
  assert.equal(r.status, "passed-single-production-scale-not-release-qualification");
  assert.ok(r.headless && r.singleScaleRegression && r.selection.productionInputElementUsed);
  assert.equal(r.selection.contentPayloadsSent, 0);
  assert.equal(r.browserServicesDisabled, false);
  assert.deepEqual([r.fixture.inputBytes, r.fixture.outputBytes, r.fixture.rows, r.verifiedOutputChunks], [134250229, 126748397, 2727, 484]);
  assert.equal(r.metrics.inputBytes, r.fixture.inputBytes);
  assert.equal(r.metrics.outputBytes, r.fixture.outputBytes);
  assert.deepEqual([r.metrics.maxReadChunkBytes, r.metrics.maxWriteChunkBytes, r.metrics.peakQueuedBytes,
    r.metrics.peakPendingOperations, r.metrics.pendingOperations], [262144, 262144, 262144, 1, 0]);
  const packed = await read(r.nativeArchive.file.split("/").at(-1));
  assert.equal(packed.length, r.nativeArchive.bytes);
  assert.equal(hash(packed), r.nativeArchive.sha256);
  const raw = gunzipSync(packed, { maxOutputLength: 4 * 1048576 });
  assert.equal(hash(raw), r.nativeArchive.decodedSha256);
  const samples = JSON.parse(raw), start = Date.parse(r.activeStart), end = Date.parse(r.activeEnd);
  const active = samples.filter(s => Date.parse(s.timestamp) >= start && Date.parse(s.timestamp) <= end);
  assert.equal(active.length, 34);
  assert.ok(active.every(s => s.privateBytes !== null && s.processes.length &&
    s.processes.reduce((total, p) => total + p.privateBytes, 0) === s.privateBytes));
  assert.deepEqual(summarizeTimedTextMemory(samples, start, end, r.blank, r.loaded), r.memory);
  assert.equal(r.memory.incrementalPrivateMiB, 122.1640625);
  assert.equal((r.cleaned.privateBytes - r.loaded.privateBytes) / 1048576, r.cleanupDriftMiB);
  assert.equal(r.cleanupDriftMiB, 16.18359375);
  assert.deepEqual(r.failures, []);
  assert.equal(r.forbiddenRequests, 0);
  assert.equal(r.ownedBrowserPidsVerifiedAbsent, 48);
  assert.deepEqual(r.browserCleanup.observations.at(-1).current, []);
  assert.equal(r.browserCleanup.rootKillAttempted, false);
  assert.ok(r.serverCleanup.ownedRootAbsent && r.ownedScratchRemoved);
});
