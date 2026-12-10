import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { assertMkvRecoveryPage, currentEdgeMkvProductionRecovery, readCurrentEdgeMkvProductionRecovery, replayMkvProductionRecovery } from "../scripts/lib/mkv-current-production-recovery.mjs";

const read = file => readFile(new URL("../" + file, import.meta.url));
const bytes = await read(currentEdgeMkvProductionRecovery.file);
const report = JSON.parse(bytes), [arm] = report.arms;
const proofFrom = (value = bytes, browser = arm.browser, pins = report.sourcePins, tools = report.candidateBuild) =>
  readCurrentEdgeMkvProductionRecovery(value, tools, pins, browser);

test("Edge repeat prerequisite binds the passed clean recovery, exact normal browser, three output proofs and served assets", async () => {
  const proof = proofFrom();
  assert.equal(proof.browserId, "edge");
  assert.deepEqual(proof.browserPin, arm.browser);
  assert.equal(proof.cleanSmallEdgeRecoveryVerified, true);
  assert.equal(proof.sameProductionSourcesAndNativeCore, true);
  assert.equal(proof.sameStaticCoreAndWorker, true);
  assertMkvRecoveryPage(arm.productionPageBinding, proof);
  assert.deepEqual(proof.inspector, { asset: arm.mediaInspection.asset, sha256: arm.mediaInspection.sha256 });
  assert.deepEqual(await replayMkvProductionRecovery({ ...report, productionDirectRecoveryReference: proof }, read), proof);
  await assert.rejects(replayMkvProductionRecovery({ ...report, browserId: "chrome", productionDirectRecoveryReference: proof }, read), /different Chromium distribution/);
});

test("Edge prerequisite rejects the failed teardown, which cannot be substituted by identical output bytes", async () => {
  const previous = await read("evidence/2026-12-10T00-38-01-069Z-mkv-hevc-header-core-production-static-small.json");
  const failed = JSON.parse(previous), [previousArm] = failed.arms;
  assert.equal(failed.status, "failed-not-acceptance");
  assert.equal(previousArm.cases[0].validation.outputSha256, arm.cases[0].validation.outputSha256);
  assert.throws(() => proofFrom(previous));
});

test("Edge prerequisite fails closed if browser version, installed bytes, app, inspector or native tool differs", () => {
  const hash = "a".repeat(64);
  assert.throws(() => proofFrom(bytes, { ...arm.browser, version: "158.0.4370.62" }));
  assert.throws(() => proofFrom(bytes, { ...arm.browser, library: { ...arm.browser.library, sha256: hash } }), /changed during qualification/);
  for (const file of ["app/converter/ConverterApp.tsx", "workers/conversion.worker.ts",
    "workers/media-source-inspection.worker.ts", "workers/random-access-destination.ts"]) {
    assert.throws(() => proofFrom(bytes, arm.browser, { ...report.sourcePins, [file]: hash }), /changed production source/);
  }
  assert.throws(() => proofFrom(bytes, arm.browser, report.sourcePins, { ...report.candidateBuild, runId: "wrong" }), /Exact native build/);
  assert.throws(() => assertMkvRecoveryPage({ ...proofFrom().page, sha256: hash }, proofFrom()), /does not match small recovery/);
});

test("Edge scale runner checks the receipt and built assets before generating the real large fixture", async () => {
  const owner = (await read("scripts/qualify-mkv-direct-reuse.mjs")).toString();
  const guard = owner.indexOf("readCurrentEdgeMkvProductionRecovery(recoveryBytes");
  const bundle = owner.indexOf("assertMkvRecoveryPage(await readBuiltMkvConverterPage(root)");
  const scratch = owner.indexOf('fixtureRuntime = await createOwnedRuntimeScratch("mkv-direct-reuse-fixture-")');
  const make = owner.indexOf("createLargeMkvScalingSource(fixtureRuntime)");
  assert.ok(guard > 0 && guard < bundle && bundle < scratch && scratch < make);
  assert.match(owner, /assert\.ok\(headerProductionStaticSmall \|\| headerProductionStaticRepeats,/);
  assert.match(owner, /browser: boundEdgeBrowser \?\? boundBraveBrowser \?\? await inspectQualificationBrowser\(\)/);
  assert.match(owner, /const timeoutMs = headerProductionStaticRepeats \? 15000 : 5000/);
  assert.match(owner, /edgeBrowserIdentityLookupFailures/);
  assert.match(owner, /for \(const count of largeScalingRepeats \? \[3, 1\] : \[1\]\)/);
});
