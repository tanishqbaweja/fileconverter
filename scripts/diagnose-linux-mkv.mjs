// Synthetic Linux pilot. A platform-specific diagnostic only; never the
// acceptance gate for the protected movie or the installed Windows browser.
import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createReadStream } from "node:fs";
import { copyFile, lstat, readFile, readdir, realpath, statfs, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { hashLocalFile, linuxScalePlan, prepareLinuxScale, verifyScaleSave } from "./lib/linux-mkv-scale.mjs";
import { createServer } from "node:net";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { Worker } from "node:worker_threads";
import { chromium } from "playwright";
import { linuxIdentity } from "./lib/linux-chromium-memory.mjs";
import { linuxRoleWitness, medianObservation } from "./lib/linux-mkv-roles.mjs";
import { observeRegions } from "./lib/linux-renderer-regions.mjs";
import { normalizeHeapUsage } from "./lib/cdp-realm-memory.mjs";
import { observeMkvWorkerLifetimes } from "./lib/mkv-worker-lifetimes.mjs";
import { compareMkvVideoPackets, probeMkvVideoPackets } from "./lib/mkv-streaming-video-fidelity.mjs";
import { compareMkvSustainedAac, probeMkvSustainedAac } from "./lib/mkv-sustained-aac-fidelity.mjs";
import { createOwnedRuntimeScratch } from "./lib/owned-runtime-scratch.mjs";
import { startOwnedProductionTestServer } from "./lib/owned-production-test-server.mjs";
import { stagePrivateMkvStaticPackage, verifyPrivateMkvStaticAssets } from "./lib/mkv-static-package.mjs";
import { mkvHevcRegressionFixture as seed } from "./lib/mkv-exact-aac-staged-reference.mjs";
import { settleTree } from "./lib/protected-mkv-mov.mjs";
import { summarizeProtectedWindow } from "./lib/mkv-protected-repeat-contract.mjs";
import { selectOwnedLocalBrowserFile } from "./lib/select-owned-local-browser-file.mjs";
import { encodeBoundedValidationChunk } from "./lib/bounded-validation-chunk.mjs";
import { bindScalingMkvOutputValidationBacking, assertOpfsOutputValidationBackingUnchanged } from "./lib/opfs-output-validation-backing.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./lib/cancel-browser-conversion-before-cleanup.mjs";

assert.equal(process.platform, "linux");
assert.equal(process.argv.length, 2);
assert.notEqual(process.getuid(), 0);
const size = process.env.WITHIN_LINUX_MKV_TEST ?? "small";
const scale = size === "small" ? null : await linuxScalePlan(size);
const root = path.resolve(import.meta.dirname, "..");
const MiB = 1048576;
const writer = process.env.WITHIN_MKV_WRITER ?? "control";
assert.ok(["control", "transfer", "repeat"].includes(writer));
const transferred = writer !== "control";
const repeated = writer === "repeat";
const backing = process.env.WITHIN_MKV_REGIONS === "1";
if (backing) assert.ok(repeated && size === "near10gb");
const portal = "/?test=1&directory=1&mkv-direct=" + (transferred ? "pipeline-transfer" : "pipeline");
const reportPrefix = transferred ? "linux-mkv-transfer-" : "linux-mkv-";
const report = { platform: "linux", browser: "standard headless Google Chrome", privateResidentOnly: true,
  windowsAcceptance: false, release: false, privateEngine: true, syntheticOnly: true, gpuRequested: false,
  samples: 0, requests: 0, denied: 0, missing: 0, failures: [] };
const samples = [];
let activeJob, lifetimes, regions;
report.scale = scale;
report.writer = writer;
report.phases = {};
const runtime = await createOwnedRuntimeScratch("mkv-static-delivery-");
const { directory, env } = runtime;
const source = path.join(directory, "within-test-scaled-hevc.mkv");
let chromeRuntime;
let server, child, born, browser, page, sampler, error;
async function sha(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file, { highWaterMark: 65536 })) hash.update(chunk);
  return hash.digest("hex");
}
const run = async (program, args, timeout = 90000) => (await promisify(execFile)(program, args, {
  cwd: directory, env, windowsHide: true, maxBuffer: 65536, timeout,
})).stdout.trim();

