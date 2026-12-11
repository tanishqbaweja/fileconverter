// Matched production-worker microbenchmark. No browser, files, or disk output.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { performance } from "node:perf_hooks";
import { runXmlToNdjson } from "../workers/xml-conversion.ts";

const revision = "7d720dc566d18d00c2c90a2a235e73699cabd175";
const sourcePath = "workers/xml-conversion.ts";
const baselineSource = execFileSync("git", ["show", `${revision}:${sourcePath}`], { windowsHide: true, maxBuffer: 65536 });
const candidateSource = await readFile(new URL(`../${sourcePath}`, import.meta.url));
const hash = value => createHash("sha256").update(value).digest("hex");
assert.notEqual(hash(baselineSource), hash(candidateSource));
const js = stripTypeScriptTypes(baselineSource.toString("utf8"));
const old = (await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`)).runXmlToNdjson;

async function measure(run, file) {
  const output = createHash("sha256"), layout = createHash("sha256");
  const metrics = { inputBytes: 0, maxReadChunkBytes: 0 };
  const warnings = [], phases = [];
  let bytes = 0, writes = 0, peakPendingWrites = 0, pending = 0, maxWrite = 0;
  const start = performance.now();
  await run({ file, metrics, assertActive() {}, warn: w => warnings.push(w), progress: phase => phases.push(phase),
    async write(chunk) {
      peakPendingWrites = Math.max(peakPendingWrites, ++pending);
      assert.equal(pending, 1);
      assert.ok(chunk.length > 0 && chunk.length <= 262144);
      maxWrite = Math.max(maxWrite, chunk.length);
      output.update(chunk); layout.update(`${chunk.length}\n`);
      bytes += chunk.length; writes++;
      await new Promise(resolve => setImmediate(resolve));
      pending--;
    },
  });
  const elapsedMs = performance.now() - start;
  assert.equal(metrics.inputBytes, file.size);
  assert.equal(pending, 0);
  return { elapsedMs, proof: { outputSha256: output.digest("hex"), writeLengthsSha256: layout.digest("hex"), outputBytes: bytes,
    writes, maxWrite, peakPendingWrites, inputBytes: metrics.inputBytes, maxRead: metrics.maxReadChunkBytes,
    warningsSha256: hash(JSON.stringify(warnings)), progressSha256: hash(JSON.stringify(phases)) } };
}

const many = '<row code="sample &amp; α"><name>Example 😀</name><!--note--><?example data?><![CDATA[a<b]]><empty/></row>\n';
const workloads = [
  ["short-structured-events", `<?xml version="1.0" encoding="UTF-8"?><catalog>${many.repeat(18000)}</catalog>`],
  ["long-unicode-and-entities", `<samples><![CDATA[${"abcdef `😀 世界".repeat(48000)}]]>${"B &amp; 🧪 Straße\r\n".repeat(44000)}</samples>`],
];
const trials = 8, warmupPairs = 2;
const median = numbers => [...numbers].sort((a, b) => a - b).slice(trials / 2 - 1, trials / 2 + 1).reduce((sum, v) => sum + v, 0) / 2;
const rows = [];
for (const [name, text] of workloads) {
  const file = new File([text], `${name}.xml`);
  const { proof } = await measure(old, file);
  for (let i = 0; i < warmupPairs; i++) {
    assert.deepEqual((await measure(old, file)).proof, proof);
    assert.deepEqual((await measure(runXmlToNdjson, file)).proof, proof);
  }
  const elapsed = { baseline: [], candidate: [] };
  for (let i = 0; i < trials; i++) {
    for (const label of i % 2 ? ["candidate", "baseline"] : ["baseline", "candidate"]) {
      const result = await measure(label === "baseline" ? old : runXmlToNdjson, file);
      assert.deepEqual(result.proof, proof);
      elapsed[label].push(result.elapsedMs);
    }
  }
  rows.push({ name, inputSha256: hash(text), ...proof, elapsed,
    medianMs: { baseline: median(elapsed.baseline), candidate: median(elapsed.candidate) } });
}
const report = JSON.stringify({ scope: "matched Node production-worker microbenchmark, no browser/OS write, browser speed or memory acceptance not established",
  node: process.version, baselineHead: revision, baselineSourceSha256: hash(baselineSource), candidateSourceSha256: hash(candidateSource),
  warmupPairs, trialsPerArm: trials, order: "AB/BA alternating", rows }, null, 2);
assert.ok(process.argv.length === 2 || (process.argv.length === 3 && process.argv[2] === "--write-new"));
if (process.argv[2]) {
  const stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
  const file = `evidence/${stamp}-xml-token-batches-timing.json`;
  await writeFile(new URL(`../${file}`, import.meta.url), report + "\n", { flag: "wx" });
  console.log(file);
}
console.log(report);
