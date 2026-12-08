// Headless CLI-only production-browser control. No engine files are modified.
import "./lib/hidden-unit-subprocesses.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { inspectStressHostMemory } from "./lib/host-memory-preflight.mjs";
import { createOwnedRuntimeScratch, finishOwnedCleanup } from "./lib/owned-runtime-scratch.mjs";
import { startOwnedProductionTestServer } from "./lib/owned-production-test-server.mjs";

const root = path.resolve(import.meta.dirname, "..");
const wrapper = process.env.WITHIN_PLAYWRIGHT_WRAPPER;
assert.ok(wrapper && path.isAbsolute(wrapper), "Set WITHIN_PLAYWRIGHT_WRAPPER to the absolute Playwright CLI wrapper path");
if (process.platform === "win32") assert.ok((await inspectStressHostMemory()).safeToStart, "Insufficient host memory");
const runtime = await createOwnedRuntimeScratch("compression-recovery-cli-");
const session = path.basename(runtime.directory);
const bash = process.env.WITHIN_PLAYWRIGHT_BASH ?? "bash";
const preload = pathToFileURL(path.join(import.meta.dirname, "lib/hidden-unit-subprocesses.mjs")).href;
const env = { ...runtime.env, MSYS2_ARG_CONV_EXCL: "*", XDG_CACHE_HOME: path.join(runtime.directory, "cache"),
  npm_config_cache: path.join(runtime.directory, "npm-cache"), npm_config_fetch_retries: "0",
  NODE_OPTIONS: [process.env.NODE_OPTIONS, `--import=${preload}`].filter(Boolean).join(" ") };
let server, opened = false;

async function cli(...args) {
  const child = spawn(bash, [wrapper.replaceAll("\\", "/"), "--session", session, ...args],
    { env, cwd: runtime.directory, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", data => { output = (output + data).slice(-16000); });
  const [code] = await once(child, "close");
  assert.equal(code, 0, output);
  return output;
}

try {
  const portProbe = createServer();
  portProbe.listen(0, "127.0.0.1");
  await once(portProbe, "listening");
  const { port } = portProbe.address();
  await new Promise((resolve, reject) => portProbe.close(error => error ? reject(error) : resolve()));
  server = await startOwnedProductionTestServer({ root, directory: runtime.directory, env: runtime.env, port });
  const fixtureRoot = path.join(root, "fixtures/compression");
  const scenario = path.join(runtime.directory, "scenario.js");
  await writeFile(scenario, `async page => (${exercise})(page, ${JSON.stringify(fixtureRoot)})`);
  opened = true;
  await cli("open", `${server.baseURL}/?test=1`, "--browser=chrome", "--persistent",
    `--profile=${path.join(runtime.directory, "profile")}`, "--idle-timeout=60000");
  // The initial CLI open captures the page snapshot; use stable app test IDs
  // in this scripted assertion sequence, including browser-only OPFS checks.
  const result = await cli("run-code", `--filename=${scenario}`);
  const receipt = result.match(/COMPRESSION_RECOVERY_RESULT\s+(\{[^\r\n]+\})/u)?.[1];
  assert.ok(receipt, result);
  const decoded = receipt.startsWith('{\\"') ? JSON.parse(`"${receipt}"`) : receipt;
  console.log(JSON.stringify(JSON.parse(decoded)));
} finally {
  await finishOwnedCleanup([
    async () => { if (opened) await cli("close"); },
    async () => { await server?.close(); },
  ]).finally(() => runtime.close());
}

async function exercise(page, fixtureRoot) {
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const summary = [];
  const state = () => page.evaluate(() => window.__WITHIN_TEST__.getState());
  const entries = () => page.evaluate(async () => {
    const result = [];
    for await (const name of (await navigator.storage.getDirectory()).keys()) {
      if (name.startsWith("within-test-")) result.push(name);
    }
    return result;
  });
  async function convert(fixture, profile) {
    await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready");
    await page.getByTestId("file-input").setInputFiles(`${fixtureRoot}/${fixture}`);
    await page.getByTestId("format-select").selectOption(profile);
    await page.getByTestId("convert-button").click();
    await page.waitForFunction(() => ["complete", "error"].includes(window.__WITHIN_TEST__.getState().jobState));
    const result = await state();
    check(result.metrics?.queuedBytes === 0 && result.metrics?.pendingOperations === 0, "Terminal I/O did not drain");
    return result;
  }
  async function failure(fixture, profile, message, wasmBytes) {
    const result = await convert(fixture, profile);
    check(result.jobState === "error" && message.test(result.error ?? ""), JSON.stringify(result));
    check(result.opfsName === null, "Failure published an output");
    await page.waitForFunction(() => window.__WITHIN_TEST__.getState().workerStatus === "ready");
    check((await entries()).length === 0, "Failed output was not removed");
    check(result.metrics.wasmMemoryBytes === wasmBytes, "Unexpected heap size on failure");
    summary.push({ profile, error: result.error, wasmBytes, outputBytes: result.metrics.outputBytes, outputEntries: 0 });
  }
  async function recover(fixture, profile) {
    const result = await convert(fixture, profile);
    check(result.jobState === "complete" && result.opfsName, JSON.stringify(result));
    const output = await page.evaluate(async name => {
      const root = await navigator.storage.getDirectory();
      try {
        const file = await (await root.getFileHandle(name)).getFile();
        if (file.size !== 122) throw new Error(`Unexpected recovery output size: ${file.size}`);
        const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
        return { bytes: file.size, sha256: Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("") };
      } finally { await root.removeEntry(name); }
    }, result.opfsName);
    check(output.sha256 === "e99f76401672fe6f4baf1ff4bd1b155da0d65d03669ff93ad2c95b5e10883f21", "Wrong recovered bytes");
    check((await entries()).length === 0, "Recovery output was not removed");
    summary.push({ profile, ...output, outputEntries: 0 });
  }

  await failure("memory-limit.xz", "xz-decompress", /decoder memory limit/i, 48 * 1024 * 1024);
  await recover("sample.txt.xz", "xz-decompress");

  const bzip2 = "**/engines/bzip2/within-bzip2.mjs";
  let interceptions = 0;
  const intercept = async route => {
    interceptions++;
    const response = await route.fetch();
    const body = await response.text(), original = "export default createWithinBzip2Module;";
    check(body.includes(original), "Unexpected pinned BZIP2 loader");
    await route.fulfill({ response, body: body.replace(original, `export default async options => {
      const codec = await createWithinBzip2Module(options), allocate = codec._malloc;
      let count = 0;
      codec._malloc = size => allocate(++count === 2 ? codec.HEAPU8.byteLength : size);
      return codec;
    };`) });
  };
  await page.context().route(bzip2, intercept);
  try { await failure("sample.txt.bz2", "bzip2-decompress", /Aborted\(OOM\)/, 8 * 1024 * 1024); }
  finally { await page.context().unroute(bzip2, intercept); }
  check(interceptions === 1, "The allocator control must affect just one loader request");
  await recover("sample.txt.bz2", "bzip2-decompress");
  return "COMPRESSION_RECOVERY_RESULT " + JSON.stringify({ summary, interceptions, headed: false, publicAcceptance: false });
}