async function independent(file) {
  const info = JSON.parse(await run("ffprobe", ["-v", "error", "-count_packets", "-count_frames", "-show_entries",
    "stream=index,codec_name,width,height,sample_rate,channels,nb_read_frames,nb_read_packets:format=format_name", "-of", "json", file]));
  assert.deepEqual(info.streams.map(s => s.codec_name), ["hevc", "aac"]);
  assert.equal(Number(info.streams[0].nb_read_frames), 288);
  assert.equal(Number(info.streams[1].nb_read_packets), 564);
  assert.equal(Number(info.streams[1].nb_read_frames), 563);
  const payloads = [];
  for (const track of ["v", "a"]) {
    const proof = await run("ffmpeg", ["-v", "error", "-nostdin", "-xerror", "-i", file,
      "-map", "0:" + track + ":0", "-c", "copy", "-f", "hash", "-hash", "sha256", "-"]);
    assert.match(proof, /^SHA256=[0-9a-f]{64}$/);
    payloads.push(proof.slice(7));
  }
  const pcm = await run("ffmpeg", ["-v", "error", "-nostdin", "-xerror", "-i", file,
    "-map", "0:a:0", "-c:a", "pcm_s16le", "-f", "hash", "-hash", "sha256", "-"]);
  assert.match(pcm, /^SHA256=[a-f0-9]{64}$/);
  return { format: info.format.format_name, streams: info.streams, payloads, pcm: pcm.slice(7) };
}
async function capture(label, row, owner = report) {
  const result = owner.phases[label] = { at: Date.now(), readers: page.workers().length };
  if (lifetimes) {
    const phase = label === "loaded" ? label : (owner.index + 1) + (label === "after" ? "-cleanup" : "-terminal");
    await lifetimes.capture(phase);
  }
  const session = await browser.newBrowserCDPSession();
  try {
    result.witness = await linuxRoleWitness(born, row, () => session.send("SystemInfo.getProcessInfo"));
  } catch { result.witness = null; }
  finally { await session.detach(); }
  const dom = await page.context().newCDPSession(page);
  try {
    result.pageHeap = normalizeHeapUsage(await dom.send("Runtime.getHeapUsage"));
    result.dom = await dom.send("Memory.getDOMCounters");
  } finally { await dom.detach(); }
}
function live() {
  if (error) throw error;
  // Baselines require at least eight seconds and a stable five-row
  // window. Retain all startup failures, including incomplete forks,
  // rather than stopping the browser before it has opened its CDP port.
  if (samples.length >= 5 && samples.at(-1).elapsedMs - samples[0].elapsedMs >= 8000 &&
      samples.slice(-5).every(s => s.sampleError))
    throw new Error("Complete process tree unavailable: " + samples.at(-1).sampleError);
  assert.equal(report.denied, 0);
  assert.equal(child.exitCode, null);
  assert.equal(child.signalCode, null);
}
function exited() {
  if (child.exitCode !== null || child.signalCode !== null) return true;
  try { return linuxIdentity(child.pid).startTicks !== born.startTicks; }
  catch (e) { if (e.code !== "ENOENT") throw e; return true; }
}
async function closeOwned() {
  if (!born) return;
  if (browser?.isConnected()) {
    const cdp = await browser.newBrowserCDPSession();
    await cdp.send("Browser.close").catch(() => {});
  }
  for (let i = 0; i < 2; i++) {
    if (exited()) break;
    await Promise.race([once(child, "exit"), delay(3000)]);
    if (!exited()) child.kill("SIGTERM");
  }
  assert.ok(exited());
  report.ownedBrowserClosed = true;
}

