import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { svgAlphaComponentVariants } from "../scripts/lib/svg-alpha-component-variants.mjs";
import { compareRoundedAlphaHistogram, replaySvgReferenceWindows, roundedControlLayout, roundedCornerAnalyticAlpha } from "../scripts/lib/svg-reference-window.mjs";

const start = Date.parse("2026-10-29T12:00:00Z"), wall = ms => new Date(start + ms).toISOString();
function timingFixture() {
  const trace = [{ type: "context-options", wallTime: start, monotonicTime: 0 }], network = [];
  for (let i = 0; i < 3; i++) {
    const pageId = "page@abc" + i;
    trace.push({ type: "event", method: "page", pageId, time: 10 + 30 * i },
      { type: "event", method: "pageClosed", pageId, time: 20 + 30 * i });
    const at = 25 + 30 * i;
    network.push({ type: "resource-snapshot", snapshot: {
      request: { url: "http://127.0.0.1/engines/svg/resvg.wasm" }, startedDateTime: wall(at), _monotonicTime: at,
    } });
  }
  const blank = 256 * 1048576, peak = 520 * 1048576;
  const row = (i, ms, bytes) => [i, wall(ms), "conversion", bytes, bytes, 1, null, []];
  const report = {
    blankBaseline: { stable: true, privateBytes: blank, lastTimestamp: wall(2) },
    nativeMemory: {
      rowColumns: ["sequence", "timestamp", "phase", "privateBytes", "rssBytes", "nativeElapsedMs", "sampleError", "processRows"],
      graphBuckets: [{ peak: row(1, 12, blank + 3), last: row(2, 23, blank + 7) },
        { peak: row(3, 106, peak), last: row(4, 107, null) }],
    },
    memory: { peak: { timestamp: wall(106), privateBytes: peak, processes: [{ privateBytes: blank }, { privateBytes: peak - blank }] },
      incrementalPrivateMiB: 264, limitMiB: 250 },
  };
  return { trace, network, report };
}
test("reference timeline shows retained samples without attributing or subtracting the converter peak", () => {
  const result = replaySvgReferenceWindows(timingFixture());
  assert.equal(result.wholeTree.incrementalPrivateMiB, 264);
  assert.equal(result.wholeTree.passed, false);
  assert.equal(result.wholeTree.referenceOpenAtPeak, false);
  assert.equal(result.wholeTree.millisecondsAfterLastReferenceClosed, 26);
  assert.equal(result.windows[0].whileReferenceOpen.sequence, 1);
  assert.equal(result.windows[0].afterReferenceBeforeWasm.sequence, 2);
  assert.equal(result.windows[1].whileReferenceOpen, null);
  assert.equal(result.anyProcessOrAllocationExcludedFromPrimary, false);
  assert.equal(result.causalAttributionProven, false);
});
test("replay rejects mixed clocks, overlapping ownership windows and incomplete peak accounting", () => {
  for (const mutate of [
    input => { input.network[0].snapshot._monotonicTime += 30; },
    input => { input.trace.splice(2, 0, { type: "event", method: "page", pageId: "page@999", time: 15 }); },
    input => { input.report.memory.peak.processes.pop(); },
    input => { input.report.blankBaseline.stable = false; },
    input => { input.report.memory.limitMiB = 280; },
  ]) {
    const input = timingFixture();
    mutate(input);
    assert.throws(() => replaySvgReferenceWindows(input));
  }
});
test("the authenticated no-filter ablation contains 144 disjoint radius-10 tiles in an opaque mask", async () => {
  const source = await readFile(new URL("../fixtures/images/svg-strip-filtered-alpha.svg", import.meta.url));
  const [rounded, square] = svgAlphaComponentVariants(source);
  const layout = roundedControlLayout(rounded.source);
  assert.equal(layout.tiles.length, 144);
  assert.equal(layout.radius, 10);
  assert.throws(() => roundedControlLayout(square.source));
  assert.throws(() => roundedControlLayout(rounded.source.replace('<rect x="61" y="1"', '<rect x="20" y="1"')), /must not overlap/);
});
test("analytic circle coverage matches one witness but disagrees with the independent partial-alpha histogram", async () => {
  assert.equal(roundedCornerAnalyticAlpha(8, 0, 10), 225);
  assert.equal(roundedCornerAnalyticAlpha(0, 8, 10), 225);
  assert.equal(roundedCornerAnalyticAlpha(0, 0, 10), 0);
  assert.equal(roundedCornerAnalyticAlpha(3, 3, 10), 255);
  assert.throws(() => roundedCornerAnalyticAlpha(10, 0, 10));
  const { diagnostic } = JSON.parse(await readFile(new URL(
    "../evidence/2026-10-29T21-07-53-279Z-svg-blur-boundary-alpha-components-control.json", import.meta.url)));
  const rounded = diagnostic.results.find(row => row.component === "rounded-no-filter");
  const result = compareRoundedAlphaHistogram(rounded.spatialAlpha, 144, 10);
  assert.equal(result.analyticPartialPixels, 9792);
  assert.equal(result.referencePartialPixels, 8064);
  assert.equal(result.analyticMatchesReferencePartialHistogram, false);
  assert.deepEqual(result.bins.find(row => row.alpha === 225), { alpha: 225, analytic: 1152, reference: 2304, wasm: 0 });
});
