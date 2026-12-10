import assert from "node:assert/strict";

const MiB = 1024 ** 2;
const utc = timestamp => new Date(timestamp).toISOString();
function readClock(value) {
  const at = Date.parse(value);
  assert.ok(Number.isFinite(at), "Invalid native or wall clock");
  return at;
}

// Align the trace clock; never estimate from screenshots or invent native
// rows between bounded peak/last observations.
export function replaySvgReferenceWindows({ trace, network, report }) {
  const clocks = trace.filter(row => row.type === "context-options");
  assert.equal(clocks.length, 1, "Reference events must use one browser trace clock");
  const [clock] = clocks;
  assert.ok(Number.isFinite(clock?.wallTime) && Number.isFinite(clock.monotonicTime));
  const align = monotonic => clock.wallTime + monotonic - clock.monotonicTime;
  const opened = new Map(), windows = [];
  for (const row of trace) {
    if (row.type !== "event" || !["page", "pageClosed"].includes(row.method)) continue;
    assert.ok(Number.isFinite(row.time));
    const id = row.pageId ?? row.params?.pageId ?? row.params?.page?.guid;
    assert.match(id ?? "", /^page@[a-f0-9]+$/);
    if (row.method === "page") {
      assert.ok(!opened.has(id) && opened.size === 0, "Reference pages must not overlap");
      opened.set(id, align(row.time));
    } else {
      assert.ok(opened.has(id), "A recorded reference page must have an opening event");
      const first = opened.get(id), last = align(row.time);
      assert.ok(last >= first);
      windows.push({ first, last });
      opened.delete(id);
    }
  }
  assert.equal(opened.size, 0);
  const requests = network.flatMap(({ type, snapshot }) => {
    if (type !== "resource-snapshot") return [];
    if (new URL(snapshot.request.url).pathname !== "/engines/svg/resvg.wasm") return [];
    const at = readClock(snapshot.startedDateTime);
    assert.ok(Number.isFinite(snapshot._monotonicTime) && Math.abs(at - align(snapshot._monotonicTime)) <= 20,
      "Wall and monotonic request clocks disagree");
    return [at];
  });
  assert.equal(windows.length, 3);
  assert.equal(requests.length, windows.length);
  windows.forEach(({ first, last }, i) => {
    assert.ok(first < last && last < requests[i], "Wasm load must follow reference close");
    if (i) assert.ok(requests[i - 1] < first);
  });
  const columns = report.nativeMemory.rowColumns;
  assert.deepEqual(columns, ["sequence", "timestamp", "phase", "privateBytes", "rssBytes",
    "nativeElapsedMs", "sampleError", "processRows"]);
  assert.equal(report.blankBaseline.stable, true);
  const blank = report.blankBaseline.privateBytes;
  assert.ok(Number.isSafeInteger(blank) && blank > 0);
  assert.ok(readClock(report.blankBaseline.lastTimestamp) < windows[0].first);
  const compact = new Map();
  for (const bucket of report.nativeMemory.graphBuckets) for (const row of [bucket.peak, bucket.rssPeak, bucket.last]) {
    if (row?.[3] == null) continue;
    assert.equal(row.length, columns.length);
    assert.ok(Number.isSafeInteger(row[0]) && Number.isSafeInteger(row[3]) && row[3] >= 0);
    readClock(row[1]);
    if (compact.has(row[0])) assert.deepEqual(compact.get(row[0]), row);
    compact.set(row[0], row);
  }
  const observations = [...compact.values()].sort((a, b) => a[0] - b[0]);
  const summarize = row => row ? {
    sequence: row[0], at: row[1], privateBytes: row[3], incrementalPrivateMiB: (row[3] - blank) / MiB,
  } : null;
  const pickPeak = (first, last) => summarize(observations
    .filter(row => readClock(row[1]) >= first && readClock(row[1]) < last)
    .reduce((max, row) => max === null || row[3] > max[3] ? row : max, null));
  const peak = report.memory.peak;
  assert.ok(Number.isSafeInteger(peak.privateBytes) && peak.privateBytes >= blank);
  assert.ok(peak.processes.length > 0 && peak.processes.every(row => Number.isSafeInteger(row.privateBytes) && row.privateBytes >= 0));
  assert.equal(peak.processes.reduce((n, row) => n + row.privateBytes, 0), peak.privateBytes);
  assert.equal((peak.privateBytes - blank) / MiB, report.memory.incrementalPrivateMiB);
  const limitMiB = report.memory.limitMiB;
  assert.equal(limitMiB, 250);
  const peakAt = readClock(peak.timestamp);
  return {
    windows: windows.map(({ first, last }, i) => ({
      referenceOpenedAt: utc(first), referenceClosedAt: utc(last), wasmRequestAt: utc(requests[i]),
      beforeReference: summarize(observations.findLast(row => readClock(row[1]) < first)),
      whileReferenceOpen: pickPeak(first, last),
      afterReferenceBeforeWasm: pickPeak(last, requests[i]),
    })),
    wholeTree: {
      blankPrivateBytes: blank, peakTimestamp: peak.timestamp, peakPrivateBytes: peak.privateBytes,
      incrementalPrivateMiB: report.memory.incrementalPrivateMiB, limitMiB,
      passed: report.memory.incrementalPrivateMiB <= limitMiB,
      referenceOpenAtPeak: windows.some(({ first, last }) => peakAt >= first && peakAt < last),
      millisecondsAfterLastReferenceClosed: Math.round(peakAt - windows.at(-1).last),
      millisecondsAfterLastWasmRequest: Math.round(peakAt - requests.at(-1)),
    },
    sparseGraphObservationsOnly: true,
    causalAttributionProven: false,
    anyProcessOrAllocationExcludedFromPrimary: false,
  };
}

