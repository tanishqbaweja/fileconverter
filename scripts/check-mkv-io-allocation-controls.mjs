// Same browser file primitives driven independently of FFmpeg and the app UI.
import "./lib/hidden-unit-subprocesses.mjs";
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { access, open, readFile, statfs, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
import { chromium } from "playwright";
import { startClassifiedChromiumMemoryMonitor } from "./lib/birth-type-capture.mjs";
import { startCensusMonitor } from "./lib/windows-census-monitor.mjs";
import { stableWindow } from "./lib/chromium-private-memory.mjs";
import { cleanupOwnedEdgeChromium } from "./lib/graceful-owned-chromium-cleanup.mjs";
import { queryObservedPidCensus } from "./lib/owned-chromium-cleanup.mjs";
import { reconcileChromiumBirths } from "./lib/reconcile-chromium-births.mjs";
import { queryReliableProcessIdentity } from "./lib/reliable-owned-identity.mjs";
import { createOwnedRuntimeScratch } from "./lib/owned-runtime-scratch.mjs";
import { inspectStressHostMemory } from "./lib/host-memory-preflight.mjs";
import { inspectTimedTextBrowserPin, assertTimedTextBrowserPinsEqual } from "./lib/timed-text-browser-pins.mjs";
import { selectTimedTextBlankPage } from "./lib/timed-text-browser-control.mjs";
import { selectOwnedLocalBrowserFile } from "./lib/select-owned-local-browser-file.mjs";
import { bindLargeDocumentOutputValidationBacking, assertOpfsOutputValidationBackingUnchanged } from "./lib/opfs-output-validation-backing.mjs";
import { encodeBoundedValidationChunk } from "./lib/bounded-validation-chunk.mjs";
import { reconcileNativeBirthRole } from "./lib/native-birth-role.mjs";
import { sameChromiumBirth } from "./lib/replay-chromium-burst-role.mjs";
import { describeIoFinalization } from "./lib/mkv-io-finalization-phases.mjs";
import { IO_BATCH_BYTES, IO_BATCH_INTERVAL_MS, IO_FIXTURE_BYTES, IO_OUTPUT_NAME, IO_READ_BYTES, IO_WRITE_BYTES,
  newIoPatternBuffer, tagIoPatternBlock } from "./lib/mkv-io-control-pattern.mjs";

assert.equal(process.platform, "win32");
const finalizationDiagnostic = process.argv[2] === "--finalization";
const feed = process.argv[2] === "--reader-worker";
const minimum = feed || process.argv[2] === "--byob-minimum";
const browserId = minimum ? "chrome" : "brave";
const candidate = feed ? "feed" : minimum ? "minimum" : "ahead";
const readAheadComparison = minimum || process.argv[2] === "--read-ahead";
const control = feed ? "minimum" : "ordered";
const readAheadOrder = [control + "-first", candidate + "-first", candidate + "-second", control + "-second"];
assert.equal(process.argv.length, finalizationDiagnostic || readAheadComparison ? 3 : 2);
const root = path.resolve(import.meta.dirname, ".."), pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const sha = bytes => createHash("sha256").update(bytes).digest("hex"), mib = 1048576;
const digest = async file => {
  const h = createHash("sha256"); for await (const part of createReadStream(file, { highWaterMark: 65536 })) h.update(part); return h.digest("hex");
};
const scope = feed ? "Stock Chrome I/O only. Minimum BYOB versus a separate reader with four 256 KiB credits. Same bounded direct writer. Not conversion, full video throughput or release evidence."
  : readAheadComparison ? "Counterbalanced, unpaced, byte-identical synthetic file copies in fresh normal-service " + browserId + " sessions; same production 1 MiB writer and single bounded input slot. Not MKV/FFmpeg conversion, public acceptance, or a throughput guarantee."
  : finalizationDiagnostic
  ? "Matched synthetic writes with the production direct writer in fresh normal-service Brave sessions: commit versus abort, with separate pre-finalization, post-finalization, validation and unlink observations. No selected input, media engine, conversion, speed or acceptance."
  : "Paced read-only, write-only and copy controls in normal installed Brave, with the real bounded direct writer. No converter UI, Wasm, media, conversion, native picker, or acceptance/throughput claim.";
const stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
const prefix = `evidence/${stamp}-mkv-io-${feed ? "reader-worker" : minimum ? "byob-minimum" : readAheadComparison ? "read-ahead-ab" : finalizationDiagnostic ? "finalization-controls" : "allocation-controls"}`;
const report = { schemaVersion: 1, scope, status: "running", unchangedLimitMiB: 250, cleanupLimitMiB: 96, sourcePins: {}, arms: [], failures: [] };
let runtime, server;
let activeTraffic;

function checkTraffic(arm) {
  const expected = arm.timing === "feed" ? ["/", "/worker.js", "/reader.js"] : ["/", "/worker.js"];
  assert.deepEqual(arm.serverRequests, { paths: expected, refused: 0 });
  // Nested dedicated worker script requests can bypass Playwright routing.
  // Require each static GET at the local listener even when CDP misses one.
  assert.equal(arm.network.refused, 0);
  assert.equal(arm.network.static, arm.routedPaths.length);
  assert.deepEqual(arm.routedPaths, expected.slice(0, arm.routedPaths.length));
  assert.ok(arm.routedPaths.length >= 2);
}

async function fixture(file) {
  const handle = await open(file, "wx"), buffer = newIoPatternBuffer();
  try {
    for (let offset = 0; offset < IO_FIXTURE_BYTES; offset += buffer.byteLength) {
      tagIoPatternBlock(buffer, offset);
      let done = 0;
      while (done < buffer.byteLength) {
        const { bytesWritten } = await handle.write(buffer, done, buffer.byteLength - done, offset + done);
        assert.ok(bytesWritten > 0); done += bytesWritten;
      }
    }
    assert.equal((await handle.stat()).size, IO_FIXTURE_BYTES);
  } finally { await handle.close(); }
}

function expectedSyntheticSha256() {
  const hash = createHash("sha256"), buffer = newIoPatternBuffer();
  for (let offset = 0; offset < IO_FIXTURE_BYTES; offset += buffer.byteLength) {
    tagIoPatternBlock(buffer, offset);
    hash.update(buffer);
  }
  return hash.digest("hex");
}

async function armRun(mode, base, file) {
  const owned = await createOwnedRuntimeScratch(`mkv-io-${mode}-`);
  const timing = readAheadComparison ? mode.split("-")[0] : undefined;
  const arm = { mode, network: { static: 0, refused: 0 }, state: "running", ...(timing ? { timing, ownedDirectory: path.relative(root, owned.directory) } : {}) };
  report.arms.push(arm);
  if (feed) {
    arm.routedPaths = [];
    activeTraffic = arm.serverRequests = { paths: [], refused: 0 };
  }
  const profile = path.join(owned.directory, "profile"), samples = [];
  let child, identity, cdp, monitor, page, pumping, timer, monitorError, activeStart, stopRequested;
  const drain = () => pumping ??= (async () => {
    if (!monitor) return;
    const batch = await monitor.drain(); assert.equal(batch.overflow, false);
    assert.ok(samples.length + batch.samples.length <= 1600);
    for (const sample of batch.samples) samples.push(sample);
    if (!activeStart || stopRequested) return;
    const breach = batch.samples.find(s => s.privateBytes !== null && Date.parse(s.timestamp) >= activeStart &&
      (arm.gateEnded === undefined || Date.parse(s.timestamp) <= arm.gateEnded) && s.privateBytes - arm.blank.privateBytes > 250 * mib);
    if (breach) {
      stopRequested = true; arm.budgetStopSample = breach.sequence;
      await page.evaluate(() => window.controlWorker?.postMessage({ type: "cancel" }));
    }
  })().finally(() => { pumping = null; });
  async function settle() {
    const selected = [], deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      await drain(); const row = samples.at(-1);
      if (row && row.sequence !== selected.at(-1)?.sequence) selected.push({ ...row, elapsedMs: Date.parse(row.timestamp) });
      const stable = stableWindow(selected); if (stable) return stable;
      await pause(750);
    }
    throw new Error("Stable complete-tree control sample unavailable");
  }
  try {
    if (finalizationDiagnostic || readAheadComparison) {
      arm.host = await inspectStressHostMemory();
      assert.equal(arm.host.safeToStart, true);
    }
    const launch = ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "about:blank"];
    await writeFile(path.join(owned.directory, "launch.json"), JSON.stringify({ browser: report.browser.launcher.path, launch }), { flag: "wx" });
    child = spawn(report.browser.launcher.path, launch, { cwd: root, env: owned.env, windowsHide: true, stdio: "ignore" });
    child.on("error", error => { monitorError ??= error; });
    identity = await queryReliableProcessIdentity(child.pid); assert.ok(identity); arm.identity = identity;
    monitor = minimum ? await startCensusMonitor(child.pid, owned)
      : await startClassifiedChromiumMemoryMonitor(child.pid, owned.directory, 100);
    let port;
    for (let i = 0; i < 48 && !port; i++) {
      try { port = /^(\d+)\r?\n/.exec(await readFile(path.join(profile, "DevToolsActivePort"), "utf8"))?.[1]; }
      catch (error) { if (error.code !== "ENOENT") throw error; }
      if (!port) await pause(250);
    }
    assert.ok(port && !monitorError); cdp = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    const context = cdp.contexts()[0]; assert.equal(cdp.contexts().length, 1);
    page = selectTimedTextBlankPage(context.pages()); arm.blank = await settle();
    await context.route("**/*", route => {
      const request = route.request();
      if ([`${base}/`, `${base}/worker.js`, ...(timing === "feed" ? [`${base}/reader.js`] : [])].includes(request.url()) &&
          request.method() === "GET" && request.postData() === null) {
        if (feed && arm.routedPaths.length < 4) arm.routedPaths.push(new URL(request.url()).pathname);
        arm.network.static++; return route.continue();
      }
      arm.network.refused++; return route.abort();
    });
    await context.addInitScript(`window.__WITHIN_AUDIO_VALIDATION_CHUNK__=(${encodeBoundedValidationChunk.toString()});`);
    assert.equal((await page.goto(`${base}/`)).status(), 200);
    if (finalizationDiagnostic) {
      assert.equal(await page.getByTestId("file-input").evaluate(input => input.files.length), 0);
      arm.noInputSelected = true;
    } else {
      const { productionInputElementUsed, ...selection } = await selectOwnedLocalBrowserFile(page, file, runtime.directory);
      assert.ok(productionInputElementUsed && selection.selectedFileBytes === IO_FIXTURE_BYTES);
      arm.selection = { ...selection, diagnosticInputElementUsed: true };
    }
    await page.evaluate(async () => {
      const worker = new Worker("/worker.js", { type: "module" }); window.controlWorker = worker;
      await new Promise((resolve, reject) => { worker.onmessage = event => event.data.ready ? resolve() : reject(new Error("Control worker did not identify ready")); worker.onerror = reject; });
    });
    arm.loaded = await settle();
    timer = setInterval(() => void drain().catch(error => { monitorError ??= error; }), 350);
    activeStart = Date.now(); arm.hostStart = activeStart;
    let returned;
    if (finalizationDiagnostic) {
      const available = await page.evaluate(finalization => new Promise(resolvePrepared => {
        const worker = window.controlWorker;
        window.controlResult = new Promise(resolveTerminal => {
          const finish = data => { clearTimeout(timeout); resolvePrepared(data); resolveTerminal(data); };
          const timeout = setTimeout(() => finish({ error: "Timed out awaiting bounded writer" }), 55000);
          worker.onmessage = ({ data }) => data.prepared ? resolvePrepared(data) : finish(data);
          worker.onerror = () => finish({ error: "Bounded writer errored" });
          worker.postMessage({ mode: "write", finalization });
        });
      }), mode);
      assert.equal(available.error, undefined);
      arm.prepared = available.prepared; assert.equal(arm.prepared.writtenBytes, IO_FIXTURE_BYTES);
      arm.preFinalization = await settle();
      assert.ifError(monitorError); assert.equal(Boolean(stopRequested), false);
      returned = await page.evaluate(async () => {
        window.controlWorker.postMessage({ type: "finalize" });
        return await window.controlResult;
      });
    } else returned = await page.evaluate(async ({ mode, timing }) => {
      const worker = window.controlWorker;
      return await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => { worker.terminate(); reject(new Error("Bounded I/O control window exceeded")); }, 24000);
        worker.onmessage = event => { clearTimeout(timeout); resolve(event.data); };
        worker.onerror = error => { clearTimeout(timeout); reject(error); };
        worker.postMessage({ mode: timing ? "copy" : mode, timing, file: document.querySelector("#input").files[0] });
      });
    }, { mode, timing });
    if (!finalizationDiagnostic) activeStart = null;
    await drain(); assert.ifError(monitorError); assert.equal(returned.error, undefined);
    arm.io = returned.value;
    assert.ok(arm.io.start >= arm.hostStart && arm.io.end - arm.io.start >= (readAheadComparison ? 500 : 7900) &&
      arm.io.end - arm.io.start <= (finalizationDiagnostic ? 55000 : 24000));
    assert.equal(arm.io.diskReadBytes, finalizationDiagnostic || mode === "write" ? 0 : IO_FIXTURE_BYTES);
    assert.equal(arm.io.diskWrittenBytes, mode === "read" ? 0 : IO_FIXTURE_BYTES);
    assert.equal(arm.io.tagChecks, finalizationDiagnostic || mode === "write" ? 0 : IO_FIXTURE_BYTES / IO_READ_BYTES);
    assert.equal(arm.io.writeCalls, mode === "read" ? 0 : IO_FIXTURE_BYTES / IO_WRITE_BYTES);
    assert.equal(arm.io.committed, mode !== "read" && mode !== "abort");
    assert.ok(arm.io.maxReadBytes <= IO_READ_BYTES && arm.io.maxWriteBytes <= IO_WRITE_BYTES);
    if (timing) {
      assert.equal(arm.io.timing, timing);
      assert.ok(arm.io.elapsedMs > 0);
      if (timing === "ahead") {
        const stats = arm.io.readAhead;
        assert.equal(stats.allocations, 1); assert.equal(stats.peakPendingReads, 1);
        assert.deepEqual([stats.opened, stats.released, stats.seeks], [1, 1, 0]);
        assert.equal(stats.fulfilledBytes, IO_FIXTURE_BYTES); assert.equal(stats.deliveredBytes, IO_FIXTURE_BYTES);
        assert.equal(stats.discardedBytes, 0); assert.ok(stats.aheadHits > 0 && stats.maximumReadBytes <= IO_READ_BYTES);
      } else assert.equal(arm.io.readAhead, null);
    }
    const valid = samples.filter(s => Date.parse(s.timestamp) >= arm.io.start && Date.parse(s.timestamp) <= arm.io.end);
    const observed = valid.filter(s => s.privateBytes !== null);
    assert.ok(observed.length >= (readAheadComparison ? 5 : 30));
    const peak = observed.reduce((a, b) => a.privateBytes >= b.privateBytes ? a : b);
    assert.equal(peak.processes.reduce((n, p) => n + p.privateBytes, 0), peak.privateBytes);
    arm.memory = { incrementalPrivateMiB: (peak.privateBytes - arm.blank.privateBytes) / mib,
      overLoadedIdleMiB: (peak.privateBytes - arm.loaded.privateBytes) / mib, peak, valid: observed.length, unavailable: valid.length - observed.length };
    assert.ok(!stopRequested && arm.memory.incrementalPrivateMiB <= 250);
    if (minimum) {
      assert.equal(arm.memory.unavailable, 0);
      assert.ok(arm.io.readWaitMs > 0 && arm.io.readWaitMs <= arm.io.elapsedMs);
      if (timing === "minimum" || timing === "feed") assert.equal(arm.io.readCalls, IO_FIXTURE_BYTES / IO_READ_BYTES);
      if (feed) checkTraffic(arm);
      if (timing === "feed") {
        const s = arm.io.feedStats;
        assert.ok(s.released && s.complete && s.peak <= 4 && s.peakQueue <= 4);
        assert.deepEqual([s.sent, s.consumed, s.position, s.slots, s.capacity],
          [arm.io.readCalls, IO_FIXTURE_BYTES, IO_FIXTURE_BYTES, 4, IO_READ_BYTES]);
      }
    }
    if (finalizationDiagnostic) {
      await page.evaluate(() => { window.controlWorker.terminate(); window.controlWorker = null; window.controlResult = null; });
      arm.postFinalization = await settle();
      assert.ifError(monitorError); assert.equal(Boolean(stopRequested), false);
      arm.validationWindow = { started: Date.now(), ended: null };
    }
    if (arm.io.committed) {
      const binding = await bindLargeDocumentOutputValidationBacking(page, profile, IO_OUTPUT_NAME, IO_FIXTURE_BYTES);
      arm.physicalOutput = { bytes: binding.proof.logicalBytes, sha256: await digest(binding.file), independentlyReadAllBytes: true };
      assert.equal(arm.physicalOutput.sha256, report.fixture.sha256);
      await assertOpfsOutputValidationBackingUnchanged(binding);
    }
    if (finalizationDiagnostic) {
      if (mode === "abort") {
        arm.abortedPublishedBytes = await page.evaluate(async name => {
          const dir = await navigator.storage.getDirectory();
          return (await (await dir.getFileHandle(name)).getFile()).size;
        }, IO_OUTPUT_NAME);
        assert.equal(arm.abortedPublishedBytes, 0, "Aborted writer must leave no published bytes");
      }
      arm.validationWindow.ended = Date.now();
      arm.postValidation = await settle();
      assert.ifError(monitorError); assert.equal(Boolean(stopRequested), false);
      arm.unlinkWindow = { started: Date.now(), ended: null };
    }
    arm.deleted = await page.evaluate(async name => {
      window.controlWorker?.terminate(); window.controlWorker = null;
      const dir = await navigator.storage.getDirectory(); const entries = [];
      for await (const [entry] of dir.entries()) { if (entries.length >= 2) throw new Error("Unexpected I/O control entries"); entries.push(entry); }
      if (entries.length) { if (entries[0] !== name || entries.length !== 1) throw new Error("Unexpected OPFS allocation"); await dir.removeEntry(name); }
      for await (const entry of dir.keys()) if (entry === name) throw new Error("Output still exists");
      return entries.length;
    }, IO_OUTPUT_NAME);
    if (finalizationDiagnostic) arm.unlinkWindow.ended = Date.now();
    assert.equal(arm.deleted, mode === "read" ? 0 : 1);
    arm.cleanup = await settle(); arm.cleanupDriftMiB = (arm.cleanup.privateBytes - arm.loaded.privateBytes) / mib;
    if (finalizationDiagnostic) {
      arm.gateEnded = Date.parse(arm.cleanup.lastTimestamp);
      await drain(); activeStart = null;
      assert.ifError(monitorError); assert.equal(Boolean(stopRequested), false);
      arm.finalizationEvidence = describeIoFinalization(arm, samples);
      assert.ok(arm.finalizationEvidence.fullWindowPeakMiB <= 250);
    }
    assert.ok(arm.cleanupDriftMiB <= 96); assert.equal(arm.network.refused, 0);
    arm.state = "completed-io-control";
  } finally {
    clearInterval(timer); activeStart = null;
    let failure, ownedBrowserStopped = false;
    try { if (monitor) { try { await drain(); } finally { await monitor.close(); arm.observer = monitor.ownershipSummary(); } } }
    catch (error) { failure = error; }
    try {
      if (identity) {
        const pids = [...new Set(samples.flatMap(row => (row.processes ?? []).map(p => p.pid)))];
        arm.browserCleanup = await cleanupOwnedEdgeChromium({ identity, observedPids: pids,
          requestGracefulClose: cdp?.isConnected() ? async () => {
            const session = await cdp.newBrowserCDPSession();
            let deadline; try { await Promise.race([session.send("Browser.close"), new Promise((_, reject) => { deadline = setTimeout(() => reject(new Error("Browser.close deadline")), 2500); })]); }
            finally { clearTimeout(deadline); }
          } : undefined, disconnect: async () => { await cdp?.close(); } });
        if (arm.browserCleanup.status !== "owned-observed-pids-absent") {
          const { observedPids } = arm.browserCleanup;
          arm.birthCleanup = reconcileChromiumBirths({ identity, observedPids, samples, current: await queryObservedPidCensus(observedPids) });
          assert.equal(arm.birthCleanup.allObservedBirthsAbsent, true);
        }
      } else assert.ok(!child || child.exitCode !== null);
      ownedBrowserStopped = true;
    } catch (error) { failure ??= error; }
    try {
      assert.ok(ownedBrowserStopped, "Keep owned profile while browser ownership is unresolved");
      await owned.close(); await assert.rejects(access(owned.directory), { code: "ENOENT" }); arm.ownedRemoved = true;
    }
    catch (error) { failure ??= error; }
    const raw = Buffer.from(JSON.stringify(samples)), archive = gzipSync(raw), archiveFile = `${prefix}-${mode}-native.json.gz`;
    await writeFile(path.join(root, archiveFile), archive, { flag: "wx" });
    arm.archive = { file: archiveFile, sha256: sha(archive), rawSha256: sha(raw), sampleCount: samples.length };
    if (arm.memory && arm.observer.birthTypeCapture) {
      const capture = arm.observer.birthTypeCapture, idle = samples.find(row => row.timestamp === arm.loaded.lastTimestamp);
      arm.renderersAtTreePeak = arm.memory.peak.processes.flatMap(birth => {
        if (reconcileNativeBirthRole(birth, capture).type !== "renderer") return [];
        const before = idle?.processes?.find(row => sameChromiumBirth(row, birth));
        return [{ pid: birth.pid, peakMiB: birth.privateBytes / mib, loadedMiB: before ? before.privateBytes / mib : null }];
      });
    }
    if (feed) {
      activeTraffic = undefined;
      if (!failure && arm.state === "completed-io-control") checkTraffic(arm);
    }
    if (failure) throw failure;
  }
}

