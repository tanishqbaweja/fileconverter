// Matched production-browser record benchmarks. No user input or external server.
import "./lib/hidden-unit-subprocesses.mjs";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { runScenarioInOwnedChrome } from "./lib/check-source-panel-in-owned-chrome.mjs";
import { inspectStressHostMemory } from "./lib/host-memory-preflight.mjs";
import { createOwnedRuntimeScratch } from "./lib/owned-runtime-scratch.mjs";

const root = path.resolve(import.meta.dirname, ".."), assets = path.join(root, "dist/client/assets");
const mode = process.argv[2];
assert.ok(process.argv.length === 2 || (process.argv.length === 3 && ["--json-reframing", "--json-table", "--json-table-from-lexical", "--json-table-spans", "--xml-token-batches"].includes(mode)),
  "Use no arguments or one supported benchmark mode");
const xmlBatches = mode === "--xml-token-batches";
const fromLexical = mode === "--json-table-from-lexical";
const [baselineCommit, baselineSha, fixtureCount, oracle] = xmlBatches
  ? ["7d720dc566d18d00c2c90a2a235e73699cabd175", "b28d99a4ea255327443424f31494509df83c1be03f99731f28b9b5ce2fd48b86", 3, "Python stdlib XML parse and independently authored NDJSON events"]
  : mode === "--json-table-spans"
  ? [null, "b348d7c929887c81e314aa0b2e8bdeb9721c3ba5b24fc22f5ec7b096e726a2ac", 7, "Python JSON/CSV plus exact source lexemes"]
  : mode === "--json-table" || fromLexical
  ? [fromLexical ? null : "5066fe3adc3a0e645ced2bd2c696fd4235788470", fromLexical
    ? "486ce863f0a1246dadfe4b02f96ec6656f712f075314ebdec34d9c5105c51e75"
    : "e751faeb432e101da9abbe70393cae21b68dd2de1fbd520c2cbe3622d948042a", 10, "Python JSON and stdlib csv with exact numeric text"]
  : mode === "--json-reframing"
    ? ["2144de0d489c747a1ba815f53b0872067230a983", "1823e3c892941b470e1283aabace3bf12a3662209c52ef281f30a5b7af8b74e4", 6, "Python JSON/Decimal plus exact source lexemes"]
    : ["1394e6c4b78b25baa7e22b60e6eeca8509c92949", "b54570e32c2ce535b8bd5a19ce22ff2a904fa39fd65991af39949addffd64d73", 2, "Python stdlib csv"];
