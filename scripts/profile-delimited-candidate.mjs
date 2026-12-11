// One current-build record scale regression in normal-service headless Chrome.
import "./lib/hidden-unit-subprocesses.mjs";
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdir, readFile, readdir, realpath, statfs, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";
import { startClassifiedChromiumMemoryMonitor } from "./lib/birth-type-capture.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./lib/cancel-browser-conversion-before-cleanup.mjs";
import { stableWindow } from "./lib/chromium-private-memory.mjs";
import { inspectStressHostMemory } from "./lib/host-memory-preflight.mjs";
import { inspectInstalledChromePin } from "./lib/installed-chrome-pin.mjs";
import { cleanupOwnedChromium, queryObservedPidCensus } from "./lib/owned-chromium-cleanup.mjs";
import { cleanupOwnedEdgeChromium } from "./lib/graceful-owned-chromium-cleanup.mjs";
import { reconcileChromiumBirths } from "./lib/reconcile-chromium-births.mjs";
import { startOwnedProductionTestServer } from "./lib/owned-production-test-server.mjs";
import { createOwnedRuntimeScratch } from "./lib/owned-runtime-scratch.mjs";
import { queryReliableProcessIdentity } from "./lib/reliable-owned-identity.mjs";
import { selectOwnedLocalBrowserFile } from "./lib/select-owned-local-browser-file.mjs";
import { classifyTimedTextBrowserRequest, collectTimedTextStaticPaths, summarizeTimedTextMemory } from "./lib/timed-text-browser-control.mjs";

assert.equal(process.platform, "win32", "Windows native whole-tree monitor required");
const mode = process.argv[2];
assert.ok(process.argv.length === 2 || (process.argv.length === 3 && ["--json-reframing", "--json-table", "--xml-token-batches"].includes(mode)),
  "Use no arguments or one supported scale mode");
const xmlBatches = mode === "--xml-token-batches";
const [route, fixtureMode] = xmlBatches ? ["xml-to-ndjson", "--scale"]
  : mode === "--json-table" ? ["json-to-tsv", "--scale-json-table"]
  : mode === "--json-reframing" ? ["ndjson-to-json", "--scale-json-reframing"] : ["csv-to-tsv", "--scale"];
const root = path.resolve(import.meta.dirname, ".."), assets = path.join(root, "dist/client"), mib = 1048576;
assert.match(process.env.SystemDrive ?? "", /^[a-z]:$/i);
for (const target of [root, process.env.SystemDrive + path.sep]) {
  const disk = await statfs(target);
  assert.ok(disk.bavail * disk.bsize >= 512 * mib, `Need 512 MiB free for the fixture and owned profile: ${target}`);
}
assert.ok((await inspectStressHostMemory()).safeToStart, "Need 2 GiB each of physical and virtual memory available");
const pin = await inspectInstalledChromePin(), exec = promisify(execFile);
const runtime = await createOwnedRuntimeScratch(xmlBatches ? "xml-scale-profile-" : "delimited-profile-");
const report = { route, chromeVersion: pin.version, headless: true, browserServicesDisabled: false,
  memoryFormula: "(peak complete Chrome tree private bytes − stable blank private bytes) / 1048576",
  primaryLimitMiB: 250, cleanupLimitMiB: 96, forbiddenRequests: 0, failures: [], singleScaleRegression: true };
const samples = [];
let server, child, birth, monitor, browser, page, activeStart, activeEnd, timer, pendingDrain;
let safetyReject;
const safety = new Promise((_, reject) => { safetyReject = reject; });
void safety.catch(() => {});
const guard = promise => Promise.race([safety, promise]);
const record = error => report.failures.push(String(error?.stack ?? error).slice(0, 1200));
const drain = () => pendingDrain ??= (async () => {
  const batch = await monitor.drain();
  assert.ok(!batch.overflow && samples.length + batch.samples.length <= 3000);
  samples.push(...batch.samples);
  if (activeStart !== undefined) for (const row of batch.samples) {
    if (Date.parse(row.timestamp) >= activeStart && (activeEnd === undefined || Date.parse(row.timestamp) <= activeEnd) && row.privateBytes !== null) {
      assert.ok(row.privateBytes - report.blank.privateBytes <= 250 * mib, "Active job exceeded the unchanged whole-tree limit");
    }
  }
})().finally(() => { pendingDrain = null; });
async function stable() {
  const rows = [], deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    await guard(drain());
    const row = samples.at(-1);
    if (row && row.sequence !== rows.at(-1)?.sequence) rows.push({ ...row, elapsedMs: Date.parse(row.timestamp) });
    const result = stableWindow(rows);
    if (result) return result;
    await pause(1000);
  }
  throw new Error("A stable whole-tree memory window was unavailable");
}

