import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { compareSvgBlurOpacity, svgBlurOpacityVariants } from "../scripts/lib/svg-blur-opacity-control.mjs";
import { blurProbeSize } from "../scripts/lib/svg-shadow-kernel-control.mjs";
import { readArchivedGitSource } from "./helpers/archived-git-source.mjs";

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

test("actual Chrome 159 rules out both split orders, product, and post-blur opacity rescaling as exact", async () => {
  const file = "evidence/2026-12-11T10-31-51-685Z-svg-blur-opacity-reference.json";
  const bytes = await readFile(new URL("../" + file, import.meta.url));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), "24573a3200a9622887497666a45224384debe42dcf5616e8ed81b6b540d0b964");
  const r = JSON.parse(bytes), c = r.control;
  assert.equal(r.executedHead, "a5256f55148f7bac0b084a703f2db4d36de89643");
  for (const [name, sha] of Object.entries(r.sourcePins)) readArchivedGitSource(r.executedHead, name, sha);
  assert.equal(r.status, "completed-svg-blur-opacity-reference-not-conversion-acceptance");
  assert.equal(r.browser.version, "159.0.8154.58");
  assert.equal(c.prior.exactBrowserCode, false);
  assert.deepEqual(c.proofs.map(p => [p.name, p.sourceBytes, p.sourceSha256]),
    svgBlurOpacityVariants().map(v => [v.name, v.bytes, v.sha256]));
  assert.equal(c.raw.mismatches, 0);
  assert.equal(c.raw.compared, 518400);
  assert.equal(c.haloNonzero, 0);
  const compact = measure => [measure.mismatches, measure.maxError, measure.sumAbsoluteError];
  assert.deepEqual(Object.values(c.twoAxis).map(compact), [[3668, 1, 3668], [4601, 2, 4622], [4612, 2, 4630], [3808, 2, 3824]]);
  assert.deepEqual(c.opacityScaling.map(row => [row.opacity, ...compact(row)]),
    [[128, 8903, 1, 8903], [64, 6576, 1, 6576], [17, 2194, 1, 2194]]);
  for (const measure of [c.raw, ...Object.values(c.twoAxis), ...c.opacityScaling]) {
    assert.equal(measure.histogram.reduce((sum, n) => sum + n, 0), measure.compared);
    assert.equal(measure.histogram.reduce((sum, n, error) => sum + n * error, 0), measure.sumAbsoluteError);
  }
  assert.equal(c.cleanup.status, "owned-observed-pids-absent");
  assert.equal(c.cleanup.rootKillAttempted, false);
  assert.equal(c.blockedRequests, 0);
  assert.equal(r.temporaryReferencesRemoved, true);
  assert.equal(r.productionConversionTested, false);
  assert.equal(r.publicPromotion, false);
});
