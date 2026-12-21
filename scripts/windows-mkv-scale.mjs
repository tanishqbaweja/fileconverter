// Stock Windows Chrome; synthetic, never a replacement for the local hold.
import "./lib/hidden-unit-subprocesses.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { readFile, readdir, realpath, statfs, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { gzipSync } from "node:zlib";
import { chromium } from "playwright";
import { startOwnedProductionTestServer } from "./lib/owned-production-test-server.mjs";
import { createOwnedRuntimeScratch } from "./lib/owned-runtime-scratch.mjs";
import { inspectStressHostMemory } from "./lib/host-memory-preflight.mjs";
import { inspectInstalledChromePin, assertInstalledChromePinsEqual } from "./lib/installed-chrome-pin.mjs";
import { queryReliableProcessIdentity } from "./lib/reliable-owned-identity.mjs";
import { cleanupOwnedEdgeChromium, gracefulCdpExit } from "./lib/graceful-owned-chromium-cleanup.mjs";
import { queryObservedPidCensus } from "./lib/owned-chromium-cleanup.mjs";
import { reconcileChromiumBirths } from "./lib/reconcile-chromium-births.mjs";
import { startCensusMonitor } from "./lib/windows-census-monitor.mjs";
import { createChromiumBurstRoleWitness } from "./lib/chromium-burst-role-witness.mjs";
import { observeMkvWorkerLifetimes } from "./lib/mkv-worker-lifetimes.mjs";
import { stagePrivateMkvStaticPackage, verifyPrivateMkvStaticAssets, verifyServedMkvConverterPage } from "./lib/mkv-static-package.mjs";
import { generateWindowsInput } from "./lib/windows-mkv-generator.mjs";
import { hashLocalFile } from "./lib/linux-mkv-scale.mjs";
import { settleTree } from "./lib/protected-mkv-mov.mjs";
import { selectOwnedLocalBrowserFile } from "./lib/select-owned-local-browser-file.mjs";
import { encodeBoundedValidationChunk } from "./lib/bounded-validation-chunk.mjs";
import { bindScalingMkvOutputValidationBacking, assertOpfsOutputValidationBackingUnchanged } from "./lib/opfs-output-validation-backing.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./lib/cancel-browser-conversion-before-cleanup.mjs";
import { checkWindow, checkSave, checkRetirement } from "./lib/windows-mkv-gates.mjs";
import { verifiedFive } from "./lib/windows-mkv-five-proof.mjs";

const root = path.resolve(import.meta.dirname, ".."), ci = process.env.TMPDIR;
assert.equal(process.platform, "win32");
assert.equal(process.env.GITHUB_ACTIONS, "true");
assert.equal(path.dirname(ci), path.join(root, "work"));
assert.match(path.basename(ci), /^ci-[a-zA-Z0-9]{6}$/);
assert.equal(await realpath(ci), ci);
const size = process.env.WITHIN_WINDOWS_SCALE;
assert.ok(["5gb", "near10gb"].includes(size));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const MiB = 1048576;
const portal = "/?test=1&directory=1&mkv-direct=pipeline-transfer";
const report = { head: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID, size,
  syntheticOnly: true, publicAcceptance: false, localFailureOverridden: false, browserServicesDisabled: false,
  nativeConversion: false, gpuRequested: false, headless: true, generator: {}, sessions: [], failures: [] };
const journal = [];
const fail = e => {
  report.failures.push(String(e.stack ?? e).slice(0, 1800));
  console.error("WIN_MKV_FAILURE", String(e.message ?? e).slice(0, 420), String(e.stack).split("\n").find(s => s.includes("windows-mkv-")));
  process.exitCode = 1;
};
let runtime, server, source, plan, assets;

