// Compile the original and candidate kernel in one host-only numeric test.
import "./lib/hidden-unit-subprocesses.mjs";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { access, lstat, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createOwnedRuntimeScratch } from "./lib/owned-runtime-scratch.mjs";
import { queryReliableProcessIdentity } from "./lib/reliable-owned-identity.mjs";
import { observeOwnedProcessExit } from "./lib/owned-process-exit-observation.mjs";
import { readPinnedBoxBlurPreimage, patchPinnedBlurBoundary } from "../images/resvg-source/blur-boundary-patch.mjs";
import { patchPinnedBlurStripes } from "../images/resvg-source/blur-stripe-patch.mjs";
import { sha } from "../images/resvg-source/source-pins.mjs";

assert.equal(process.platform, "win32"); assert.equal(process.argv.length, 2);
const root = path.resolve(import.meta.dirname, ".."), stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
const source = "images/resvg-source/blur-stripe-pass.rs", tests = "images/resvg-source/blur-stripe-kernel-tests.rs";
const report = { schemaVersion: 1, startedAt: new Date().toISOString(), status: "running", sourcePins: {}, commands: [], failures: [],
  scope: "Compiled synthetic RGBA arrays and matched host timings only; not an SVG converter, Wasm build or Chromium measurement",
  productionConversionTested: false, browserStarted: false, browserSpeedGainProven: false, publicPromotion: false };
let runtime, child;
const run = async (executable, args) => {
  const row = { executable, args, log: "", identity: null, exitCode: null, signal: null };
  report.commands.push(row);
  child = spawn(executable, args, { cwd: root, env: runtime.env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  const exited = new Promise((resolve, reject) => { child.once("error", reject); child.once("close", (code, signal) => {
    row.exitCode = code; row.signal = signal; resolve();
  }); });
  for (const pipe of [child.stdout, child.stderr]) pipe.on("data", data => { row.log = (row.log + data.toString()).slice(-32768); });
  try { if (child.pid) row.identity = await queryReliableProcessIdentity(child.pid); }
  finally { await exited; }
  if (row.identity) {
    row.cleanup = await observeOwnedProcessExit(row.identity); assert.equal(row.cleanup.status, "owned-identity-absent");
  } else row.cleanup = { status: "launch-exit-observed-before-birth-query-no-process-killed" };
  assert.equal(row.signal, null); assert.equal(row.exitCode, 0, row.log);
  return row.log;
};
try {
  report.executedHead = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, windowsHide: true, encoding: "utf8", timeout: 10000 }).trim();
  const compiler = process.env.WITHIN_RUSTC_EXECUTABLE;
  assert.ok(compiler && path.isAbsolute(compiler), "Specify the installed full rustc path");
  assert.equal(path.basename(compiler), "rustc.exe"); assert.ok((await lstat(compiler)).isFile());
  for (const file of [source, tests, "scripts/test-svg-blur-stripe-kernel.mjs", "images/resvg-source/blur-stripe-patch.mjs",
    "images/resvg-source/blur-boundary-entry.rs", "images/resvg-source/blur-boundary-patch.mjs", "fixtures/source/resvg-box-blur-3495d870-preimage.json"])
    report.sourcePins[file] = sha(await readFile(path.join(root, file)));
  const baseline = patchPinnedBlurBoundary(await readPinnedBoxBlurPreimage(), await readFile(path.join(root, "images/resvg-source/blur-boundary-entry.rs")));
  const candidate = patchPinnedBlurStripes(baseline.bytes, await readFile(path.join(root, source)));
  report.patch = candidate.proof;
  runtime = await createOwnedRuntimeScratch("svg-blur-stripe-kernel-");
  await writeFile(path.join(runtime.directory, "padded-baseline.rs"), baseline.bytes, { flag: "wx" });
  await writeFile(path.join(runtime.directory, "padded-stripe.rs"), candidate.bytes, { flag: "wx" });
  const main = path.join(runtime.directory, "kernel-tests.rs"), binary = path.join(runtime.directory, "stripe-tests.exe");
  await writeFile(main, await readFile(path.join(root, tests)), { flag: "wx" });
  report.compilerVersion = (await run(compiler, ["--version", "--verbose"])).trim();
  await run(compiler, ["--edition=2021", "--test", main, "-O", "-o", binary]);
  const output = await run(binary, ["--test-threads=1", "--nocapture"]);
  assert.match(output, /5 passed; 0 failed; 0 ignored/);
  assert.match(output, /exact-rgba-cases=4032/);
  assert.match(output, /workspace-bytes baseline=6473376 candidate=3304784 saved=3168592/);
  report.numericComparisons = 4032;
  report.viewportWorkspace = { width: 3000, height: 224, sigma: 6, baselineBytes: 6473376, candidateBytes: 3304784,
    savedBytes: 3168592, scope: "explicit temporary payload only; not peak process or Wasm memory" };
  const samples = [...output.matchAll(/host-only pair=(\d+) candidate=(true|false) us=(\d+)/g)].map(([, pair, candidate, us]) =>
    ({ pair: Number(pair), candidate: candidate === "true", us: Number(us) }));
  assert.equal(samples.length, 12);
  for (let pair = 0; pair < 6; pair++) {
    assert.deepEqual(samples.filter(row => row.pair === pair).map(row => row.candidate), pair % 2 ? [true, false] : [false, true]);
  }
  const median = kind => {
    const sorted = samples.filter(row => row.candidate === kind).map(row => row.us).sort((a, b) => a - b);
    return (sorted[2] + sorted[3]) / 2;
  };
  report.hostBenchmark = { samples, baselineMedianUs: median(false), stripeMedianUs: median(true), browserMetric: false };
  report.status = "passed-compiled-stripe-byte-equivalence-not-browser-acceptance";
} catch (error) { report.status = "failed-stripe-kernel-check"; report.failures.push(String(error.stack ?? error).slice(0, 4096)); process.exitCode = 1; }
finally {
  try {
    assert.ok(!child?.pid || child.exitCode !== null || child.signalCode !== null, "Do not remove live command scratch");
    if (runtime) { await runtime.close(); await assert.rejects(access(runtime.directory), { code: "ENOENT" }); }
    report.ownedRuntimeRemoved = Boolean(runtime);
    for (const [file, digest] of Object.entries(report.sourcePins)) assert.equal(sha(await readFile(path.join(root, file))), digest);
  } catch (error) { report.status = "failed-stripe-kernel-check"; report.failures.push("Cleanup/source verification: " + error); process.exitCode = 1; }
  report.finishedAt = new Date().toISOString();
  const file = `evidence/${stamp}-svg-blur-stripe-kernel.json`;
  await writeFile(path.join(root, file), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ file, status: report.status, comparisons: report.numericComparisons, timings: report.hostBenchmark, failures: report.failures }));
}