const command = promisify(execFile);
async function worker() {
  const files = (await readdir(assets)).filter(name => /^conversion\.worker-[A-Za-z0-9_-]+\.js$/.test(name));
  assert.equal(files.length, 1, "Expected one built conversion worker");
  return path.join(assets, files[0]);
}
const sha = async file => createHash("sha256").update(await readFile(file)).digest("hex");
if (process.platform === "win32") assert.ok((await inspectStressHostMemory()).safeToStart, "Insufficient host memory");
const source = await realpath(process.env.WITHIN_DELIMITED_BASELINE_WORKER ?? await worker());
const relative = path.relative(root, source);
assert.ok(relative && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
assert.equal(await sha(source), baselineSha, "Before building the candidate, stage the pinned baseline build or point to its worker inside this repository");
const runtime = await createOwnedRuntimeScratch("delimited-speed-");
const stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
let receipt, failure;
try {
  const baseline = path.join(runtime.directory, "baseline.worker.js");
  await copyFile(source, baseline);
  const run = (exe, args, timeout) => command(exe, args, { cwd: root,
    env: { ...runtime.env, WITHIN_LOCAL_SVG_QUALIFICATION: "0" }, windowsHide: true, timeout, maxBuffer: 256 * 1024 });
  const configuredPython = process.env.WITHIN_DELIMITED_PYTHON;
  const python = configuredPython ?? (process.platform === "win32" ? "py" : "python3");
  const flags = !configuredPython && process.platform === "win32" ? ["-3"] : [];
  const { stdout } = await run(python, [...flags, "-I", "-B", path.join(import.meta.dirname, xmlBatches ? "lib/xml-benchmark-fixtures.py" : "lib/delimited-benchmark-fixture.py"), runtime.directory,
    ...(mode && !xmlBatches ? [fromLexical ? "--json-table" : mode] : [])], 30000);
  const corpus = JSON.parse(stdout);
  assert.equal(corpus.length, fixtureCount);
  assert.ok(corpus.every(test => test.inputBytes <= 24 * 1024 * 1024 && (test.expectedError || test.outputBytes <= 24 * 1024 * 1024)));
  await run(process.execPath, ["scripts/run-vinext.mjs", "build"], 90000);
  const candidate = await worker(), candidateSha = await sha(candidate);
  assert.notEqual(candidateSha, baselineSha);
  const result = await runScenarioInOwnedChrome({ root, runtime, testMode: true,
    scenarioCode: `async page => (${exercise})(page, ${JSON.stringify({ baseline, candidate: path.basename(candidate), corpus, xmlBatches })})` });
  const raw = result.match(/DELIMITED_BENCHMARK_RESULT\s+(\[[^\r\n]+\])/u)?.[1];
  assert.ok(raw, result);
  const timings = JSON.parse(raw.startsWith('[{\\"') ? JSON.parse(`"${raw}"`) : raw);
  assert.equal(timings.length, corpus.length);
  const median = values => values.toSorted((a, b) => a - b)[1];
  const cases = [], correctnessChecks = [];
  for (const [index, { name: fixtureName, profileId, rows, columns, inputBytes, inputSha256, correctnessOnly,
    outputBytes, outputSha256, chunkSha256, expectedError }] of corpus.entries()) {
    const { name, baseline, candidate, maximumRead, maximumWrite, peakPending, observedError, verifiedChunks } = timings[index];
    assert.equal(name, fixtureName);
    if (correctnessOnly) {
      if (expectedError) assert.ok(observedError?.message.includes(expectedError) && observedError.partialOutputBytes >= 262144);
      else assert.equal(verifiedChunks, chunkSha256.length);
      correctnessChecks.push({ name, profileId, inputBytes, inputSha256, outputBytes, outputSha256, observedError, verifiedChunks });
      continue;
    }
    assert.ok([baseline, candidate].every(times => times.length === 3 && times.every(ms => ms > 0)));
    const medianBeforeMs = median(baseline), medianAfterMs = median(candidate);
    cases.push({ name, profileId: profileId ?? "csv-to-tsv", rows, columns, inputBytes, inputSha256, outputBytes, outputSha256,
      verifiedChunksPerOutput: chunkSha256.length, baseline, candidate, medianBeforeMs, medianAfterMs,
      speedup: medianBeforeMs / medianAfterMs, maximumRead, maximumWrite, peakPending });
  }
  const baselineDescription = fromLexical ? "Exact lexical projection without compact identity probe"
    : mode === "--json-table-spans" ? "Exact compact projection with per-character JSON array framing" : null;
  receipt = { baselineCommit, ...(baselineDescription ? { baselineDescription } : {}),
    baselineSha, candidateSha, cases, headless: true, measuredPairsPerFixture: 3,
    ...(correctnessChecks.length ? { correctnessChecks } : {}), warmupPairsPerFixture: 1, destination: "owned OPFS test destination",
    oracle: `${oracle}, indexed SHA-256 per 256 KiB`,
    fullTreeMeasured: false, releaseQualification: false,
    ...(xmlBatches ? { executedHead: (await run("git", ["rev-parse", "HEAD"], 10000)).stdout.trim(),
      sourcePins: Object.fromEntries(await Promise.all(["workers/xml-conversion.ts", "scripts/benchmark-delimited-parsing.mjs", "scripts/lib/xml-benchmark-fixtures.py"]
        .map(async file => [file, await sha(path.join(root, file))]))) } : {}) };
} catch (error) {
  if (!xmlBatches) throw error;
  failure = String(error?.stack ?? error).slice(0, 4096);
} finally {
  try { await runtime.close(); }
  catch (error) { if (!xmlBatches) throw error; failure = `${failure ?? ""}\nOwned cleanup: ${error}`.slice(0, 4096); }
}
if (xmlBatches) {
  const file = `evidence/${stamp}-xml-token-batches-browser.json`;
  const report = failure ? { status: "failed-not-acceptance", failure, baselineCommit, baselineSha, fullTreeMeasured: false, releaseQualification: false } :
    { status: "passed-matched-browser-timing-not-memory-acceptance", ...receipt, ownedScratchRemoved: true };
  await writeFile(path.join(root, file), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.log(file);
  if (failure) process.exitCode = 1;
  console.log(JSON.stringify(report));
} else console.log(JSON.stringify({ ...receipt, ownedScratchRemoved: true }));

async function exercise(page, { baseline, candidate, corpus, xmlBatches }) {
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const rows = [];
  let variant = "candidate", served = 0;
  let forbidden = 0;
  if (xmlBatches) {
    const origin = new URL(page.url()).origin;
    await page.context().route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin || !["GET", "HEAD"].includes(request.method()) || request.postData() !== null) {
        forbidden++;
        return route.abort();
      }
      return route.continue();
    });
  }
  const hasOwnedOutput = () => page.evaluate(async () => {
    for await (const name of (await navigator.storage.getDirectory()).keys()) if (name.startsWith("within-test-")) return true;
    return false;
  });
  await page.context().route(`**/assets/${candidate}`, async route => {
    const selected = variant;
    if (selected === "baseline") {
      const response = await route.fetch({ maxRedirects: 0 });
      check(response.ok(), `Worker request ${response.status()}`);
      const headers = response.headers();
      delete headers["content-length"]; delete headers["content-encoding"]; delete headers.etag;
      await route.fulfill({ status: 200, headers, path: baseline });
    } else await route.continue();
    served += 1;
  });
  for (const fixture of corpus) {
    const timings = { name: fixture.name, baseline: [], candidate: [], maximumRead: 0, maximumWrite: 0, peakPending: 0 };
    const profileId = fixture.profileId ?? "csv-to-tsv";
    for (let pair = 0; pair <= (fixture.correctnessOnly ? 0 : 3); pair++) {
      for (const selected of fixture.correctnessOnly ? ["candidate"] : pair % 2 ? ["candidate", "baseline"] : ["baseline", "candidate"]) {
        variant = selected;
        const before = served;
        await page.reload();
        await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready", null, { timeout: 10000 });
        check(served > before, `Worker byte selection was not observed: ${selected}`);
        await page.getByTestId("file-input").setInputFiles(fixture.input);
        await page.getByTestId("format-select").selectOption(profileId);
        await page.getByTestId("convert-button").click();
        await page.waitForFunction(() => ["complete", "error"].includes(window.__WITHIN_TEST__.getState().jobState), null, { timeout: 30000 });
        const state = await page.evaluate(() => window.__WITHIN_TEST__.getState());
        if (fixture.expectedError) {
          check(state.jobState === "error" && state.error.includes(fixture.expectedError) && !state.opfsName &&
            state.metrics.outputBytes >= 262144, JSON.stringify(state));
          await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready", null, { timeout: 10000 });
          check(!(await hasOwnedOutput()), "Malformed input left an owned output behind");
          timings.observedError = { message: state.error, partialOutputBytes: state.metrics.outputBytes, leftovers: 0 };
          continue;
        }
        check(state.jobState === "complete" && state.opfsName?.startsWith(`within-test-${profileId}-`), JSON.stringify(state));
        const proof = await page.evaluate(async ({ name, outputBytes }) => {
          const root = await navigator.storage.getDirectory();
          try {
            const file = await (await root.getFileHandle(name)).getFile();
            if (file.size !== outputBytes) throw new Error(`Wrong output byte count: ${file.size}`);
            const chunks = [];
            for (let offset = 0; offset < file.size; offset += 262144) {
              const bytes = await file.slice(offset, offset + 262144).arrayBuffer();
              const digest = await crypto.subtle.digest("SHA-256", bytes);
              chunks.push(Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join(""));
            }
            return chunks;
          } finally { await root.removeEntry(name); }
        }, { name: state.opfsName, outputBytes: fixture.outputBytes });
        check(JSON.stringify(proof) === JSON.stringify(fixture.chunkSha256), "Output differs from the independent record oracle");
        check(!(await hasOwnedOutput()), "Owned output left behind");
        if (fixture.correctnessOnly) timings.verifiedChunks = proof.length;
        const m = state.metrics;
        check(m.inputBytes === fixture.inputBytes && m.outputBytes === fixture.outputBytes &&
          m.maxReadChunkBytes <= 262144 && m.maxWriteChunkBytes <= 262144 && m.peakQueuedBytes <= 262144 &&
          m.peakPendingOperations <= 1 && m.queuedBytes === 0 && m.pendingOperations === 0, JSON.stringify(m));
        if (pair) timings[selected].push(m.elapsedMs);
        timings.maximumRead = Math.max(timings.maximumRead, m.maxReadChunkBytes);
        timings.maximumWrite = Math.max(timings.maximumWrite, m.maxWriteChunkBytes);
        timings.peakPending = Math.max(timings.peakPending, m.peakPendingOperations);
      }
    }
    rows.push(timings);
  }
  check(forbidden === 0, "Unexpected request during XML comparison");
  return "DELIMITED_BENCHMARK_RESULT " + JSON.stringify(rows);
}