async function prepare() {
  runtime = await createOwnedRuntimeScratch("mkv-static-delivery-");
  const { directory, env } = runtime;
  const receipt = await readFile(path.join(root, "evidence/2026-12-21T07-27-47-265Z-mkv-transfer-small.json"));
  report.recovery = sha(receipt);
  assert.equal(report.recovery, "c7567132d63a1496fba6f43b1f9d7d492a3e9296a797a0d7fb55d96633699e3a");
  const recovery = JSON.parse(receipt);
  const [arm] = recovery.arms;
  assert.deepEqual(arm.cases.map(c => c.state), ["complete", "cancelled", "complete", "error", "complete"]);
  const pins = Object.entries(recovery.sourcePins).filter(([k]) => /^(workers|lib|app)\//.test(k));
  assert.equal(pins.length, 16);
  for (const [file, digest] of pins) assert.equal(await hashLocalFile(path.join(root, file)), digest, file);
  report.browser = await inspectInstalledChromePin();
  const staged = await stagePrivateMkvStaticPackage({ root, directory });
  const probe = createServer();
  probe.listen(0, "127.0.0.1"); await once(probe, "listening");
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  server = await startOwnedProductionTestServer({ root, directory, env, port, useOwnedMkvPackage: true });
  report.served = await verifyPrivateMkvStaticAssets(server.baseURL, staged);
  report.page = await verifyServedMkvConverterPage(root, server.baseURL);
  assert.equal(report.page.sha256, arm.productionPageBinding.sha256);
  const client = path.join(directory, "site", "client");
  assets = new Set((await readdir(client, { recursive: true })).map(f => "/" + f.replaceAll("\\", "/")));
  report.workers = [arm.releaseWorker, arm.fileWorker].map(({ asset, sha256 }) => ({ asset, sha256 }));
  for (const w of report.workers) {
    assert.ok(assets.has(w.asset));
    assert.equal(await hashLocalFile(path.join(client, w.asset.slice(1))), w.sha256);
  }
  console.log("WIN_STATIC verified", report.page.sha256);
  if (size === "near10gb") {
    const proof = report.prior = await verifiedFive();
    assert.equal(proof.browser.version, report.browser.version);
    for (const file of ["launcher", "library"]) assert.equal(proof.browser[file].sha256, report.browser[file].sha256);
    assert.equal(proof.page, report.page.sha256);
    assert.deepEqual(proof.workers, report.workers);
    assert.equal(proof.recovery, report.recovery);
    const { bavail, bsize } = await statfs(directory);
    assert.ok(bavail * bsize >= 28 * 1024 ** 3);
  }
  ({ source, plan } = await generateWindowsInput(runtime, size, report.generator));
  if (report.prior) assert.equal(report.generator.revision, report.prior.generator);
  report.plan = plan;
}

async function session(count) {
  const run = { count, jobs: [], requests: 0, denied: 0, errors: [] };
  report.sessions.push(run);
  const samples = [];
  journal.push(samples);
  const rt = await createOwnedRuntimeScratch("ch-");
  const profile = path.join(rt.directory, "p");
  let child, browser, monitor, timer, pending, error, roles, witnesses, lifetimes, page;
  const live = () => {
    if (error) throw error;
    assert.equal(run.denied, 0);
    assert.deepEqual(run.errors, []);
    assert.equal(child.exitCode, null);
    assert.equal(child.signalCode, null);
  };
  const drain = () => pending ??= (async () => {
    const batch = await monitor.drain();
    assert.ok(samples.length + batch.samples.length <= 10000, "Finite 50 ms journal full");
    samples.push(...batch.samples);
    const active = time => run.jobs.some(j => j.start && time >= j.start && (!j.end || time <= j.end));
    witnesses?.observe(batch.samples, active);
    for (const row of batch.samples) {
      if (!active(Date.parse(row.timestamp))) continue;
      if (row.sampleError || row.privateBytes === null || row.privateBytes - run.blank.privateBytes > 250 * MiB) {
        run.cutoff ??= row.sequence;
        error ??= new Error("Missing or over-limit Windows reading at " + row.sequence);
      }
    }
  })().finally(() => { pending = null; });
  const check = async () => { await drain(); live(); };
  const capture = async phase => {
    const snapshot = await lifetimes.capture(phase);
    snapshot.storage = await page.evaluate(async () => {
      const { usage, quota } = await navigator.storage.estimate();
      return { usage, quota };
    });
    return snapshot;
  };
  try {
    run.host = await inspectStressHostMemory();
    assert.ok(run.host.safeToStart);
    const args = ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
      "--no-first-run", "--no-default-browser-check", "about:blank"];
    child = spawn(report.browser.launcher.path, args, { cwd: root, env: rt.env, windowsHide: true, stdio: "ignore" });
    child.on("error", e => { error ??= e; });
    await once(child, "spawn");
    run.identity = await queryReliableProcessIdentity(child.pid);
    assert.ok(run.identity && run.identity.parentPid === process.pid);
    await writeFile(path.join(rt.directory, "launch.json"), JSON.stringify({ identity: run.identity, args }), { flag: "wx" });
    monitor = await startCensusMonitor(child.pid, rt);
    if (report.prior) assert.equal(monitor.ownershipSummary().generatedSha256, report.prior.monitor);
    timer = setInterval(() => drain().catch(e => { error ??= e; }), 200);
    let port, debug;
    for (let attempt = 0; attempt < 45 && !port; attempt++) {
      live();
      try { [port, debug] = (await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).trim().split(/\r?\n/); }
      catch (e) { if (e.code !== "ENOENT") throw e; await pause(250); }
    }
    assert.match(port, /^\d{1,5}$/);
    assert.match(debug, /^\/devtools\/browser\/[a-f0-9-]+$/);
    browser = await chromium.connectOverCDP("http://127.0.0.1:" + port);
    const [context] = browser.contexts();
    [page] = context.pages();
    assert.equal(page.url(), "about:blank");
    run.blank = await settleTree(check, samples);
    roles = await browser.newBrowserCDPSession();
    witnesses = createChromiumBurstRoleWitness({ rootPid: child.pid,
      blankRow: samples.find(s => s.timestamp === run.blank.lastTimestamp),
      query: () => roles.send("SystemInfo.getProcessInfo") });
    const origin = server.baseURL;
    lifetimes = await observeMkvWorkerLifetimes({ browser, page, origin, socketUrl: "ws://127.0.0.1:" + port + debug });
    run.workers = lifetimes.record;
    const wanted = new Set(report.served.filter(a => /\.(?:mjs|wasm)$/.test(a.relative)).map(a => "/" + a.relative));
    assert.equal(wanted.size, 2);
    page.on("pageerror", e => { if (run.errors.length < 5) run.errors.push(String(e).slice(0, 256)); });
    await context.route("**/*", async route => {
      const req = route.request(), u = new URL(req.url());
      if (++run.requests > 256 || u.origin !== origin || req.method() !== "GET" || req.postData() ||
          !(u.href === origin + portal || (!u.search && assets.has(u.pathname)))) {
        run.denied++;
        await route.abort();
      } else {
        wanted.delete(u.pathname);
        await route.continue();
      }
    });
    await context.addInitScript("window.__WITHIN_AUDIO_VALIDATION_CHUNK__=(" + encodeBoundedValidationChunk.toString() + ");");
    await page.goto(origin + portal);
    await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready");
    run.loaded = await settleTree(check, samples);
    await capture("loaded");
    assert.equal(page.workers().length, 1);

    for (let index = 0; index < count; index++) {
      const disk = await statfs(rt.directory);
      assert.ok(disk.bavail * disk.bsize >= plan.requiredDiskBytes - plan.sourceBytes);
      if (index) await page.getByTestId("file-input").evaluate(el => { el.value = ""; });
      const job = { index, pageStart: await page.evaluate(() => performance.timeOrigin),
        sourceSha256: report.generator.sourceSha256 };
      run.jobs.push(job);
      assert.equal(job.pageStart, run.jobs[0].pageStart);
      job.selection = await selectOwnedLocalBrowserFile(page, source, runtime.directory);
      assert.equal(job.selection.selectedFileBytes, plan.sourceBytes);
      if (index) await page.waitForFunction(() => window.__WITHIN_TEST__.getState().jobState === "idle");
      await page.getByTestId("media-inspection-status").getByText(/These stream facts came from bounded local header reads/)
        .waitFor({ state: "attached", timeout: 10000 });
      await page.getByTestId("format-select").selectOption("mkv-to-mp4");
      await check();
      const phase = suffix => capture(index + 1 + "-" + suffix);
      job.start = Date.now();
      try {
        await page.getByTestId("convert-button").click({ timeout: 10000 });
        let result;
        for (;;) {
          live();
          assert.ok(Date.now() - job.start < 600000);
          await pause(250);
          result = await page.evaluate(() => {
            const { jobState, metrics, batchOutputNames } = window.__WITHIN_TEST__.getState();
            return ["complete", "error", "cancelled"].includes(jobState)
              ? { state: jobState, metrics, names: batchOutputNames } : { output: metrics?.outputBytes };
          });
          if (result.state) break;
          if (!job.writing && result.output > MiB) {
            job.writing = result.output;
            await phase("writing");
          }
        }
        job.end = Date.now();
        job.metrics = result.metrics;
        await phase("terminal");
        assert.equal(result.state, "complete");
        assert.deepEqual(result.names, ["within-test-scaled-hevc.mp4"]);
        assert.equal(wanted.size, 0);
        await check();
        const binding = await bindScalingMkvOutputValidationBacking(page, profile, result.names[0], job.metrics.outputBytes);
        try {
          job.outputSha256 = await hashLocalFile(binding.file);
          checkSave(plan, job);
          job.completeByteMatch = true;
        } finally { await assertOpfsOutputValidationBackingUnchanged(binding); }
        await check();
        job.memory = checkWindow(samples, job, run.blank);
      } finally {
        job.cleanup = await cancelBrowserConversionBeforeCleanup(page);
        job.end ??= Date.now();
        job.metrics ??= await page.evaluate(() => window.__WITHIN_TEST__.getState().metrics);
        job.outputRemoved = await page.evaluate(async () => {
          const dir = await navigator.storage.getDirectory();
          for await (const [name, h] of dir.entries()) {
            if (name !== "within-test-scaled-hevc.mp4" || h.kind !== "file") throw new Error("Unexpected storage entry");
            await dir.removeEntry(name);
          }
          return (await dir.entries().next()).done;
        });
        assert.ok(job.outputRemoved);
      }
      job.after = await settleTree(check, samples);
      await phase("cleanup");
      job.idleStatus = await page.evaluate(() => window.__WITHIN_TEST__.getState().workerStatus);
      checkRetirement(run.workers, index);
      assert.equal(job.idleStatus, "standby");
      job.cleanupAboveLoadedMiB = (job.after.privateBytes - run.loaded.privateBytes) / MiB;
      assert.ok(job.cleanupAboveLoadedMiB <= 96);
      assert.equal(await hashLocalFile(source), plan.sourceSha256);
      await check();
      console.log("WIN_SAVE verified", count, index, job.metrics.elapsedMs, job.memory.incrementalPrivateMiB, job.cleanupAboveLoadedMiB);
    }
  } finally {
    clearInterval(timer);
    const finish = async fn => { try { await fn(); } catch (e) { fail(e); } };
    await finish(async () => {
      if (!monitor) return;
      await pending;
      await drain();
      run.census = monitor.ownershipSummary();
    });
    await finish(async () => { run.roles = witnesses?.close(); });
    await finish(() => roles?.detach());
    await finish(() => lifetimes?.close());
    await finish(() => monitor?.close());
    await finish(async () => {
      if (!child?.pid) return;
      assert.ok(run.identity, "Missing owned launch birth");
      const observedPids = [...new Set([child.pid, ...samples.flatMap(s => (s.processes ?? []).map(p => p.pid))])];
      run.cleanup = await cleanupOwnedEdgeChromium({ identity: run.identity, observedPids,
        requestGracefulClose: gracefulCdpExit(browser), disconnect: async () => { await browser?.close(); } });
      const remaining = await queryObservedPidCensus(observedPids);
      if (samples.some(s => s.processes)) {
        run.birthCleanup = reconcileChromiumBirths({ identity: run.identity, observedPids, samples, current: remaining });
        assert.ok(run.birthCleanup.allObservedBirthsAbsent);
      } else {
        assert.equal(run.cleanup.status, "owned-observed-pids-absent");
        assert.deepEqual(remaining, []);
      }
      run.closed = true;
    });
    if (!child?.pid || run.closed) await finish(async () => { await rt.close(); run.profileRemoved = true; });
    await finish(async () => assertInstalledChromePinsEqual(report.browser, await inspectInstalledChromePin()));
  }
  if (error) throw error;
  assert.deepEqual(report.failures, []);
  assert.equal(run.denied, 0);
  assert.deepEqual(run.errors, []);
  for (const job of run.jobs) assert.deepEqual(job.memory, checkWindow(samples, job, run.blank));
}

try {
  await prepare();
  await session(3);
  await session(1);
  assert.notDeepEqual(report.sessions[0].identity, report.sessions[1].identity);
} catch (e) { fail(e); }
finally {
  try { if (server) report.serverClosed = (await server.close()).ownedRootAbsent; } catch (e) { fail(e); }
  try { if (runtime) { await runtime.close(); report.scratchRemoved = true; } } catch (e) { fail(e); }
  if (!report.failures.length && (!report.serverClosed || !report.scratchRemoved)) fail(new Error("Incomplete cleanup"));
  report.passed = report.failures.length === 0;
  const packed = gzipSync(JSON.stringify(journal));
  assert.ok(packed.length <= 32 * MiB);
  report.nativeSha256 = sha(packed);
  await writeFile(path.join(ci, "windows-mkv-native.json.gz"), packed, { flag: "wx" });
  await writeFile(path.join(ci, "windows-mkv-report.json"), JSON.stringify(report) + "\n", { flag: "wx" });
}