try {
  const disk = await statfs(root); assert.ok(disk.bavail * disk.bsize >= 2 * 1024 ** 3);
  assert.ok((await inspectStressHostMemory()).safeToStart);
  report.browser = await inspectTimedTextBrowserPin(browserId);
  runtime = await createOwnedRuntimeScratch("mkv-io-controls-");
  report.executedHead = (await promisify(execFile)("git", ["rev-parse", "HEAD"], { cwd: root, env: runtime.env, windowsHide: true })).stdout.trim();
  const paths = ["scripts/check-mkv-io-allocation-controls.mjs", "scripts/lib/mkv-io-control-pattern.mjs", "scripts/lib/mkv-io-control.worker.ts",
    "workers/mkv-corrected-direct-output.ts", "workers/random-access-destination.ts", "scripts/lib/birth-type-capture.mjs", "scripts/lib/select-owned-local-browser-file.mjs"];
  if (finalizationDiagnostic) paths.push("scripts/lib/mkv-io-finalization-phases.mjs", "scripts/lib/reconcile-chromium-births.mjs");
  if (readAheadComparison) paths.push("workers/mkv-ahead-input.ts", "workers/mkv-input-reader-lifecycle.ts");
  if (feed) paths.push("workers/mkv-feed.worker.ts", "workers/mkv-input-feed.ts", "workers/mkv-minimum-read.ts");
  if (minimum) paths.push("scripts/lib/windows-census-monitor.mjs", "scripts/lib/windows-memory-census.cs",
    "scripts/lib/windows-memory-census-source.mjs", "scripts/lib/windows-tree-monitor.cs", "scripts/lib/windows-tree-monitor-birth-aware.ps1");
  for (const name of paths) report.sourcePins[name] = sha(await readFile(path.join(root, name)));
  const { outputFiles } = await build({ absWorkingDir: root, entryPoints: [paths[2]], bundle: true, platform: "browser", format: "esm", write: false, logLevel: "silent" });
  assert.equal(outputFiles.length, 1); const body = outputFiles[0].contents; assert.ok(body.byteLength < 32768);
  report.workerSha256 = sha(body);
  let readerBody;
  if (feed) {
    const result = await build({ absWorkingDir: root, entryPoints: ["workers/mkv-feed.worker.ts"],
      bundle: true, platform: "browser", format: "esm", write: false, logLevel: "silent" });
    assert.equal(result.outputFiles.length, 1);
    readerBody = result.outputFiles[0].contents;
    assert.ok(readerBody.byteLength < 8192);
    report.readerSha256 = sha(readerBody);
  }
  const file = finalizationDiagnostic ? undefined : path.join(runtime.directory, "diagnostic-input.bin");
  if (file) await fixture(file);
  report.fixture = { bytes: IO_FIXTURE_BYTES, sha256: file ? await digest(file) : expectedSyntheticSha256(),
    batchBytes: readAheadComparison ? null : IO_BATCH_BYTES, batchIntervalMs: readAheadComparison ? null : IO_BATCH_INTERVAL_MS, syntheticNonMedia: true,
    ...(finalizationDiagnostic ? { inputMaterialized: false } : {}) };
  server = createServer((request, response) => {
    if (feed) {
      if (!activeTraffic || request.method !== "GET" || !["/", "/worker.js", "/reader.js"].includes(request.url) ||
          activeTraffic.paths.length >= 3 || request.headers["transfer-encoding"] !== undefined ||
          ![undefined, "0"].includes(request.headers["content-length"])) {
        if (activeTraffic) activeTraffic.refused++;
        response.writeHead(403).end();
        return;
      }
      activeTraffic.paths.push(request.url);
    }
    const headers = { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp",
      "Content-Security-Policy": "default-src 'none'; script-src 'self'; worker-src 'self'; connect-src 'none'", "Cache-Control": "no-store" };
    if (request.method !== "GET") { response.writeHead(405).end(); return; }
    if (request.url === "/") response.writeHead(200, { ...headers, "Content-Type": "text/html; charset=utf-8" }).end('<!doctype html><title>Owned file I/O controls</title><input id="input" data-testid="file-input" type="file">');
    else if (request.url === "/worker.js") response.writeHead(200, { ...headers, "Content-Type": "application/javascript" }).end(body);
    else if (readerBody && request.url === "/reader.js") response.writeHead(200, { ...headers, "Content-Type": "application/javascript" }).end(readerBody);
    else response.writeHead(404, headers).end();
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const mode of readAheadComparison ? readAheadOrder : finalizationDiagnostic ? ["commit", "abort"] : ["read", "write", "copy"]) await armRun(mode, base, file);
  if (file) assert.equal(await digest(file), report.fixture.sha256);
  assertTimedTextBrowserPinsEqual(browserId, report.browser, await inspectTimedTextBrowserPin(browserId));
  if (minimum) {
    const pair = (a, b) => ({ timeRatio: b.io.elapsedMs / a.io.elapsedMs, readWaitRatio: b.io.readWaitMs / a.io.readWaitMs,
      callsSaved: a.io.readCalls - b.io.readCalls, peakChangeMiB: b.memory.incrementalPrivateMiB - a.memory.incrementalPrivateMiB });
    report.matched = [pair(report.arms[0], report.arms[1]), pair(report.arms[3], report.arms[2])];
    report.promising = report.matched.every(p => p.timeRatio <= 0.95 && p.readWaitRatio < 1 && (feed ? p.callsSaved === 0 : p.callsSaved > 0)) &&
      Math.max(...report.arms.slice(1, 3).map(a => a.memory.incrementalPrivateMiB)) <=
      Math.max(report.arms[0].memory.incrementalPrivateMiB, report.arms[3].memory.incrementalPrivateMiB);
  } else if (readAheadComparison) {
    const pair = (ordered, ahead) => ({ orderedMilliseconds: ordered.io.elapsedMs, aheadMilliseconds: ahead.io.elapsedMs,
      aheadPeakDeltaMiB: ahead.memory.incrementalPrivateMiB - ordered.memory.incrementalPrivateMiB,
      aheadCleanupDeltaMiB: ahead.cleanupDriftMiB - ordered.cleanupDriftMiB });
    report.matched = [pair(report.arms[0], report.arms[1]), pair(report.arms[3], report.arms[2])];
  }
  report.status = feed ? "completed-reader-ab-not-conversion-acceptance" : minimum ? "completed-minimum-ab-not-conversion-acceptance" :
    readAheadComparison ? "completed-read-ahead-ab-not-conversion-acceptance" : finalizationDiagnostic ? "completed-finalization-controls-not-conversion-acceptance" : "completed-io-controls-not-conversion-acceptance";
} catch (error) { report.status = "failed-io-control"; report.failures.push(String(error.stack ?? error).slice(0, 5000)); process.exitCode = 1; }
finally {
  const cleanup = async action => { try { await action(); } catch (error) { report.status = "failed-io-control"; report.failures.push(String(error).slice(0, 5000)); process.exitCode = 1; } };
  await cleanup(async () => { if (server?.listening) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); });
  await cleanup(async () => { if (runtime) { await runtime.close(); await assert.rejects(access(runtime.directory), { code: "ENOENT" }); report.ownedRemoved = true; } });
  const file = `${prefix}.json`; await writeFile(path.join(root, file), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ file, status: report.status, arms: report.arms.map(a => [a.mode, a.memory?.incrementalPrivateMiB, a.memory?.overLoadedIdleMiB]), failures: report.failures }));
}
