import assert from "node:assert/strict";
import test from "node:test";
import { compareSvgBlurOpacity, svgBlurOpacityVariants } from "../scripts/lib/svg-blur-opacity-control.mjs";
import { blurProbeSize } from "../scripts/lib/svg-shadow-kernel-control.mjs";

test("opacity atlas uses known alpha and compares actual split orders without any runtime claims", () => {
  const variants = svgBlurOpacityVariants(), proof = new Map(variants.map(v => [v.name, v]));
  assert.equal(new Set(variants.map(v => v.sha256)).size, 6);
  assert.doesNotMatch(proof.get("opacity-raw").source, /<filter|feGaussianBlur/);
  assert.match(proof.get("opacity-xy").source, /in="SourceAlpha" stdDeviation="6 0".*result="first".*in="first" stdDeviation="0 6"/);
  assert.match(proof.get("opacity-yx").source, /in="SourceAlpha" stdDeviation="0 6".*result="first".*in="first" stdDeviation="6 0"/);
  for (const v of variants) assert.doesNotMatch(v.source, /<script|\shref=|<image /);
  const { width, height } = blurProbeSize, alpha = new Uint8Array(width * height);
  for (const m of proof.get("opacity-raw").source.matchAll(/<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)" fill="#fff" fill-opacity="([^"]+)"/g)) {
    const [x, y, w, h, opacity] = m.slice(1).map(Number);
    for (let row = y; row < y + h; row++) alpha.fill(Math.round(opacity * 255), row * width + x, row * width + x + w);
  }
  const all = new Map(variants.map(v => [v.name, alpha.slice()]));
  const control = compareSvgBlurOpacity(all);
  assert.equal(control.raw.mismatches, 0);
  assert.deepEqual(control.opacityScaling.map(r => [r.opacity, r.mismatches]), [[128, 0], [64, 0], [17, 0]]);
  assert.ok(Object.values(control.twoAxis).every(r => r.mismatches === 0));
  assert.equal(control.productionAcceptance, false);
  all.get("opacity-yx")[6] = 19;
  assert.equal(compareSvgBlurOpacity(all).twoAxis.splitYX.maxError, 19);
  all.get("opacity-joint")[3] = 7;
  assert.equal(compareSvgBlurOpacity(all).haloNonzero, 1);
});
