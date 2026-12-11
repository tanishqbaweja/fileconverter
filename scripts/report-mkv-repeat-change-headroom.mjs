import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { replayRepeatChangeHeadroom } from "./lib/mkv-repeat-change-headroom.mjs";

export const headroomReportPath = "evidence/2026-12-11-mkv-repeat-change-headroom.json";
const traces = [
  ["2026-11-22T07-49-47-193Z", "chrome", "f06bcbf41fecf4a45561df91a8510d160cd18d5fe69f6c75705232fa086badbe"],
  ["2026-12-08T00-21-23-811Z", "chrome", "c63c0f68095830d18b9fc9f891c4848a1c4d963197d6a9a7c05aaabd7206b6c4"],
  ["2026-12-10T06-22-54-926Z", "edge", "9e2e539059349905fe7454e90b24adfb5afe42e2993c64d7ed9ee4aad48fb6ee"],
  ["2026-12-10T21-22-11-971Z", "brave", "d823a256abc0ac3142a76d00b2cdcf642b7b0ce1ebc01add5dc81b57f214c001"],
];
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const repo = new URL("../", import.meta.url);
const read = file => readFile(new URL(file, repo));

export async function createHeadroomReport() {
  const result = { schemaVersion: 1, scope: "Offline planning: four failed normal-service production direct remux repeat traces, same exact 5.35 GB generated media; not a matched benchmark, fix, or qualification",
    acceptanceMetricChanged: false, archivedSamplesMutated: false, processesExcludedFromAcceptance: false, browserLaunched: false,
    rendererEnvelope: "Hypothetically remove all positive per-sample growth above the last recorded loaded-idle value only for exact-birth renderers present at that endpoint. Keep all unknowns, newly born renderers, services, and other components. Continue to use the original blank for the unchanged measured result. The envelope is not implementable savings and must never be used to pass a test.",
    uniformCutEnvelope: "Illustrative hypothetical constant cut equal to the reported Wasm allocation at failed-job stop. Not proof of allocation throughout the window or a claim that Wasm memory can be removed.",
    sourceBytes: 5347972392, sourceSha256: "5583bb8ed097334b08952765ef915c3e8062dd1290c561d4d62e58571389b9a7", traces: [] };
  for (const [stamp, browser, sha256] of traces) {
    const file = `evidence/${stamp}-mkv-hevc-header-core-production-static-scale-5gb-repeats.json`;
    const bytes = await read(file); assert.equal(sha(bytes), sha256);
    const receipt = JSON.parse(bytes);
    assert.equal(receipt.status, "failed-not-acceptance");
    assert.equal(receipt.browserId ?? "chrome", browser);
    assert.equal(receipt.browserServicesDisabled, false);
    assert.ok(receipt.productionDirectScaling && receipt.staticDelivery && receipt.largeScalingRepeats);
    assert.equal(receipt.peakLimitMiB, 250);
    assert.equal(receipt.fixture.bytes, result.sourceBytes);
    assert.equal(receipt.fixture.sha256, result.sourceSha256);
    assert.equal(receipt.arms.length, 1);
    const [arm] = receipt.arms;
    const archive = arm.archive;
    assert.match(archive.file, /^evidence\/[\dTZ-]+-mkv-hevc-header-core-production-static-scale-5gb-repeats-production-direct-session1-native\.json\.gz$/u);
    const packed = await read(archive.file);
    assert.equal(packed.length, archive.bytes); assert.equal(sha(packed), archive.sha256);
    const raw = gunzipSync(packed, { maxOutputLength: 24000000 }); assert.equal(sha(raw), archive.decodedSha256);
    const samples = JSON.parse(raw);
    const failedJob = arm.cases.at(-1);
    assert.notEqual(failedJob.state, "complete");
    const imaginedCutBytes = arm.preCleanupJob.metrics.wasmMemoryBytes;
    assert.equal(imaginedCutBytes, 24 * 1048576);
    const resultWindow = replayRepeatChangeHeadroom({ samples, window: failedJob.conversionWindow, originalBlankBytes: arm.blank.privateBytes,
      loadedAt: arm.loaded.lastTimestamp, capture: arm.observer.birthTypeCapture, imaginedCutBytes });
    assert.equal(resultWindow.recordedPeak.sequence, arm.memory.peak.sequence);
    assert.equal(resultWindow.recordedPeak.actualIncrementBytes / 1048576, arm.memory.incrementalPrivateMiB);
    assert.ok(resultWindow.recordedPeakOverLimitBytes > 0);
    result.traces.push({ browser, receipt: { file, sha256 }, archive, failedJob: arm.cases.length,
      window: failedJob.conversionWindow, ...resultWindow });
  }
  return result;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  assert.deepEqual(process.argv.slice(2), ["--write-new"]);
  await writeFile(new URL(headroomReportPath, repo), JSON.stringify(await createHeadroomReport(), null, 2) + "\n", { flag: "wx" });
  console.log(headroomReportPath);
}
