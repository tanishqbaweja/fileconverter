import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { blurProbeSize, compareSvgBlurKernelModels, filterEffectsBoxKernel, svgBlurKernelProbeVariants } from "../scripts/lib/svg-shadow-kernel-control.mjs";
import { readArchivedGitSource } from "./helpers/archived-git-source.mjs";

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

test("actual isolated Chrome readback disproves both symmetric models and preserves the axis-specific witness", async () => {
  const bytes = await readFile(new URL("../evidence/2026-12-10T21-02-31-699Z-svg-blur-kernel-reference.json", import.meta.url));
  const r = JSON.parse(bytes), [x, y, both] = r.control.rows;
  assert.equal(createHash("sha256").update(bytes).digest("hex"), "bbc04a04d9615374bdf637ec6c54e3c358193c50df23611eefbddd6940d4ee0c");
  assert.equal(r.executedHead, "cffb096df8c307f8695122902785cadc25b141ae");
  for (const [file, hash] of Object.entries(r.sourcePins)) readArchivedGitSource(r.executedHead, file, hash);
  assert.equal(r.status, "completed-isolated-svg-blur-kernel-comparison-not-conversion-acceptance");
  assert.deepEqual(r.failures, []);
  for (const row of r.control.rows) {
    assert.equal(row.pixelsCompared, 518400);
    assert.equal(row.sourceSha256, svgBlurKernelProbeVariants().find(v => v.name === row.name).sha256);
    assert.ok(row.models.every(m => m.mismatchedPixels > 0 && m.maximumAbsoluteError > 0));
  }
  const best = both.models.reduce((a, b) => a.sumAbsoluteError <= b.sumAbsoluteError ? a : b);
  assert.equal(best.kind, "sampled-gaussian-three-sigma"); assert.equal(best.mismatchedPixels, 18991);
  assert.equal(best.maximumAbsoluteError, 3);
  const sharedMismatch = x.centerHorizontalStep.filter((value, index) => value !== y.centerVerticalStep[index]).length;
  const complementError = step => Math.max(...step.slice(0, 20).map((value, index) => Math.abs(value + step[39 - index] - 255)));
  assert.equal(sharedMismatch, 26);
  assert.equal(complementError(x.centerHorizontalStep), 5);
  assert.equal(complementError(y.centerVerticalStep), 1);
  assert.deepEqual(both.centerHorizontalStep, x.centerHorizontalStep);
  assert.deepEqual(both.centerVerticalStep, y.centerVerticalStep);
  assert.equal(r.control.cleanup.status, "owned-observed-pids-absent");
  assert.equal(r.control.cleanup.rootKillAttempted, false); assert.equal(r.control.blockedRequests, 0);
  assert.equal(r.temporaryReferencesRemoved, true);
  assert.equal(r.productionConversionTested, false); assert.equal(r.publicPromotion, false);
});
