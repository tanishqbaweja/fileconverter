// Fixed-source SVG controls only. No production parsing, external SVG, or new fidelity threshold.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { blurProbeSize, svgBlurKernelProbeVariants } from "./svg-shadow-kernel-control.mjs";

const { width, height } = blurProbeSize;
const count = width * height;
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const rects = [[240, 198, 480, 144], [76, 90, 11, 13], [849, 420, 3, 3]];
const make = (name, map, unfiltered = false) => {
  const { source: template } = svgBlurKernelProbeVariants().find(v => v.name === "blur-both");
  const head = template.slice(0, template.indexOf("<rect "));
  const declaration = unfiltered ? head.replace('<g filter="url(#control)">', "<g>") : head;
  const source = declaration + rects.map(([x, y, w, h]) => {
    const [left, top] = map(x, y, w, h);
    return `<rect x="${left}" y="${top}" width="${w}" height="${h}" fill="#ffffff"/>`;
  }).join("") + "</g></svg>\n";
  return { name, source, bytes: Buffer.byteLength(source), sha256: hash(source) };
};

export function svgBlurPhaseVariants() {
  const move = (dx, dy) => (x, y) => [x + dx, y + dy];
  return [
    make("phase-base", move(0, 0)),
    make("phase-x1", move(1, 0)),
    make("phase-y1", move(0, 1)),
    make("phase-xy7", move(7, 7)),
    make("phase-mirror-x", (x, y, w) => [width - x - w, y]),
    make("phase-mirror-y", (x, y, _w, h) => [x, height - y - h]),
    make("phase-half", move(0.5, 0.5)),
    make("phase-half-plus-one", move(1.5, 1.5)),
    make("raw-base", move(0, 0), true),
    make("raw-half", move(0.5, 0.5), true),
  ];
}

export function svgPhaseAlpha(rgba) {
  assert.equal(rgba.length, count * 4);
  assert.ok(rgba instanceof Uint8Array);
  const alpha = new Uint8Array(count);
  for (let i = 0; i < count; i++) alpha[i] = rgba[4 * i + 3];
  return alpha;
}

function compareRows(name, a, b, { dx = 0, dy = 0, reflectX = false, reflectY = false, half = false } = {}) {
  assert.ok((!reflectX && !reflectY) || (dx === 0 && dy === 0 && !half));
  assert.ok(!half || (dx === 0 && dy === 0));
  let comparedPixels = 0, mismatches = 0, maximumError = 0, sumAbsoluteError = 0, omittedNonzero = 0, maximumAt = null;
  const byError = Array(256).fill(0);
  const at = (array, x, y) => array[y * width + x];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const toX = reflectX ? width - 1 - x : x + dx, toY = reflectY ? height - 1 - y : y + dy;
    if (toX >= width || toY >= height || (half && (x === 0 || y === 0))) {
      if ((half ? at(b, x, y) : at(a, x, y)) !== 0) omittedNonzero++;
      continue;
    }
    const observed = at(b, toX, toY);
    const predicted = half ? Math.round((at(a, x, y) + at(a, x - 1, y) + at(a, x, y - 1) + at(a, x - 1, y - 1)) / 4)
      : at(a, x, y);
    const error = Math.abs(observed - predicted);
    comparedPixels++; byError[error]++; sumAbsoluteError += error;
    if (error) mismatches++;
    if (error > maximumError) { maximumError = error; maximumAt = { x, y, toX, toY, observed, predicted }; }
  }
  // The reference shape is well inside the canvas; ensure the corresponding
  // excluded destination strips are transparent too, not hiding clipped ink.
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++)
    if ((x < dx || y < dy) && at(b, x, y) !== 0) omittedNonzero++;
  assert.equal(omittedNonzero, 0, "Nontransparent alpha at a cropped comparison boundary");
  return { name, comparedPixels, mismatches, maximumError, sumAbsoluteError, maximumAt, omittedNonzero,
    errorHistogram: byError.slice(0, maximumError + 1) };
}

export function compareSvgBlurPhases(readbacks) {
  const known = svgBlurPhaseVariants(), expected = known.map(v => v.name);
  assert.deepEqual([...readbacks.keys()], expected);
  const probes = expected.map(name => {
    const alpha = readbacks.get(name);
    assert.ok(alpha instanceof Uint8Array && alpha.length === count);
    assert.ok(alpha.some(x => x === 0) && alpha.some(x => x === 255), "Expected clear area and opaque rectangle interior");
    if (name !== "raw-base") assert.ok(alpha.some(x => x !== 0 && x !== 255), "Expected partial edge coverage");
    return { name, alphaSha256: hash(alpha) };
  });
  const a = readbacks.get("phase-base"), half = readbacks.get("phase-half");
  const comparisons = [
    compareRows("integer-x-plus-one", a, readbacks.get("phase-x1"), { dx: 1 }),
    compareRows("integer-y-plus-one", a, readbacks.get("phase-y1"), { dy: 1 }),
    compareRows("integer-xy-plus-seven", a, readbacks.get("phase-xy7"), { dx: 7, dy: 7 }),
    compareRows("reflect-x", a, readbacks.get("phase-mirror-x"), { reflectX: true }),
    compareRows("reflect-y", a, readbacks.get("phase-mirror-y"), { reflectY: true }),
    compareRows("half-phase-plus-one", half, readbacks.get("phase-half-plus-one"), { dx: 1, dy: 1 }),
    compareRows("half-phase-from-blurred-integer-neighbors", a, half, { half: true }),
    compareRows("unfiltered-half-from-integer-neighbors", readbacks.get("raw-base"), readbacks.get("raw-half"), { half: true }),
  ];
  const step = (source, axis, center, fixed) => Array.from({ length: 41 }, (_, i) =>
    axis === "x" ? source[fixed * width + center + i - 20] : source[(center + i - 20) * width + fixed]);
  return { probes, comparisons, representativeSteps: {
    integerX: step(a, "x", 240, 270), integerY: step(a, "y", 198, 480),
    halfX: step(half, "x", 240, 270), halfY: step(half, "y", 198, 480),
  }, generalKernelProven: false, productionAcceptance: false };
}
