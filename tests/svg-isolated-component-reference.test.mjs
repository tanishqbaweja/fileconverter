import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { decodeSvgOracleChunk, svgOracleLimit } from "../scripts/lib/svg-isolated-component-reference.mjs";
import { readArchivedGitSource } from "./helpers/archived-git-source.mjs";

test("reference transfer rejects oversized chunks, oversized cumulative data and non-canonical input", () => {
  const full = Buffer.alloc(svgOracleLimit.maximumChunkBytes, 199);
  assert.deepEqual(decodeSvgOracleChunk(full.toString("base64"), svgOracleLimit.maximumPngBytes - full.length), full);
  assert.throws(() => decodeSvgOracleChunk(full.toString("base64"), svgOracleLimit.maximumPngBytes - full.length + 1), /total cap/);
  assert.throws(() => decodeSvgOracleChunk(Buffer.alloc(full.length + 1).toString("base64"), 0));
  for (const noncanonical of ["", "AQ", "AQ==\n", "-Q==", "===="]) assert.throws(() => decodeSvgOracleChunk(noncanonical, 0));
  assert.throws(() => decodeSvgOracleChunk("AQ==", -1));
});

test("only exact pinned fixtures enter the same Canvas2D reference path and teardown precedes use of the PNGs", async () => {
  const [reference, isolated] = await Promise.all(["svg-small-fidelity-test.txt", "svg-isolated-component-reference.mjs"].map(name =>
    readFile(new URL(`../scripts/lib/${name}`, import.meta.url), "utf8")));
  for (const expression of [/new Image\(\)/, /await image\.decode\(\)/, /canvas\.width\s*=\s*960/, /canvas\.height\s*=\s*540/,
    /\.drawImage\(image,\s*0,\s*0,\s*960,\s*540\)/, /getContext\("2d"\)/, /"image\/png"/, /524288/, /65536/]) {
    assert.match(reference, expression); assert.match(isolated, expression);
  }
  assert.ok(isolated.indexOf("svgAlphaComponentVariants(sourceBytes)") < isolated.indexOf("spawn(browserPin.launcher.path"));
  assert.ok(isolated.indexOf('assert.equal(cleanup.status, "owned-observed-pids-absent")') < isolated.indexOf("await runtime.close()"));
  assert.ok(isolated.indexOf("await runtime.close()") < isolated.indexOf("await consume(files,"));
  assert.doesNotMatch(isolated, /--disable-features|--disable-gpu|--no-sandbox/);
});

test("two real isolated oracle roots reproduce the old reference pixels without replacing the failed conversion", async () => {
  const file = "../evidence/2026-12-10T20-49-57-487Z-svg-isolated-references.json";
  const bytes = await readFile(new URL(file, import.meta.url)), r = JSON.parse(bytes);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), "a98af718c98054265853f440c1dfd53d977af675a33f32606f26b2280937977e");
  assert.equal(r.status, "passed-isolated-svg-oracle-repeatability-not-conversion-acceptance");
  assert.equal(r.executedHead, "4c6be13d75c3550fa76480749a7a9d5e5cbea9e5");
  for (const [source, pin] of Object.entries(r.sourcePins)) readArchivedGitSource(r.executedHead, source, pin);
  assert.equal(r.launchedConverterBrowser, false);
  assert.equal(r.previousFailuresChanged, false);
  assert.equal(r.referenceRendererMemoryDeducted, false);
  assert.equal(r.exactReferenceRepeatability, true);
  assert.equal(r.runs.length, 2);
  const [first, second] = r.runs;
  assert.notDeepEqual(first.cleanup.identity, second.cleanup.identity);
  assert.ok(Date.parse(first.teardownCompletedAt) <= Date.parse(second.startedAt));
  assert.deepEqual(first.values, second.values);
  assert.deepEqual(first.values.map(x => x.partialPixels), [8064, 0, 48598]);
  assert.ok(first.values.every(x => x.historicPngSha256Matches && x.historicAlphaHistogramMatches));
  for (const row of r.runs) {
    assert.equal(row.blockedRequests, 0);
    assert.ok(row.profileRemovedBeforeConsumer && row.observedBrowserTreeAbsentBeforeConsumer && row.temporaryReferencesRemoved);
    assert.equal(row.cleanup.status, "owned-observed-pids-absent");
    assert.equal(row.cleanup.rootKillAttempted, false);
    assert.deepEqual(row.cleanup.observations.at(-1).current, []);
  }
});
