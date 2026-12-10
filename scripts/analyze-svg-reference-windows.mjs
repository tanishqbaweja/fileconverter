// Offline replay of the one retained blur-boundary failure; no browser,
// renderer, codec, converter, or generated media is started or written.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { unzipSync } from "fflate";
import { svgAlphaComponentVariants } from "./lib/svg-alpha-component-variants.mjs";
import { compareRoundedAlphaHistogram, replaySvgReferenceWindows, roundedControlLayout, roundedCornerAnalyticAlpha } from "./lib/svg-reference-window.mjs";

const sha = bytes => createHash("sha256").update(bytes).digest("hex");
async function pinnedRead(path, maxBytes, digest, exactBytes) {
  const location = new URL("../" + path, import.meta.url);
  const info = await stat(location);
  assert.ok(info.isFile() && info.size > 0 && info.size <= maxBytes, "Bounded SVG replay input: " + path);
  if (exactBytes !== undefined) assert.equal(info.size, exactBytes);
  const bytes = await readFile(location);
  assert.equal(bytes.length, info.size);
  assert.equal(sha(bytes), digest, path);
  return bytes;
}

const paths = {
  terminal: "evidence/2026-10-29-svg-blur-boundary-browser-terminal.json",
  browser: "evidence/2026-10-29T21-07-53-775Z-source-svg-browser.json",
  components: "evidence/2026-10-29T21-07-53-279Z-svg-blur-boundary-alpha-components-control.json",
  trace: "output/playwright/2026-10-29T21-07-53-775Z-source-svg-failure.zip",
  fixture: "fixtures/images/svg-strip-filtered-alpha.svg",
};
const terminalSha256 = "b66e7f73e9510fc707d5230750a2f007439067f6040e0152618dcd7973bcc3ef";
const componentSha256 = "8b9ff3fbd3e3cfdf728e153bb80f4df5707bf19d6f53bbc6816a74c7383c62c9";
const fixtureSha256 = "564e74d9e4abc8cc9f59b93d5db38f7d2e8a9fdcaf233c97bbf3f9dffe74290a";
const terminal = JSON.parse(await pinnedRead(paths.terminal, 8192, terminalSha256));
assert.equal(terminal.browserReceipt.path, paths.browser);
assert.equal(terminal.parentReceipt, paths.components);
assert.equal(terminal.retainedFailureTrace.path, paths.trace);

const [browserBytes, componentBytes, traceZip, fixtureBytes] = await Promise.all([
  pinnedRead(paths.browser, 1024 ** 2, terminal.browserReceipt.sha256, terminal.browserReceipt.bytes),
  pinnedRead(paths.components, 512 * 1024, componentSha256),
  pinnedRead(paths.trace, 2 * 1024 ** 2, terminal.retainedFailureTrace.sha256, terminal.retainedFailureTrace.bytes),
  pinnedRead(paths.fixture, 32768, fixtureSha256),
]);
const browser = JSON.parse(browserBytes), components = JSON.parse(componentBytes);
assert.deepEqual(components.browserReceipt, terminal.browserReceipt);
assert.equal(browser.status, "failed-private-svg-browser-qualification");

const acceptedTraceMembers = new Map([["trace.trace", 32768], ["trace.network", 256 * 1024]]);
const traceMembers = unzipSync(traceZip, { filter(entry) {
  const cap = acceptedTraceMembers.get(entry.name);
  if (!cap) return false;
  assert.ok(entry.originalSize > 0 && entry.originalSize <= cap);
  return true;
} });
assert.deepEqual(Object.keys(traceMembers).sort(), [...acceptedTraceMembers.keys()].sort());
const traceRows = name => Buffer.from(traceMembers[name]).toString("utf8").trimEnd().split("\n").map(line => JSON.parse(line));
const timing = replaySvgReferenceWindows({ trace: traceRows("trace.trace"), network: traceRows("trace.network"), report: browser });
assert.equal(timing.wholeTree.blankPrivateBytes, terminal.memory.blankPrivateBytes);
assert.equal(timing.wholeTree.peakPrivateBytes, terminal.memory.peakPrivateBytes);
assert.equal(timing.wholeTree.incrementalPrivateMiB, terminal.memory.incrementalPrivateMiB);
assert.equal(timing.wholeTree.passed, terminal.memory.passed);

const variants = svgAlphaComponentVariants(fixtureBytes);
const rows = components.diagnostic.results;
assert.equal(rows.length, variants.length);
const verdicts = rows.map((row, i) => {
  const variant = variants[i], result = terminal.components[i];
  assert.equal(row.component, variant.name);
  assert.equal(result.name, variant.name);
  assert.equal(row.sourcePin.sha256, variant.sha256);
  assert.equal(row.sourcePin.bytes, variant.bytes);
  assert.equal(row.spatialAlpha.mismatchedPixels, result.alphaMismatches);
  assert.equal(row.spatialAlpha.maximumAbsoluteError, result.maximumAlphaError);
  return { name: result.name, alphaMismatches: result.alphaMismatches, maximumAlphaError: result.maximumAlphaError };
});
const layout = roundedControlLayout(variants[0].source);
const rounded = rows[0].spatialAlpha;
assert.equal(rounded.comparedPixels, layout.width * layout.height);
const firstTile = layout.tiles[0], x = 8, y = 0;
const sample = rounded.worstPixels.find(pixel => pixel.x === firstTile.x + x && pixel.y === firstTile.y + y);
assert.ok(sample, "The retained first-tile corner witness must exist");
const alpha = compareRoundedAlphaHistogram(rounded, layout.tiles.length, layout.radius);

console.log(JSON.stringify({
  schemaVersion: 1,
  scope: "Offline clock alignment and analytic rounded-alpha falsification on one retained failing browser run",
  inputs: {
    terminal: { path: paths.terminal, sha256: terminalSha256 }, browser: terminal.browserReceipt,
    components: { path: paths.components, sha256: componentSha256 },
    trace: terminal.retainedFailureTrace, fixture: { path: paths.fixture, sha256: fixtureSha256 },
  },
  browser: terminal.browser,
  timing,
  geometry: {
    rectangleCount: layout.tiles.length, width: layout.width, height: layout.height, radius: layout.radius,
    cornerSample: { localX: x, localY: y, analyticAlpha: roundedCornerAnalyticAlpha(x, y, layout.radius),
      referenceAlpha: sample.referenceRgba[3], wasmAlpha: sample.outputRgba[3] },
    ...alpha,
    isExactReferenceReplacement: false,
  },
  componentVerdicts: verdicts,
  unchangedFullTreeAndAlphaFailure: true,
  browserStarted: false,
  next: "On a genuinely distinct next candidate, render the same hash-bound Canvas2D references in a separately owned same-Chromium process before measuring a fresh converter browser. Require that process to exit and clean its scratch, preserve the exact stable-blank and complete measured tree, and keep every fidelity assertion. Neither the timing nor the analytic corner model clears either gate.",
}, null, 2));
