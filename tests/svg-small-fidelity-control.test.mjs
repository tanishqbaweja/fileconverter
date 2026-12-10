import assert from "node:assert/strict";
import { readHistoricalSvgQualificationSuite } from "./helpers/historical-browser-suites.mjs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
import { makeSvgSmallFidelityControl } from "../scripts/lib/svg-small-fidelity-control.mjs";
import { createOwnedRuntimeScratch } from "../scripts/lib/owned-runtime-scratch.mjs";
test("paired small control compares production full/nativePNG and strip/streamedPNG on exact same native source; never substitutes for6M gates",async()=>{
  const runtime=await createOwnedRuntimeScratch("svg-reproduced-qualification-");
  try{
    const result=makeSvgSmallFidelityControl({root:process.cwd(),runtime:runtime.directory,
      workerPin:{file:path.join(runtime.directory,"private-svg-strip-worker.mjs"),centralRows:128,bytes:1234,sha256:"a".repeat(64)},
      driverBytes:await readFile("scripts/test-source-built-svg-candidate.mjs"),suiteBytes:readHistoricalSvgQualificationSuite(),
      generatorBytes:await readFile("scripts/generate-svg-stress-fixture.py"),controlTestBytes:await readFile("scripts/lib/svg-small-fidelity-test.txt")});
    assert.equal(result.proof.diagnosticOnly,true);assert.equal(result.proof.fullOriginal6MStressReplacement,false);
    assert.equal(result.proof.publicPromotion,false);assert.match(result.driver,/paired-svg-fidelity-control/);
    assert.match(result.driver,/pins.experimentalMaximumBytes, 100663296/);assert.match(result.driver,/incrementalPrivateMiB <= 250/);
    assert.match(result.suite,/if\(!svgDiagnosticStripMode\)\{await route.continue\(\);return;\}/);
    assert.match(result.suite,/for\(const mode of \["full","strip"\]\)/);
    assert.match(result.suite,/expect\(results\[0\].rgbaSha256\).toBe\(results\[1\].rgbaSha256\)/);
    assert.match(result.suite,/row.minimumBandSsim\).toBeGreaterThanOrEqual\(0.99\)/);
    assert.match(result.suite,/sourceBytes.length\).toBe\(11194\)/);assert.match(result.suite,/timeout:45_000/);
    assert.match(result.suite,/const referencePage=await context.newPage\(\)/);
    assert.match(result.suite,/expect\(referencePage.url\(\)\).toBe\("about:blank"\)/);
    assert.match(result.suite,/finally\{await referencePage.close\(\);\}/);
    assert.doesNotMatch(result.suite,/bypassCSP|setBypassCSP|--disable-web-security/);
    for(const [name,source]of [["driver.mjs",result.driver],["suite.ts",result.suite]])
      assert.deepEqual(ts.createSourceFile(name,source,ts.ScriptTarget.ESNext,true).parseDiagnostics,[],name);
  }finally{await runtime.close();}
});
test("actual paired control proves identical pixels without granting either mode profile acceptance",async()=>{
  const report=JSON.parse(await readFile("evidence/2026-10-28T19-42-13-951Z-svg-small-fidelity-control.json"));
  const result=report.diagnostic;assert.equal(result.results.length,2);assert.equal(result.exactFullVsStripRgbaEqual,true);
  assert.equal(result.results[0].rgbaSha256,result.results[1].rgbaSha256);
  for(const row of result.results){assert.equal(row.wholeSsim,0.99418);assert.equal(row.minimumBandSsim,0.982544);assert.equal(row.alphaExact,true);}
  assert.equal(result.independentlyValidatedEffects,false);assert.equal(result.fullOriginal6MStressReplacement,false);
  assert.equal(report.ownedRuntimeRemoved,true);assert.equal(report.ownerProcessCleanup.status,"owned-identity-absent");
  assert.ok(report.processCleanup.every(row=>row.status==="owned-identity-absent"));
  assert.deepEqual(report.protectedOriginalBefore,report.protectedOriginalAfter);
});
