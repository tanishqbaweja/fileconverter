// Fixed, non-overlapping integer-aligned alpha probes; never accepts external SVG.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { blurProbeSize } from "./svg-shadow-kernel-control.mjs";

const { width, height } = blurProbeSize, pixels = width * height;
const cellWidth = width / 2, cellHeight = height / 2, padding = 24;
const levels = [255, 128, 64, 17];
const shapes = [[72, 65, 272, 126], [400, 47, 11, 13], [416, 205, 1, 1]];
const hash = value => createHash("sha256").update(value).digest("hex");
const cells = levels.map((opacity, i) => ({ opacity, x: (i % 2) * cellWidth, y: Math.floor(i / 2) * cellHeight }));
const pass = (x, y, input, result) => `<feGaussianBlur in="${input}" stdDeviation="${x} ${y}" edgeMode="none"${result ? ` result="${result}"` : ""}/>`;
const variants = [
  ["opacity-raw", ""],
  ["opacity-x", pass(6, 0, "SourceAlpha")],
  ["opacity-y", pass(0, 6, "SourceAlpha")],
  ["opacity-joint", pass(6, 6, "SourceAlpha")],
  ["opacity-xy", pass(6, 0, "SourceAlpha", "first") + pass(0, 6, "first")],
  ["opacity-yx", pass(0, 6, "SourceAlpha", "first") + pass(6, 0, "first")],
];

export function svgBlurOpacityVariants() {
  const body = cells.flatMap(cell => shapes.map(([x, y, w, h]) =>
    `<rect x="${cell.x + x}" y="${cell.y + y}" width="${w}" height="${h}" fill="#fff" fill-opacity="${cell.opacity / 255}"/>`)).join("");
  return variants.map(([name, filters]) => {
    const head = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`;
    const definition = filters ? `<defs><filter id="control" x="0" y="0" width="${width}" height="${height}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse">${filters}</filter></defs>` : "";
    const source = `${head}${definition}<g${filters ? ' filter="url(#control)"' : ""}>${body}</g></svg>\n`;
    const bytes = Buffer.byteLength(source); assert.ok(bytes < 2048);
    return { name, source, sha256: hash(source), bytes };
  });
}

function expectedRaw() {
  const alpha = new Uint8Array(pixels);
  for (const cell of cells) for (const [x, y, w, h] of shapes) {
    for (let row = y; row < y + h; row++) {
      const start = (cell.y + row) * width + cell.x + x;
      alpha.fill(cell.opacity, start, start + w);
    }
  }
  return alpha;
}

function stats(predicted, actual) {
  assert.equal(predicted.length, actual.length);
  const histogram = Array(256).fill(0);
  let mismatches = 0, maxError = 0, sumAbsoluteError = 0, firstWorstIndex = null;
  for (let i = 0; i < actual.length; i++) {
    const error = Math.abs(predicted[i] - actual[i]);
    histogram[error]++; sumAbsoluteError += error;
    if (error) mismatches++;
    if (error > maxError) { maxError = error; firstWorstIndex = i; }
  }
  return { compared: predicted.length, mismatches, maxError, sumAbsoluteError, firstWorstIndex, histogram: histogram.slice(0, maxError + 1) };
}

function predictProduct(xOnly, yOnly) {
  const output = new Uint8Array(pixels), claimed = new Uint8Array(pixels);
  for (const cell of cells) for (const [left, top, w, h] of shapes) {
    const centerX = cell.x + left + Math.floor(w / 2), centerY = cell.y + top + Math.floor(h / 2);
    for (let y = cell.y + top - padding; y < cell.y + top + h + padding; y++) {
      for (let x = cell.x + left - padding; x < cell.x + left + w + padding; x++) {
        assert.ok(x >= cell.x && x < cell.x + cellWidth && y >= cell.y && y < cell.y + cellHeight);
        const p = y * width + x; assert.equal(claimed[p], 0, "Product halos must be disjoint");
        claimed[p] = 1;
        output[p] = Math.min(255, Math.round(xOnly[centerY * width + x] * yOnly[y * width + centerX] / cell.opacity));
      }
    }
  }
  return { output, claimed };
}

export function compareSvgBlurOpacity(readbacks) {
  assert.deepEqual([...readbacks.keys()], variants.map(v => v[0]));
  const probes = [...readbacks].map(([name, alpha]) => {
    assert.ok(alpha instanceof Uint8Array && alpha.length === pixels);
    assert.ok(alpha.some(x => x === 0) && alpha.some(x => x === 255));
    return { name, alphaSha256: hash(alpha) };
  });
  const raw = stats(expectedRaw(), readbacks.get("opacity-raw"));
  const joint = readbacks.get("opacity-joint"), xy = readbacks.get("opacity-xy"), yx = readbacks.get("opacity-yx");
  const { output, claimed } = predictProduct(readbacks.get("opacity-x"), readbacks.get("opacity-y"));
  const haloNonzero = joint.reduce((n, alpha, i) => n + Number(alpha !== 0 && claimed[i] === 0), 0);
  const opacityScaling = cells.slice(1).map(cell => {
    const predicted = new Uint8Array(cellWidth * cellHeight), actual = new Uint8Array(predicted.length);
    for (let y = 0; y < cellHeight; y++) for (let x = 0; x < cellWidth; x++) {
      const offset = y * cellWidth + x;
      predicted[offset] = Math.round(joint[y * width + x] * cell.opacity / 255);
      actual[offset] = joint[(y + cell.y) * width + x + cell.x];
    }
    return { opacity: cell.opacity, ...stats(predicted, actual) };
  });
  return { probes, raw, opacityScaling, haloNonzero, twoAxis: {
    splitXY: stats(xy, joint), splitYX: stats(yx, joint), orderEffect: stats(xy, yx), product: stats(output, joint),
  }, generalKernelProven: false, productionAcceptance: false };
}
