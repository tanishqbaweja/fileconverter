import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { assertMkvRecoveryPage, currentBraveMkvProductionRecovery, currentEdgeMkvProductionRecovery,
  readCurrentBraveMkvProductionRecovery, replayMkvProductionRecovery } from "../scripts/lib/mkv-current-production-recovery.mjs";

const read = file => readFile(new URL(`../${file}`, import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const bytes = await read(currentBraveMkvProductionRecovery.file);
const edgeBytes = await read(currentEdgeMkvProductionRecovery.file);
const report = JSON.parse(bytes), [arm] = report.arms;
const bind = (body = bytes, pin = arm.browser, sources = report.sourcePins, native = report.candidateBuild) =>
  readCurrentBraveMkvProductionRecovery(body, native, sources, pin);

test("installed Brave small receipt binds genuine served output, recovery and browser teardown", async () => {
  const proof = bind();
  assert.equal(proof.cleanSmallBraveRecoveryVerified, true);
  assertMkvRecoveryPage(arm.productionPageBinding, proof);
  assert.deepEqual(proof.inspector, { asset: arm.mediaInspection.asset, sha256: arm.mediaInspection.sha256 });
  assert.equal(arm.cases[1].cancellationBefore.outputBytes, 14930949);
  assert.equal(arm.cases[3].metrics.outputBytes, 0);
  assert.deepEqual(arm.cases.filter(row => row.state === "complete").map(row => [row.metrics.outputBytes, row.validation.outputSha256]),
    Array(3).fill([11894121, "19adadcc74ba2a2acde01de262303ba2dcc43035de371999160c115eb7d750e9"]));
  assert.equal(arm.browserCleanup.observedPids.length, 20);
  assert.equal(arm.serverCleanup.ownedRootAbsent, true);
  assert.deepEqual(await replayMkvProductionRecovery({ ...report, productionDirectRecoveryReference: proof }, read), proof);
  await assert.rejects(replayMkvProductionRecovery({ ...report, browserId: "edge", productionDirectRecoveryReference: proof }, read), /different Chromium distribution/);
});

test("replay keeps every observed Brave process and leaves a missing sample unavailable", async () => {
  assert.equal(arm.archive.file, currentBraveMkvProductionRecovery.file.replace(/\.json$/, "-production-direct-native.json.gz"));
  const packed = await read(arm.archive.file);
  assert.equal(packed.byteLength, arm.archive.bytes);
  assert.equal(sha(packed), arm.archive.sha256);
  const raw = gunzipSync(packed, { maxOutputLength: 16 * 1048576 });
  assert.equal(sha(raw), arm.archive.decodedSha256);
  const active = JSON.parse(raw).filter(s => Date.parse(s.timestamp) >= arm.memory.start && Date.parse(s.timestamp) <= arm.memory.end);
  const valid = active.filter(s => s.privateBytes !== null && Array.isArray(s.processes));
  for (const s of valid) assert.equal(s.processes.reduce((sum, p) => sum + p.privateBytes, 0), s.privateBytes);
  assert.equal(valid.length, 235);
  assert.equal(active.length - valid.length, 1);
  const peak = valid.reduce((a, b) => a.privateBytes >= b.privateBytes ? a : b);
  assert.deepEqual(peak, arm.memory.peak);
  assert.equal((peak.privateBytes - arm.blank.privateBytes) / 1048576, 215.82421875);
  assert.equal((arm.cleanupStable.privateBytes - arm.loaded.privateBytes) / 1048576, 74.765625);
});

test("Brave scaling fails closed on changed receipt, browser, worker, inspector, or native core", async () => {
  const otherHash = "a".repeat(64);
  assert.throws(() => bind(Buffer.concat([bytes, Buffer.from("\n")])));
  assert.throws(() => bind(edgeBytes));
  assert.throws(() => bind(bytes, { ...arm.browser, library: { ...arm.browser.library, sha256: otherHash } }), /changed during qualification/);
  for (const file of ["app/converter/ConverterApp.tsx", "lib/media-source-inspection.ts", "workers/conversion.worker.ts"]) {
    assert.throws(() => bind(bytes, arm.browser, { ...report.sourcePins, [file]: otherHash }), /changed production source/);
  }
  assert.throws(() => bind(bytes, arm.browser, report.sourcePins, { ...report.candidateBuild, runId: "wrong" }), /Exact native build/);
  const runner = (await read("scripts/qualify-mkv-direct-reuse.mjs")).toString();
  const recover = runner.indexOf("readCurrentBraveMkvProductionRecovery(recoveryBytes");
  const bundles = runner.indexOf("assertMkvRecoveryPage(await readBuiltMkvConverterPage(root)");
  const fixture = runner.indexOf('fixtureRuntime = await createOwnedRuntimeScratch("mkv-direct-reuse-fixture-")');
  assert.ok(recover > 0 && recover < bundles && bundles < fixture);
  assert.match(runner, /for \(const count of largeScalingRepeats \? \[3, 1\] : \[1\]\)/);
});
