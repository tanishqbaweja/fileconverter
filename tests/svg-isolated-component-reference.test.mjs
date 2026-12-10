import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { decodeSvgOracleChunk, svgOracleLimit } from "../scripts/lib/svg-isolated-component-reference.mjs";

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
