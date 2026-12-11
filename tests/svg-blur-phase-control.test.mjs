import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { compareSvgBlurPhases, svgBlurPhaseVariants, svgPhaseAlpha } from "../scripts/lib/svg-blur-phase-control.mjs";
import { blurProbeSize, svgBlurKernelProbeVariants } from "../scripts/lib/svg-shadow-kernel-control.mjs";
import { readArchivedGitSource } from "./helpers/archived-git-source.mjs";

const { width, height } = blurProbeSize, count = width * height;

test("fixed blur phase inputs preserve the historical control and never accept arbitrary SVG", () => {
  const variants = svgBlurPhaseVariants(), byName = new Map(variants.map(v => [v.name, v]));
  assert.equal(variants.length, 10);
  assert.equal(new Set(variants.map(v => v.sha256)).size, variants.length);
  assert.equal(variants[0].source, svgBlurKernelProbeVariants().find(v => v.name === "blur-both").source);
  assert.match(byName.get("phase-half").source, /<rect x="240.5" y="198.5"/);
  assert.match(byName.get("phase-mirror-y").source, /<rect x="76" y="437"/);
  assert.doesNotMatch(byName.get("raw-base").source, /<g filter=/);
  for (const v of variants) {
    assert.ok(v.bytes < 1024);
    assert.doesNotMatch(v.source, /<script|\shref=|<image /);
  }
  assert.throws(() => svgPhaseAlpha(new Uint8Array(99)), /Expected values/);
  const rgba = Buffer.alloc(count * 4); rgba[7] = 17; rgba[10] = 255;
  const alpha = svgPhaseAlpha(rgba);
  assert.equal(alpha.length, count);
  assert.equal(alpha[1], 17);
  assert.equal(alpha[2], 0);
});

function synthetic() {
  const reference = new Uint8Array(count), raw = new Uint8Array(count);
  for (let y = 51; y <= 90; y++) for (let x = 53; x <= 100; x++) {
    const border = x === 53 || x === 100 || y === 51 || y === 90;
    reference[y * width + x] = border ? 109 : 255;
    if (!border) raw[y * width + x] = 255;
  }
  const transform = (a, fx, fy) => {
    const out = new Uint8Array(count);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++)
      if (a[y * width + x]) out[fy(y) * width + fx(x)] = a[y * width + x];
    return out;
  };
  const half = a => {
    const out = new Uint8Array(count);
    for (let y = 1; y < height; y++) for (let x = 1; x < width; x++) {
      const p = y * width + x;
      out[p] = Math.round((a[p] + a[p - 1] + a[p - width] + a[p - width - 1]) / 4);
    }
    return out;
  };
  const h = half(reference), id = n => n;
  return new Map([
    ["phase-base", reference], ["phase-x1", transform(reference, x => x + 1, id)], ["phase-y1", transform(reference, id, y => y + 1)],
    ["phase-xy7", transform(reference, x => x + 7, y => y + 7)], ["phase-mirror-x", transform(reference, x => width - 1 - x, id)],
    ["phase-mirror-y", transform(reference, id, y => height - 1 - y)], ["phase-half", h],
    ["phase-half-plus-one", transform(h, x => x + 1, y => y + 1)], ["raw-base", raw], ["raw-half", half(raw)],
  ]);
}

test("exact comparisons recover shift, reflection and half-pixel responses without cropping defects", () => {
  const planes = synthetic(), result = compareSvgBlurPhases(planes);
  assert.equal(result.productionAcceptance, false);
  assert.equal(result.comparisons.length, 8);
  assert.ok(result.comparisons.every(p => p.mismatches === 0 && p.errorHistogram[0] === p.comparedPixels));
  planes.get("phase-mirror-y")[9129] = 12;
  const reflected = compareSvgBlurPhases(planes).comparisons.find(x => x.name === "reflect-y");
  assert.equal(reflected.mismatches, 1);
  assert.equal(reflected.maximumError, 12);
  planes.get("phase-x1")[0] = 10;
  assert.throws(() => compareSvgBlurPhases(planes), /cropped comparison boundary/);
});

test("real Chrome blur keeps integer translation and reflection but does not equal half-pixel interpolation", async () => {
  const bytes = await readFile(new URL("../evidence/2026-12-11T06-49-04-586Z-svg-blur-phase-reference.json", import.meta.url));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), "e28f24fe04588255c181600bd7ac1cf7228bca061491c2ed0d403cecd18504d5");
  const r = JSON.parse(bytes), control = r.control;
  assert.equal(r.executedHead, "c2c940de2e19b54f01ed11da2b8f0631d244b67a");
  assert.equal(r.status, "completed-svg-blur-phase-reference-not-conversion-acceptance");
  for (const [file, hash] of Object.entries(r.sourcePins)) readArchivedGitSource(r.executedHead, file, hash);
  assert.ok(control.prior.exactSource && control.prior.exactAlpha && control.prior.exactPng);
  const known = svgBlurPhaseVariants();
  assert.deepEqual(control.proofs.map(p => [p.name, p.sourceSha256, p.sourceBytes]),
    known.map(v => [v.name, v.sha256, v.bytes]));
  assert.equal(new Set(control.probes.map(p => p.alphaSha256)).size, 10);
  const summary = control.comparisons.map(row => {
    assert.equal(row.omittedNonzero, 0);
    assert.equal(row.errorHistogram.reduce((sum, n) => sum + n, 0), row.comparedPixels);
    assert.equal(row.errorHistogram.reduce((sum, n, error) => sum + n * error, 0), row.sumAbsoluteError);
    assert.equal(row.comparedPixels - row.errorHistogram[0], row.mismatches);
    return [row.name, row.mismatches, row.maximumError];
  });
  assert.deepEqual(summary, [
    ["integer-x-plus-one", 0, 0], ["integer-y-plus-one", 0, 0], ["integer-xy-plus-seven", 0, 0],
    ["reflect-x", 0, 0], ["reflect-y", 0, 0], ["half-phase-plus-one", 0, 0],
    ["half-phase-from-blurred-integer-neighbors", 19965, 5], ["unfiltered-half-from-integer-neighbors", 60, 64],
  ]);
  assert.deepEqual(control.comparisons.at(-1).maximumAt, { x: 76, y: 90, toX: 76, toY: 90, observed: 128, predicted: 64 });
  assert.equal(control.cleanup.status, "owned-observed-pids-absent");
  assert.equal(control.cleanup.rootKillAttempted, false);
  assert.equal(control.blockedRequests, 0);
  assert.equal(r.temporaryReferencesRemoved, true);
  assert.equal(r.productionConversionTested, false);
  assert.equal(r.publicPromotion, false);
});