// Specific to the authenticated 960x540 no-filter ablation, not an SVG parser
// or proof of the geometry of any other document.
export function roundedControlLayout(source) {
  assert.match(source, /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="960" height="540" viewBox="0 0 960 540">/);
  assert.match(source, /<mask id="bounded-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="960" height="540" mask-type="alpha">\s*<rect x="0" y="0" width="960" height="540" fill="#ffffff"\/>\s*<ellipse cx="480" cy="270" rx="192" ry="135" fill="#ffffff" fill-opacity="0\.22"\/>\s*<\/mask>/);
  const group = source.match(/<g mask="url\(#bounded-mask\)"><g>\s*([\s\S]+?)\s*<\/g><\/g>\s*<\/svg>\s*$/);
  assert.ok(group, "Expected the unfiltered component, not a different scene");
  const tiles = group[1].split(/\r?\n/).map(line => {
    const item = line.match(/^<rect x="(\d+)" y="(\d+)" width="(5[678])" height="(5[678])" rx="10" fill="#[a-f0-9]{6}"\/>$/);
    assert.ok(item);
    const [x, y, w, h] = item.slice(1).map(Number);
    assert.ok(x + w <= 960 && y + h <= 540, "Every rounded tile must be inside the canvas");
    return { x, y, w, h };
  });
  assert.equal(tiles.length, 144);
  for (let i = 0; i < tiles.length; i++) for (let j = 0; j < i; j++) {
    const a = tiles[i], b = tiles[j];
    assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, "Rounded tiles must not overlap");
  }
  return { width: 960, height: 540, radius: 10, tiles };
}

// Diagnostic mathematical hypothesis only. The historic browser reference
// can rasterize with different antialiasing, so this is not an output oracle.
export function roundedCornerAnalyticAlpha(x, y, radius) {
  assert.ok(Number.isInteger(radius) && radius > 0 && radius <= 64);
  assert.ok([x, y].every(coordinate => Number.isInteger(coordinate) && coordinate >= 0 && coordinate < radius));
  const [u0, u1, v0, v1] = [radius - x - 1, radius - x, radius - y - 1, radius - y];
  const crossing = height => Math.sqrt(radius ** 2 - height ** 2);
  const clamp = u => Math.max(u0, Math.min(u1, u));
  const all = clamp(crossing(v1)), end = clamp(crossing(v0));
  const integral = u => (u * Math.sqrt(radius ** 2 - u ** 2) + radius ** 2 * Math.asin(u / radius)) / 2;
  const area = (all - u0) + integral(end) - integral(all) - v0 * (end - all);
  return Math.round(Math.max(0, Math.min(1, area)) * 255);
}

export function compareRoundedAlphaHistogram(spatial, rectangleCount, radius) {
  assert.ok(Number.isSafeInteger(rectangleCount) && rectangleCount > 0 && rectangleCount <= 1000);
  assert.ok(Number.isInteger(radius) && radius > 0 && radius <= 64);
  for (const values of [spatial.referenceHistogram, spatial.outputHistogram]) {
    assert.ok(Array.isArray(values) && values.length === 256);
    assert.ok(values.every(value => Number.isSafeInteger(value) && value >= 0));
    assert.equal(values.reduce((a, b) => a + b, 0), spatial.comparedPixels);
  }
  const theoretical = Array(256).fill(0);
  for (let y = 0; y < radius; y++) for (let x = 0; x < radius; x++) {
    theoretical[roundedCornerAnalyticAlpha(x, y, radius)] += rectangleCount * 4;
  }
  // Skip opaque/transparent background bins: only corner pixels and partial
  // alpha are predicted here; rectangle interiors and gaps are not counted.
  const bins = [];
  for (let alpha = 1; alpha < 255; alpha++) {
    const observedReference = spatial.referenceHistogram[alpha], observedWasm = spatial.outputHistogram[alpha];
    if (theoretical[alpha] || observedReference || observedWasm)
      bins.push({ alpha, analytic: theoretical[alpha], reference: observedReference, wasm: observedWasm });
  }
  const analysis = {
    bins,
    analyticPartialPixels: bins.reduce((n, row) => n + row.analytic, 0),
    referencePartialPixels: bins.reduce((n, row) => n + row.reference, 0),
    analyticMatchesReferencePartialHistogram: bins.every(row => row.analytic === row.reference),
  };
  assert.equal(analysis.referencePartialPixels, spatial.referencePartialPixels);
  return analysis;
}
