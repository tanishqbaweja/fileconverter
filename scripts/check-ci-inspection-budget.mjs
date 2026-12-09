// Reproduce the changed CI assertions without converting or selecting user media.
import "./lib/hidden-unit-subprocesses.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { openAsBlob } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { inspectMediaSource } from "../lib/media-source-inspection.ts";
import { checkSourcePanelInOwnedChrome } from "./lib/check-source-panel-in-owned-chrome.mjs";
import { createOwnedRuntimeScratch } from "./lib/owned-runtime-scratch.mjs";

const root = path.resolve(import.meta.dirname, "..");
const assets = path.join(root, "dist/client/assets");
const workers = (await readdir(assets)).filter(name => /^conversion\.worker-[A-Za-z0-9_-]+\.js$/.test(name));
assert.equal(workers.length, 1, "Build the default production client first");
const workerSha256 = createHash("sha256").update(await readFile(path.join(assets, workers[0]))).digest("hex");
const cases = [
  ["mov", "quicktime-source.mov", 1844, 65536],
  ["3gp", "mobile-video-source.3gp", 1842, 65536],
  ["webm", "webm-source.webm", 4096, 65536],
  ["flv", "flash-video-source.flv", 65536, 65536],
  ["mpeg-ts", "transport-source.mpegts", 131072, 131072],
  ["avi", "legacy-video-source.avi", 394, 262144],
  ["ogv", "theora-video-source.ogv", 133120, 133120],
];
const browserCases = [], observations = [];
for (const [format, name, expected, cap] of cases) {
  const relative = `fixtures/media/${name}`;
  const input = path.join(root, relative), file = await openAsBlob(input);
  const slice = file.slice.bind(file), reads = [];
  file.slice = (...args) => { const part = slice(...args); reads.push(part.size); return part; };
  const inspected = await inspectMediaSource(file, format);
  const actual = reads.reduce((total, read) => total + read, 0);
  assert.deepEqual([actual, inspected.inspectedBytes, inspected.maximumInspectionBytes], [expected, expected, cap]);
  assert.ok(actual > 0 && actual <= cap && actual < file.size);
  const countText = `${actual.toLocaleString("en-US")} bytes (max ${cap.toLocaleString("en-US")})`;
  browserCases.push({ input, includes: [countText] });
  observations.push({ format, relative, sourceBytes: file.size, inspectedBytes: actual, capBytes: cap,
    maximumSliceBytes: Math.max(...reads), sliceCount: reads.length });
}
const runtime = await createOwnedRuntimeScratch("ci-inspection-budget-");
try {
  await checkSourcePanelInOwnedChrome({ root, runtime, cases: browserCases });
} finally { await runtime.close(); }
console.log(JSON.stringify({ workerSha256, observations, browserHeadless: true, protectedOriginalSelected: false,
  conversions: 0, ownedScratchRemoved: true, scope: "focused-real-fixture-source-inspection-not-a-full-privacy-suite" }));
