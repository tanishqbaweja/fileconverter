// Numeric fixture oracle, not a generic SVG parser or conversion algorithm.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

export const blurProbeSize = Object.freeze({ width: 960, height: 540 });
const rects = Object.freeze([[240, 198, 480, 144], [76, 90, 11, 13], [849, 420, 3, 3]].map(Object.freeze));
const axes = [["horizontal", 6, 0], ["vertical", 0, 6], ["both", 6, 6]];

export function svgBlurKernelProbeVariants() {
  const { width, height } = blurProbeSize;
  return axes.map(([name, x, y]) => {
    const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
      `<defs><filter id="control" x="0" y="0" width="${width}" height="${height}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse">` +
      `<feGaussianBlur in="SourceAlpha" stdDeviation="${x} ${y}" edgeMode="none"/></filter></defs><g filter="url(#control)">` +
      rects.map(([left, top, w, h]) => `<rect x="${left}" y="${top}" width="${w}" height="${h}" fill="#ffffff"/>`).join("") + "</g></svg>\n";
    return { name: `blur-${name}`, sigmaX: x, sigmaY: y, source, bytes: Buffer.byteLength(source),
      sha256: createHash("sha256").update(source).digest("hex") };
  });
}

// Three-box approximation from Filter Effects 1, Gaussian Blur. Multiplying
// the three integer filter responses preserves their weights before rounding.
export function filterEffectsBoxKernel(sigma) {
  if (sigma === 0) return [1];
  assert.ok(Number.isFinite(sigma) && sigma >= 2 && sigma <= 12);
  const d = Math.floor(sigma * 3 * Math.sqrt(2 * Math.PI) / 4 + 0.5);
  let weights = [1];
  for (const length of [d, d, d + Number(d % 2 === 0)]) {
    const next = Array(weights.length + length - 1).fill(0);
    for (const [index, weight] of weights.entries()) for (let tap = 0; tap < length; tap++) next[index + tap] += weight;
    weights = next;
  }
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map(weight => weight / total);
}

function sampledGaussianKernel(sigma) {
  if (sigma === 0) return [1];
  const radius = Math.ceil(3 * sigma);
  const weights = Array.from({ length: 2 * radius + 1 }, (_, i) => Math.exp(-((i - radius) ** 2) / (2 * sigma ** 2)));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map(weight => weight / total);
}

function controlMask() {
  const { width, height } = blurProbeSize, mask = new Uint8Array(width * height);
  for (const [x, y, w, h] of rects) for (let row = y; row < y + h; row++) mask.fill(255, width * row + x, width * row + x + w);
  return mask;
}

function pass(input, weights, horizontal, round) {
  if (weights.length === 1) return input;
  const { width, height } = blurProbeSize;
  const output = round ? new Uint8Array(input.length) : new Float64Array(input.length);
  const radius = weights.length >> 1, step = horizontal ? 1 : width;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const p = y * width + x, axis = horizontal ? x : y, size = horizontal ? width : height;
    let value = 0;
    for (let offset = Math.max(-radius, -axis); offset <= Math.min(radius, size - 1 - axis); offset++)
      value += weights[offset + radius] * input[p + offset * step];
    output[p] = round ? Math.round(value + 1e-9) : value;
  }
  return output;
}

export function compareSvgBlurKernelModels(name, decodedRgba) {
  const variant = svgBlurKernelProbeVariants().find(v => v.name === name);
  assert.ok(variant, "Unexpected blur probe variant");
  const { width, height } = blurProbeSize, count = width * height;
  assert.equal(decodedRgba.length, count * 4);
  const mask = controlMask(), alpha = new Uint8Array(count);
  for (let pixel = 0; pixel < count; pixel++) alpha[pixel] = decodedRgba[pixel * 4 + 3];
  const models = [];
  for (const [kind, build] of [["filter-effects-three-box", filterEffectsBoxKernel], ["sampled-gaussian-three-sigma", sampledGaussianKernel]]) {
    const x = build(variant.sigmaX), y = build(variant.sigmaY);
    const alternatives = variant.sigmaX && variant.sigmaY ? [["xy", false], ["xy", true], ["yx", true]] : [[variant.sigmaX ? "x" : "y", true]];
    for (const [order, intermediateRound] of alternatives) {
      const candidate = order === "yx" ? pass(pass(mask, y, false, intermediateRound), x, true, true)
        : pass(pass(mask, x, true, intermediateRound), y, false, true);
      let mismatchedPixels = 0, maximumAbsoluteError = 0, sumAbsoluteError = 0;
      for (let i = 0; i < count; i++) {
        const error = Math.abs(alpha[i] - candidate[i]);
        if (error) mismatchedPixels++;
        maximumAbsoluteError = Math.max(maximumAbsoluteError, error); sumAbsoluteError += error;
      }
      models.push({ kind, order, intermediateRound, mismatchedPixels, maximumAbsoluteError, sumAbsoluteError });
    }
  }
  assert.ok(alpha.some(n => n > 0 && n < 255) && alpha.some(n => n === 0), "Not a genuine blurred alpha control");
  const center = axis => {
    const values = [], y = 270, x = 480;
    for (let d = -20; d <= 20; d++) values.push(axis === "x" ? alpha[y * width + 240 + d] : alpha[(198 + d) * width + x]);
    return values;
  };
  return { pixelsCompared: count, alphaSha256: createHash("sha256").update(alpha).digest("hex"),
    centerHorizontalStep: center("x"), centerVerticalStep: center("y"), models };
}