async function pilot() {
  const disk = await statfs(directory);
  assert.ok(disk.bavail * disk.bsize > 2048 * MiB);
  if (repeated) {
    assert.equal(size, "near10gb");
    const file = "evidence/2026-12-21T00-48-22Z-mkv-writer-pair.json";
    const bytes = await readFile(path.join(root, file));
    const hash = createHash("sha256").update(bytes).digest("hex");
    assert.equal(hash, "89da822b68ad7d532883ff0a22b2faab291e9ce28395dcf50fb5435c8d8091e7");
    const previous = JSON.parse(bytes);
    const candidate = previous.rows.find(r => r.writer === "transfer");
    assert.ok(candidate.passed && candidate.peakMiB <= 250 && candidate.cleanupMiB <= 96 && !candidate.missing);
    const proof = previous.details.find(r => r.writer === "transfer");
    assert.equal(proof.sourceSha256, scale.sourceSha256);
    assert.equal(proof.outputSha256, scale.outputSha256);
    report.reference = { file, hash, head: previous.head };
    const recoveryPath = "evidence/2026-12-21T07-27-47-265Z-mkv-transfer-small.json";
    const recoveryBytes = await readFile(path.join(root, recoveryPath));
    const digest = createHash("sha256").update(recoveryBytes).digest("hex");
    assert.equal(digest, "c7567132d63a1496fba6f43b1f9d7d492a3e9296a797a0d7fb55d96633699e3a");
    const recovery = JSON.parse(recoveryBytes);
    const source = "workers/conversion.worker.ts";
    assert.equal(recovery.sourcePins[source], await sha(path.join(root, source)));
    const [arm] = recovery.arms;
    assert.deepEqual(arm.cases.map(c => c.state), ["complete", "cancelled", "complete", "error", "complete"]);
    assert.ok(arm.cases.every(c => c.outputRemoved && c.metrics.mkvOutputTransfer.slotWorker.stopped));
    assert.ok(arm.memory.incrementalPrivateMiB <= 250 && arm.memory.cleanupAboveIdleMiB <= 96);
    report.cooperativeShutdown = { recoveryPath, digest, sourceSha256: recovery.sourcePins[source] };
    const lifetimeFile = "evidence/2026-12-21T07-24-39-246Z-mkv-transfer-lifetime.json";
    const lifeBytes = await readFile(path.join(root, lifetimeFile));
    const lifetimeHash = createHash("sha256").update(lifeBytes).digest("hex");
    assert.equal(lifetimeHash, "efe2f7d1cd16432b2dbb6cb176a7eb5b50b7deed382941ab96349f48b88a1491");
    const life = JSON.parse(lifeBytes);
    const pins = Object.fromEntries(Object.entries(recovery.sourcePins).filter(([k]) => /^(workers|lib|app)\//.test(k)));
    assert.equal(Object.keys(pins).length, 16);
    assert.ok(pins["workers/mkv-minimum-read.ts"]);
    assert.equal(arm.memory.unavailableSamples, 0);
    assert.equal(arm.releaseWorker.sha256, life.arms[0].releaseWorker.sha256);
    assert.equal(arm.productionPageBinding.sha256, life.arms[0].productionPageBinding.sha256);
    assert.deepEqual(arm.fileWorker, life.arms[0].fileWorker);
    for (const [k, pin] of Object.entries(pins)) {
      assert.equal(pin, life.sourcePins[k], k);
      assert.equal(pin, await sha(path.join(root, k)), k);
    }
    assert.equal(life.arms[0].cases.length, 3);
    assert.ok(life.arms[0].cases.every(c => c.terminalWorker === "standby" && !c.memory.unavailableSamples));
    report.standby = { lifetimeFile, lifetimeHash, pins };
    report.faultCensus = { sameStatRecords: true, childCountersIncluded: false, acceptanceMetric: false };
    const benchmark = "evidence/2026-12-21-linux-scheduled-rollups.json";
    const pin = await sha(path.join(root, benchmark));
    assert.equal(pin, "f4bc003e7b81c9a978431a1b066ffc5d6326bee9b52b40f328102278f218b74a");
    report.scheduledReader = { benchmark, pin, periodMs: 100, maxAttempts: 3,
      readerSha256: await sha(path.join(root, "scripts/lib/linux-chromium-memory.mjs")),
      samplerSha256: await sha(path.join(root, "scripts/lib/linux-chromium-sampler.mjs")) };
  } else if (transferred) {
    assert.equal(size, "near10gb");
    const ci = process.env.TMPDIR;
    assert.equal(path.dirname(ci), path.join(root, "work"));
    const control = JSON.parse(await readFile(path.join(ci, "linux-mkv-report.json")));
    assert.ok(control.writer === "control" && control.completeByteMatch && control.outputRemoved &&
      control.profileRemoved && control.ownedBrowserClosed && control.ownedScratchRemoved && control.serverClosed);
    assert.deepEqual(control.scale, scale);
    verifyScaleSave(scale, control);
    assert.ok(control.memory.unavailableSamples === 0 && control.memory.incrementalPrivateMiB <= 250);
  }
  const validatorPath = path.join(process.env.TMPDIR, "validator");
  assert.equal(await realpath(validatorPath), validatorPath);
  report.validatorHead = await run("git", ["-C", validatorPath, "rev-parse", "HEAD"]);
  assert.equal(report.validatorHead, "7e3781e3ca8a9f5cc6ba14e05cc5fd12498bbaa9");
  for (const binary of ["ffmpeg", "ffprobe"]) {
    assert.equal(await run("which", [binary]), path.join(validatorPath, binary));
    report[binary] = (await run(binary, ["-version"])).split("\n")[0];
  }
  if (scale) await prepareLinuxScale(scale, source, run, report);
  else {
    await copyFile(path.join(root, seed.file), source, 1);
    assert.equal((await lstat(source)).size, seed.bytes);
    assert.equal(await sha(source), seed.sha256);
    report.input = await independent(source);
    assert.ok(report.input.format.includes("matroska"));
  }
  const staged = await stagePrivateMkvStaticPackage({ root, directory });
  // Linux Wrangler can default to the dual-stack name localhost. Bind
  // only this owned copy's dev server to the required IPv4 loopback.
  const config = path.join(directory, "site/server/wrangler.json");
  assert.equal(await realpath(config), config);
  const info = await lstat(config);
  assert.ok(info.isFile() && info.nlink === 1 && info.size <= 16384);
  const originalConfig = await readFile(path.join(root, "dist/server/wrangler.json"));
  assert.deepEqual(await readFile(config), originalConfig);
  const settings = JSON.parse(originalConfig);
  assert.ok(["localhost", "127.0.0.1"].includes(settings.dev.ip));
  report.originalBind = settings.dev.ip;
  if (settings.dev.ip === "localhost") {
    settings.dev.ip = "127.0.0.1";
    await writeFile(config, JSON.stringify(settings) + "\n");
    assert.deepEqual(JSON.parse(await readFile(config)), settings);
  }
  assert.deepEqual(await readFile(path.join(root, "dist/server/wrangler.json")), originalConfig);
  const probe = createServer();
  probe.listen(0, "127.0.0.1"); await once(probe, "listening");
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  server = await startOwnedProductionTestServer({ root, directory, env, port, useOwnedMkvPackage: true });
  const origin = server.baseURL;
  report.served = await verifyPrivateMkvStaticAssets(origin, staged);
  const assets = new Set((await readdir(path.join(directory, "site/client"), { recursive: true })).map(f => "/" + f));
  const executable = "/opt/google/chrome/chrome";
  // The longer private package directory leaves too little room for
  // Chrome's temporary socket names in a GitHub runner checkout.
  chromeRuntime = await createOwnedRuntimeScratch("ch-");
  const profile = path.join(chromeRuntime.directory, "p");
  assert.ok(107 - Buffer.byteLength(chromeRuntime.directory) >= 43);
  report.version = await run(executable, ["--version"]);
  child = spawn(executable, ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "about:blank"],
  { cwd: chromeRuntime.directory, env: chromeRuntime.env, stdio: "ignore", detached: true, windowsHide: true });
  await once(child, "spawn");
  born = linuxIdentity(child.pid);
  assert.equal(born.session, born.pid);
  report.birth = born;
  sampler = new Worker(new URL("./lib/linux-chromium-sampler.mjs", import.meta.url),
    { workerData: { root: born, scheduled: repeated, backing, faults: repeated } });
  sampler.on("error", e => { error = e; });
  sampler.on("message", sample => {
    if (sample.failure || sample.sequence !== samples.length + 1) {
      error = new Error(sample.failure ?? "Missing sequence"); return;
    }
    samples.push(sample);
    regions?.observe(sample, activeJob);
    if (activeJob?.start && !activeJob.cutoff && sample.elapsedMs >= activeJob.start &&
        (!activeJob.end || sample.elapsedMs <= activeJob.end) &&
        (sample.sampleError || sample.privateBytes - report.blank.privateBytes > 250 * MiB)) {
      activeJob.cutoff = sample;
      error = new Error("Missing or over-limit active sample");
    }
    sampler.postMessage(true);
  });
  let cdpPort;
  for (let i = 0; i < 100 && !cdpPort; i++) {
    live();
    try { cdpPort = Number((await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]); }
    catch (e) { if (e.code !== "ENOENT") throw e; await delay(150); }
  }
  assert.ok(cdpPort > 0);
  browser = await chromium.connectOverCDP("http://127.0.0.1:" + cdpPort);
  const context = browser.contexts()[0];
  page = context.pages()[0];
  assert.equal(page.url(), "about:blank");
  report.blank = await settleTree(live, samples);
  if (repeated) {
    lifetimes = await observeMkvWorkerLifetimes({ browser, page, origin, passive: true });
    report.workerLifetimes = lifetimes.record;
  }

  const wanted = new Set(report.served.filter(a => /\.(?:mjs|wasm)$/.test(a.relative)).map(a => "/" + a.relative));
  assert.equal(wanted.size, 2);
  await context.route("**/*", async route => {
    const req = route.request(), u = new URL(req.url());
    if (++report.requests > 256 || u.origin !== origin || req.method() !== "GET" || req.postData() ||
        !(u.href === origin + portal || (!u.search && assets.has(u.pathname)))) {
      report.denied++;
      await route.abort();
    } else {
      wanted.delete(u.pathname);
      await route.continue();
    }
  });
  await context.addInitScript("window.__WITHIN_AUDIO_VALIDATION_CHUNK__=(" + encodeBoundedValidationChunk.toString() + ");");
  await page.goto(origin + portal);
  await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready");
  report.loaded = await settleTree(live, samples);
  await capture("loaded", medianObservation(samples, report.loaded));
  if (repeated) assert.equal(page.workers().length, 1, "Initial loaded worker must be running");
  if (backing) {
    regions = observeRegions(born, medianObservation(samples, report.loaded), report.phases.loaded.witness);
    report.rendererRegions = regions.record;
    report.rendererRegions.helperSha256 = await sha(path.join(root, "scripts/lib/linux-renderer-regions.mjs"));
  }
  if (repeated) report.jobs = [];
  for (let index = 0; index < (repeated ? 3 : 1); index++) {
    if (index) {
      // Keep the original session and both original baselines. No reload,
      // artificial cooldown or rebase between real selected-handle saves.
      assert.equal(await page.evaluate(() => window.__WITHIN_TEST__.getState().workerStatus), "standby");
      await page.getByTestId("file-input").evaluate(el => { el.value = ""; });
      const disk = await statfs(directory);
      assert.ok(disk.bavail * disk.bsize >= scale.requiredDiskBytes - scale.sourceBytes);
      live();
    }
    activeJob = repeated ? { index, phases: {}, sourceSha256: report.sourceSha256, blank: report.blank,
      loaded: report.loaded, pageStart: await page.evaluate(() => performance.timeOrigin) } : report;
    if (repeated) {
      report.jobs.push(activeJob);
      assert.equal(activeJob.pageStart, report.jobs[0].pageStart);
    }
    await save(profile, wanted, activeJob);
    activeJob = null;
  }
}

async function save(profile, wanted, report) {
  report.selection = await selectOwnedLocalBrowserFile(page, source, directory);
  assert.equal(report.selection.selectedFileBytes, scale?.sourceBytes ?? seed.bytes);
  if (repeated && report.index) await page.waitForFunction(() => window.__WITHIN_TEST__.getState().jobState === "idle");
  await page.getByTestId("media-inspection-status").getByText(/These stream facts came from bounded local header reads/)
    .waitFor({ state: "attached", timeout: 10000 });
  await page.getByTestId("format-select").selectOption("mkv-to-mp4");
  const start = Date.now();
  report.start = start;
  try {
    await page.getByTestId("convert-button").click({ timeout: 10000 });
    const state = () => page.evaluate(() => {
      const s = window.__WITHIN_TEST__.getState();
      return ["complete", "error", "cancelled"].includes(s.jobState)
        ? { state: s.jobState, metrics: s.metrics, names: s.batchOutputNames } : null;
    });
    let result;
    do {
      live();
      assert.ok(Date.now() - start < (scale ? 600000 : 60000));
      await delay(scale ? 300 : 20);
      result = await state();
    } while (!result);
    const end = Date.now();
    report.end = end;
    const m = report.metrics = result.metrics;
    await capture("terminal", samples.findLast(s => s.processes), report);
    assert.equal(result.state, "complete");
    assert.deepEqual(result.names, ["within-test-scaled-hevc.mp4"]);
    assert.equal(wanted.size, 0);
    if (!scale) assert.equal(m.inputBytes, seed.bytes);
    assert.deepEqual([m.peakPendingOperations, m.pendingOperations, m.queuedBytes], [1, 0, 0]);
    assert.ok(m.peakWasmMemoryBytes > 0 && m.peakWasmMemoryBytes <= 64 * MiB);
    for (const n of [m.peakQueuedBytes, m.maxWriteChunkBytes, m.maxReadChunkBytes]) assert.ok(n > 0 && n <= MiB);
    const transfer = m.mkvOutputTransfer;
    assert.equal(m.activeWorkerCount, transferred ? 2 : 1);
    if (transferred) assert.deepEqual(transfer.slotWorker, {
      sent: transfer.pipeline.submitted, returned: transfer.pipeline.completed, stopped: true, slotBytes: MiB,
    });
    else assert.equal(transfer.slotWorker, undefined);
    assert.ok(transfer.pipeline.submitted > 1 && transfer.pipeline.completed === transfer.pipeline.submitted);
    assert.equal(transfer.pipeline.completedBytes, transfer.copiedBytes);
    if (repeated) {
      assert.ok(transfer.packing.callbacks > transfer.pipeline.submitted);
      assert.equal(transfer.packing.discardedBytes, 0);
      const input = transfer.minimumReads;
      assert.ok(input.calls > 0 && input.bytes === m.mediaReadBytes && input.waitMs > 0);
      assert.deepEqual([input.allocations, input.short, input.maxBytes], [1, 0, 262144]);
    }
    const binding = await bindScalingMkvOutputValidationBacking(page, profile, result.names[0], m.outputBytes);
    try {
      if (scale) {
        assert.equal(m.outputBytes, scale.outputBytes);
        report.outputSha256 = await hashLocalFile(binding.file);
        verifyScaleSave(scale, report);
        report.completeByteMatch = true;
      } else {
        report.output = await independent(binding.file);
        assert.ok(report.output.format.split(",").includes("mp4"));
        assert.deepEqual(report.output.streams, report.input.streams);
        assert.deepEqual(report.output.payloads, report.input.payloads);
        assert.equal(report.output.pcm, report.input.pcm);
        const options = { cwd: directory, env };
        report.audio = await compareMkvSustainedAac(probeMkvSustainedAac(source, options),
          probeMkvSustainedAac(binding.file, options));
        assert.deepEqual([report.audio.packets, report.audio.initialSkipSamples], [564, 1024]);
        report.video = await compareMkvVideoPackets(probeMkvVideoPackets(source, 0, options),
          probeMkvVideoPackets(binding.file, 0, options), { sourceIndex: 0, outputIndex: 0 });
        assert.equal(report.video.packets, 288);
        report.outputSha256 = await sha(binding.file);
      }
    } finally { await assertOpfsOutputValidationBackingUnchanged(binding); }
    live();
    assert.ok(samples.at(-1).elapsedMs > end);
    const active = samples.filter(s => s.elapsedMs >= start && s.elapsedMs <= end);
    report.activeSamples = active.length;
    report.activeRetries = active.filter(s => s.failedAttempt).length;
    assert.ok(!samples.some(s => s.failedAttempt?.elapsedMs >= start &&
      s.failedAttempt.elapsedMs <= end && s.elapsedMs > end), "Retry crossed the active measurement boundary");
    assert.ok(active.length && active.every(s => s.swapBytes === 0), "Missing or swapped reading");
    report.memory = summarizeProtectedWindow(samples, { start, end }, report.blank.privateBytes);
    assert.equal(report.memory.unavailableSamples, 0);
  } finally {
    report.cleanup = await cancelBrowserConversionBeforeCleanup(page);
    report.end ??= Date.now();
    if (!report.metrics) report.metrics = await page.evaluate(() => window.__WITHIN_TEST__.getState().metrics);
    report.outputRemoved = await page.evaluate(async () => {
      const store = await navigator.storage.getDirectory();
      for await (const [name, handle] of store.entries()) {
        if (name !== "within-test-scaled-hevc.mp4" || handle.kind !== "file") throw new Error("Unexpected entry");
        await store.removeEntry(name);
      }
      return (await store.entries().next()).done;
    });
    assert.ok(report.outputRemoved);
  }
  report.after = await settleTree(live, samples);
  regions?.settled(medianObservation(samples, report.after));
  await capture("after", medianObservation(samples, report.after), report);
  if (repeated) {
    report.idleStatus = await page.evaluate(() => window.__WITHIN_TEST__.getState().workerStatus);
    assert.equal(report.idleStatus, "standby");
    const check = lifetimes.record.phases.at(-1);
    assert.deepEqual(check.readers, []);
    assert.deepEqual(check.realms, []);
    for (const list of [lifetimes.record.targets, lifetimes.record.playwright]) {
      assert.equal(list.length, (report.index + 1) * 3);
      assert.ok(list.every(w => w.closed >= w.born && w.closed <= check.startedAt));
    }
  }
  report.cleanupAboveLoadedMiB = (report.after.privateBytes - report.loaded.privateBytes) / MiB;
  assert.ok(report.cleanupAboveLoadedMiB <= 96);
  assert.equal(await hashLocalFile(source), scale?.sourceSha256 ?? seed.sha256);
  live();
}

function fail(e) { report.failures.push(String(e.stack ?? e).slice(0, 1024)); process.exitCode = 1; }
try { await pilot(); }
catch (e) { fail(e); }
finally {
  try { await sampler?.terminate(); } catch (e) { fail(e); }
  try { await regions?.close(); } catch (e) { fail(e); }
  try { await lifetimes?.close(); } catch (e) { fail(e); }
  try { await closeOwned(); } catch (e) { fail(e); }
  try { await browser?.close(); } catch (e) { fail(e); }
  try {
    if (chromeRuntime) {
      if (born) assert.ok(exited());
      await chromeRuntime.close();
      report.profileRemoved = true;
    }
  } catch (e) { fail(e); }
  try { if (server) report.serverClosed = (await server.close()).ownedRootAbsent; } catch (e) { fail(e); }
  try { await runtime.close(); report.ownedScratchRemoved = true; } catch (e) { fail(e); }
  report.samples = samples.length;
  report.missing = samples.filter(s => s.sampleError).length;
  report.recoveredReads = samples.filter(s => s.failedAttempt).length;
  report.sampleErrors = [...new Set(samples.map(s => s.sampleError).filter(Boolean))].slice(0, 8);
  report.firstBad = samples.find(s => s.sampleError) ?? null;
  report.lastGood = samples.findLast(s => !s.sampleError) ?? null;
  if (scale && process.env.GITHUB_ACTIONS === "true") {
    const ci = process.env.TMPDIR;
    assert.equal(path.dirname(ci), path.join(root, "work"));
    assert.match(path.basename(ci), /^ci-[a-zA-Z0-9]{6}$/);
    const packed = gzipSync(JSON.stringify(samples));
    assert.ok(packed.length <= 16 * MiB);
    report.nativeSha256 = createHash("sha256").update(packed).digest("hex");
    await writeFile(path.join(ci, reportPrefix + "native.json.gz"), packed, { flag: "wx" });
  }
  report.pilotPassed = !report.failures.length;
  if (scale && process.env.GITHUB_ACTIONS === "true") {
    await writeFile(path.join(process.env.TMPDIR, reportPrefix + "report.json"), JSON.stringify(report) + "\n", { flag: "wx" });
  }
  console.log("LINUX_MKV_PILOT " + JSON.stringify(report));
}