try {
  const assetPaths = await collectTimedTextStaticPaths(assets);
  const filenames = (await readdir(path.join(assets, "assets"))).filter(name => /^conversion\.worker-[A-Za-z0-9_-]+\.js$/.test(name));
  assert.equal(filenames.length, 1);
  report.workerSha256 = createHash("sha256").update(await readFile(path.join(assets, "assets", filenames[0]))).digest("hex");
  if (xmlBatches) {
    assert.equal(report.workerSha256, "350bb0d24031ba7b4e98ca068294031d0b4d9eb09e46f8b74beb3d02b7dcad5b", "Require the exact matched XML worker");
    const paths = ["workers/xml-conversion.ts", "scripts/profile-delimited-candidate.mjs", "scripts/lib/xml-benchmark-fixtures.py"];
    report.sourcePins = Object.fromEntries(await Promise.all(paths.map(async file => [file,
      createHash("sha256").update(await readFile(path.join(root, file))).digest("hex")])));
    report.executedHead = (await exec("git", ["rev-parse", "HEAD"], { cwd: root, windowsHide: true, timeout: 10000 })).stdout.trim();
  }
  const configuredPython = process.env.WITHIN_DELIMITED_PYTHON;
  const { stdout } = await exec(configuredPython ?? "py", [...(configuredPython ? [] : ["-3"]), "-I", "-B",
    path.join(import.meta.dirname, xmlBatches ? "lib/xml-benchmark-fixtures.py" : "lib/delimited-benchmark-fixture.py"), runtime.directory,
    fixtureMode],
  { cwd: root, env: runtime.env, windowsHide: true, timeout: 60000, maxBuffer: 131072 });
  const [{ input, chunkSha256, ...fixture }] = JSON.parse(stdout);
  assert.ok(fixture.inputBytes >= 128 * mib && fixture.outputBytes <= 150 * mib);
  report.fixture = fixture;
  const probe = createServer(); probe.listen(0, "127.0.0.1"); await once(probe, "listening");
  const { port } = probe.address();
  await new Promise((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
  server = await startOwnedProductionTestServer({ root, directory: runtime.directory, env: runtime.env, port });
  const profile = path.join(runtime.directory, "profile");
  const args = ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "about:blank"];
  await writeFile(path.join(runtime.directory, "launch.json"), JSON.stringify({ executable: pin.launcher.path, args }), { flag: "wx" });
  child = spawn(pin.launcher.path, args, { cwd: root, env: runtime.env, windowsHide: true, stdio: "ignore" });
  await once(child, "spawn");
  birth = await queryReliableProcessIdentity(child.pid);
  assert.ok(birth, "Fresh Chrome birth identity unavailable");
  await writeFile(path.join(runtime.directory, "birth.json"), JSON.stringify(birth), { flag: "wx" });
  monitor = await startClassifiedChromiumMemoryMonitor(child.pid, runtime.directory, 100);
  let debugPort;
  for (let attempt = 0; attempt < 75 && !debugPort; attempt += 1) {
    try { [debugPort] = (await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split(/\r?\n/); }
    catch (error) { if (error.code !== "ENOENT") throw error; await pause(200); }
  }
  assert.match(debugPort ?? "", /^\d+$/);
  // Attach to the already-owned normal-service process; do not launch a CLI profile
  // that adds default feature switches and changes the memory acceptance topology.
  const { chromium } = await import("playwright");
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`);
  const context = browser.contexts()[0]; [page] = context.pages();
  assert.equal(page.url(), "about:blank");
  report.blank = await stable();
  let requests = 0;
  context.on("request", request => {
    requests += 1;
    const serviceWorkerUrl = request.serviceWorker()?.url();
    let frameUrl;
    try { frameUrl = request.frame().url(); } catch { /* Worker requests may not have a page frame. */ }
    const kind = classifyTimedTextBrowserRequest({ url: request.url(), method: request.method(), postData: !!request.postData(),
      serviceWorkerUrl, frameUrl }, server.baseURL, assetPaths);
    if (kind === "forbidden" || requests > 2048) {
      report.forbiddenRequests += 1;
      safetyReject(new Error("App request exceeded the static, loopback-only allowlist"));
    }
  });
  await guard(page.goto(`${server.baseURL}/?test=1&directory=1`));
  await guard(page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready"));
  report.loaded = await stable();
  report.selection = await guard(selectOwnedLocalBrowserFile(page, input, runtime.directory));
  await guard(page.getByTestId("format-select").selectOption(route));
  activeStart = Date.now();
  report.activeStart = new Date(activeStart).toISOString();
  timer = setInterval(() => { void drain().catch(safetyReject); }, 1000);
  await guard(page.getByTestId("convert-button").click());
  await guard(page.waitForFunction(() => ["complete", "error"].includes(window.__WITHIN_TEST__?.getState().jobState), null, { timeout: 30000 }));
  activeEnd = Date.now();
  report.activeEnd = new Date(activeEnd).toISOString();
  const state = await page.evaluate(() => window.__WITHIN_TEST__.getState());
  assert.equal(state.jobState, "complete", state.error ?? state.phase);
  assert.equal(state.selectedProfileId, route);
  assert.equal(state.batchOutputNames.length, 1);
  const metrics = state.metrics;
  for (const key of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"]) assert.ok(metrics[key] <= 262144, key);
  assert.equal(metrics.inputBytes, fixture.inputBytes);
  assert.equal(metrics.outputBytes, fixture.outputBytes);
  assert.equal(metrics.queuedBytes, 0);
  assert.equal(metrics.pendingOperations, 0);
  assert.ok(metrics.peakPendingOperations <= 1);
  report.metrics = metrics;
  report.verificationStart = new Date().toISOString();
  const proof = await guard(page.evaluate(async ({ name, total }) => {
    const root = await navigator.storage.getDirectory();
    try {
      const file = await (await root.getFileHandle(name)).getFile();
      if (file.size !== total) throw new Error("Wrong physical output length");
      const digests = [];
      for (let at = 0; at < total; at += 262144) {
        const part = await file.slice(at, at + 262144).arrayBuffer();
        const digest = await crypto.subtle.digest("SHA-256", part);
        digests.push(Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join(""));
      }
      return digests;
    } finally { await root.removeEntry(name); }
  }, { name: state.batchOutputNames[0], total: fixture.outputBytes }));
  assert.deepEqual(proof, chunkSha256);
  report.verifiedOutputChunks = proof.length;
  report.verificationEnd = new Date().toISOString();
  const cleaned = await stable();
  report.cleaned = cleaned;
  report.cleanupDriftMiB = (cleaned.privateBytes - report.loaded.privateBytes) / mib;
  report.requests = requests;
  assert.ok(report.cleanupDriftMiB <= 96);
  assert.ok(requests > 0 && report.forbiddenRequests === 0);
} catch (error) { record(error); activeEnd ??= Date.now(); }
finally {
  clearInterval(timer);
  const clean = async action => { try { await action(); } catch (error) { record(error); } };
  if (page && (!xmlBatches || new URL(page.url()).origin === server?.baseURL)) await clean(() => cancelBrowserConversionBeforeCleanup(page));
  if (monitor) { await clean(drain); await clean(() => monitor.close()); }
  let browserGone = !child?.pid;
  if (birth) await clean(async () => {
    const observedPids = [...new Set(samples.flatMap(row => row.processes?.map(process => process.pid) ?? []))];
    const graceful = xmlBatches && browser?.isConnected();
    const cleanup = graceful ? cleanupOwnedEdgeChromium : cleanupOwnedChromium;
    const closed = await cleanup({ identity: birth, observedPids, disconnect: () => browser?.close(),
      requestGracefulClose: graceful ? async () => {
        const session = await browser.newBrowserCDPSession();
        const timeout = setTimeout(() => { void session.detach().catch(() => {}); }, 2500);
        try { await session.send("Browser.close"); } finally { clearTimeout(timeout); }
      } : undefined });
    if (xmlBatches && closed.status !== "owned-observed-pids-absent")
      report.browserBirthReconciliation = reconcileChromiumBirths({ identity: birth, observedPids: closed.observedPids,
        samples, current: await queryObservedPidCensus(closed.observedPids) });
    assert.ok(closed.status === "owned-observed-pids-absent" || report.browserBirthReconciliation?.allObservedBirthsAbsent);
    if (xmlBatches) report.browserCleanup = closed;
    report.ownedBrowserPidsVerifiedAbsent = closed.observedPids.length; browserGone = true;
  });
  if (server) await clean(async () => { const closed = await server.close(); if (xmlBatches) report.serverCleanup = closed; });
  if (browserGone) await clean(async () => { await runtime.close(); report.ownedScratchRemoved = true; });
  else record(new Error("Retained scratch because owned Chrome process absence was not proven"));
  if (activeStart !== undefined) await clean(async () => {
    report.memory = summarizeTimedTextMemory(samples, activeStart, activeEnd, report.blank, report.loaded);
    assert.ok(report.memory.incrementalPrivateMiB <= 250 && report.memory.maxSampleGapMs <= 1000);
  });
  if (xmlBatches) {
    const stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
    const raw = Buffer.from(JSON.stringify(samples)), packed = gzipSync(raw);
    const hash = bytes => createHash("sha256").update(bytes).digest("hex");
    const file = `evidence/${stamp}-xml-token-batches-scale-native.json.gz`;
    await writeFile(path.join(root, file), packed, { flag: "wx" });
    report.nativeArchive = { file, bytes: packed.length, sha256: hash(packed), decodedSha256: hash(raw) };
    report.status = report.failures.length ? "failed-not-acceptance" : "passed-single-production-scale-not-release-qualification";
    const reportFile = `evidence/${stamp}-xml-token-batches-scale.json`;
    await writeFile(path.join(root, reportFile), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
    console.log(reportFile);
    if (report.failures.length) process.exitCode = 1;
  } else if (report.failures.length) {
    const directory = path.join(root, "output/playwright");
    await mkdir(directory, { recursive: true });
    assert.equal((await realpath(directory)).toLowerCase(), directory.toLowerCase());
    const name = `delimited-failed-${new Date().toISOString().replace(/[:.]/g, "-")}.json.gz`;
    await writeFile(path.join(directory, name), gzipSync(JSON.stringify({ report, samples })), { flag: "wx" });
    report.failureReceipt = name;
    process.exitCode = 1;
  }
}
console.log(JSON.stringify(report));
