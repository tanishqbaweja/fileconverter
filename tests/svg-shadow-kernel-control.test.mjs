import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { blurProbeSize, compareSvgBlurKernelModels, filterEffectsBoxKernel, svgBlurKernelProbeVariants } from "../scripts/lib/svg-shadow-kernel-control.mjs";

test("probe shapes and radii are fixed and each input uses only SourceAlpha and one blur", () => {
  const variants = svgBlurKernelProbeVariants();
  assert.deepEqual(variants.map(v => [v.name, v.sigmaX, v.sigmaY]), [["blur-horizontal", 6, 0], ["blur-vertical", 0, 6], ["blur-both", 6, 6]]);
  assert.equal(new Set(variants.map(v => v.sha256)).size, 3);
  for (const v of variants) {
    assert.equal(v.sha256, createHash("sha256").update(v.source).digest("hex"));
    assert.match(v.source, /feGaussianBlur in="SourceAlpha" stdDeviation="[06] [06]" edgeMode="none"/);
    assert.doesNotMatch(v.source, /feOffset|feFlood|feMerge|feComposite|<script| href=/);
    assert.ok(v.bytes < 1024);
  }
});

test("the W3C box approximation keeps identity and normalized symmetric integer-response weights", () => {
  assert.deepEqual(filterEffectsBoxKernel(0), [1]);
  const d11 = filterEffectsBoxKernel(6);
  assert.equal(d11.length, 31); assert.equal(d11[15], 91 / 1331);
  const even = filterEffectsBoxKernel(2);
  assert.equal(even.length, 11); assert.equal(even[0], 1 / 80);
  for (const values of [d11, even]) {
    assert.deepEqual(values, [...values].reverse());
    assert.ok(Math.abs(values.reduce((a, b) => a + b, 0) - 1) < 1e-12);
  }
  assert.throws(() => filterEffectsBoxKernel(1)); assert.throws(() => filterEffectsBoxKernel(Infinity));
});

test("comparison rejects external control names or incomplete readback", () => {
  assert.throws(() => compareSvgBlurKernelModels("unknown", []), /Unexpected/);
  assert.throws(() => compareSvgBlurKernelModels("blur-both", new Uint8Array(blurProbeSize.width * blurProbeSize.height * 4 - 1)));
});
