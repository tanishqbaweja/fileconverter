// Render diagnostic only. Deliberately never dispatches a conversion start.
import "./lib/hidden-unit-subprocesses.mjs";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { access, readFile, statfs, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import { chromium } from "playwright";
import { currentBraveMkvProductionRecovery, assertMkvRecoveryPage } from "./lib/mkv-current-production-recovery.mjs";
import { readBuiltMkvConverterPage } from "./lib/mkv-static-package.mjs";
import { inspectInstalledChromePin, assertInstalledChromePinsEqual } from "./lib/installed-chrome-pin.mjs";
import { queryProcessIdentity, observeOwnedProcessExit } from "./lib/owned-process-exit-observation.mjs";
import { inspectStressHostMemory } from "./lib/host-memory-preflight.mjs";
import { createOwnedRuntimeScratch, finishOwnedCleanup } from "./lib/owned-runtime-scratch.mjs";
import { startOwnedProductionTestServer } from "./lib/owned-production-test-server.mjs";

assert.equal(process.platform, "win32"); assert.equal(process.argv.length, 2);
const root = path.resolve(import.meta.dirname, ".."), run = promisify(execFile);
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const fixture = "fixtures/media/within-test-synthetic-hevc-aac.mkv";
const report = { schemaVersion: 1, status: "running", startedAt: new Date().toISOString(), scope: "Production root render work under an identical synthetic progress-only sequence. No conversion dispatched, no process memory, throughput, or release acceptance.", arms: [], failures: [] };
let runtime;

function installRenderCensus() {
  const census = { rootCommits: 0, converterRenders: 0, enabled: false, held: null, starts: 0, identified: 0 };
  window.__progressRenderCensus = census;
  let rendererId = 0;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    inject() { return ++rendererId; },
    onCommitFiberRoot(_id, root) {
      if (!census.enabled) return;
      census.rootCommits++;
      const main = document.querySelector("main");
      // Inspect the committed fiber, not the possibly stale host back-pointer.
      let node = root.current, walked = 0;
      while (node && ++walked <= 4096) {
        if (node.type === "main" && node.stateNode === main && main?.querySelector("#converter")) {
          const parent = node.return;
          if (parent?.tag === 0 && parent.memoizedState) {
            census.identified++;
            if (parent.flags & 1) census.converterRenders++; // React PerformedWork
          }
          return;
        }
        if (node.child) { node = node.child; continue; }
        while (node && !node.sibling) node = node.return;
        node = node?.sibling;
      }
    },
  };
  const post = Worker.prototype.postMessage;
  Worker.prototype.postMessage = function (message, ...rest) {
    if (message?.type !== "start") return Reflect.apply(post, this, [message, ...rest]);
    census.starts++;
    // Never send this start or retain its File, destination, or full object.
    census.held = { worker: this, jobId: message.jobId, profileId: message.profileId };
  };
}

async function observe(label) {
  const arm = { label, page: await readBuiltMkvConverterPage(root), requests: 0, forbiddenRequests: 0 };
  report.arms.push(arm);
  const armRuntime = await createOwnedRuntimeScratch(`progress-render-${label}-`);
  let server, context, identity;
  try {
    const probe = createServer();
    const port = await new Promise((resolve, reject) => { probe.once("error", reject); probe.listen(0, "127.0.0.1", () => {
      const address = probe.address(); probe.close(error => error ? reject(error) : resolve(address.port));
    }); });
    server = await startOwnedProductionTestServer({ root, directory: armRuntime.directory, env: armRuntime.env, port });
    context = await chromium.launchPersistentContext(path.join(armRuntime.directory, "profile"), {
      executablePath: report.browser.launcher.path, headless: true, env: armRuntime.env, serviceWorkers: "block",
    });
    const session = await context.browser().newBrowserCDPSession();
    try {
      const rows = (await session.send("SystemInfo.getProcessInfo")).processInfo.filter(row => row.type === "browser");
      assert.equal(rows.length, 1); identity = await queryProcessIdentity(Number(rows[0].id)); assert.ok(identity);
    } finally { await session.detach(); }
    context.on("request", request => {
      arm.requests++;
      if (!request.url().startsWith(server.baseURL + "/") || request.method() !== "GET" || request.postData() !== null) arm.forbiddenRequests++;
    });
    await context.addInitScript(installRenderCensus);
    const page = context.pages()[0] ?? await context.newPage();
    const bundle = page.waitForResponse(response => response.url() === `${server.baseURL}/${arm.page.relative}`);
    assert.equal((await page.goto(`${server.baseURL}/?test=1&directory=1&mkv-direct=1`)).status(), 200);
    assert.equal(sha(await (await bundle).body()), arm.page.sha256);
    await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready");
    await page.getByTestId("file-input").setInputFiles(path.join(root, fixture));
    await page.getByTestId("media-inspection-status").getByText(/These stream facts came from bounded local header reads/).waitFor({ state: "attached" });
    await page.getByTestId("format-select").selectOption("mkv-to-mp4");
    await page.getByTestId("convert-button").click();
    await page.waitForFunction(() => window.__progressRenderCensus.held && window.__WITHIN_TEST__.getState().jobState === "running");
    arm.sequence = await page.evaluate(async () => {
      const c = window.__progressRenderCensus, { worker, jobId, profileId } = c.held;
      const paint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await paint();
      c.enabled = true;
      const metrics = window.__WITHIN_TEST__.getState().metrics;
      const checks = [];
      for (let i = 1; i <= 32; i++) {
        worker.dispatchEvent(new MessageEvent("message", { data: { type: "progress", jobId, phase: `Diagnostic sample ${i}`,
          metrics: { ...metrics, inputBytes: 1024 * i, mediaReadBytes: 1024 * i, outputBytes: 0, elapsedMs: 125 * i,
            mediaProcessedUs: 125000 * i, mediaDurationUs: 8000000 } } }));
        await paint();
        const phase = document.querySelector(".progress-topline strong")?.textContent;
        const percent = document.querySelector(".progress-topline span")?.textContent;
        const read = [...document.querySelectorAll(".live-metrics dt")].find(node => node.textContent === "Read (includes rereads)")?.nextElementSibling?.textContent;
        const state = window.__WITHIN_TEST__.getState();
        checks.push([phase, percent, read, state.metrics.mediaReadBytes]);
        if (phase !== `Diagnostic sample ${i}` || state.metrics.outputBytes !== 0) throw new Error("Unexpected synthetic progress display");
      }
      c.enabled = false;
      return { startsHeld: c.starts, profileId, rootCommits: c.rootCommits, converterRenders: c.converterRenders, identified: c.identified, checks };
    });
    assert.equal(arm.sequence.startsHeld, 1); assert.equal(arm.sequence.profileId, "mkv-to-mp4");
    assert.equal(arm.sequence.identified, arm.sequence.rootCommits);
    assert.ok(arm.sequence.rootCommits >= 32);
    assert.equal(arm.forbiddenRequests, 0);
  } finally {
    try {
      await finishOwnedCleanup([async () => {
        await context?.close();
        if (identity) { arm.chromeCleanup = await observeOwnedProcessExit(identity); assert.equal(arm.chromeCleanup.status, "owned-identity-absent"); }
      }, async () => {
        if (server) { arm.serverCleanup = await server.close(); assert.equal(arm.serverCleanup.ownedRootAbsent, true); }
      }]);
    } finally {
      await armRuntime.close(); await assert.rejects(access(armRuntime.directory), { code: "ENOENT" }); arm.ownedRuntimeRemoved = true;
    }
  }
}

try {
  const disk = await statfs(root); assert.ok(disk.bavail * disk.bsize >= 1024 ** 3);
  assert.ok((await inspectStressHostMemory()).safeToStart);
  const controlBytes = await readFile(currentBraveMkvProductionRecovery.file);
  assert.equal(sha(controlBytes), currentBraveMkvProductionRecovery.sha256);
  const control = JSON.parse(controlBytes);
  assertMkvRecoveryPage(await readBuiltMkvConverterPage(root), { page: control.arms[0].productionPageBinding });
  report.baselinePageSource = { file: currentBraveMkvProductionRecovery.file, sha256: currentBraveMkvProductionRecovery.sha256 };
  report.browser = await inspectInstalledChromePin();
  runtime = await createOwnedRuntimeScratch("progress-render-isolation-");
  report.executedHead = (await run("git", ["rev-parse", "HEAD"], { cwd: root, env: runtime.env, windowsHide: true })).stdout.trim();
  report.sourcePins = Object.fromEntries(await Promise.all([
    "scripts/check-progress-render-isolation.mjs", "app/converter/ConverterApp.tsx", "app/converter/LiveConversionProgress.tsx",
    "app/converter/conversion-display.ts", "lib/converter-telemetry.ts", fixture,
  ].map(async name => [name, sha(await readFile(path.join(root, name)))])));
  await observe("control");
  assert.ok(report.arms[0].sequence.converterRenders >= 32);
  await run(process.execPath, ["scripts/run-vinext.mjs", "build"], { cwd: root, env: runtime.env, windowsHide: true, timeout: 120000, maxBuffer: 131072 });
  report.candidateBuildPassed = true;
  await observe("candidate");
  const [before, after] = report.arms;
  assert.notEqual(before.page.sha256, after.page.sha256);
  assert.deepEqual(after.sequence.checks, before.sequence.checks);
  assert.equal(after.sequence.converterRenders, 0);
  assertInstalledChromePinsEqual(report.browser, await inspectInstalledChromePin());
  report.status = "passed-progress-render-isolation-not-conversion-acceptance";
} catch (error) {
  report.status = "failed-not-acceptance";
  report.failures.push(String(error.stack ?? error).slice(0, 6000)); process.exitCode = 1;
} finally {
  try { if (runtime) { await runtime.close(); await assert.rejects(access(runtime.directory), { code: "ENOENT" }); report.ownedRuntimeRemoved = true; } }
  catch (error) { report.failures.push(String(error.stack ?? error).slice(0, 6000)); report.status = "failed-not-acceptance"; process.exitCode = 1; }
  const file = `evidence/${report.startedAt.replaceAll(/[:.]/g, "-")}-progress-render-isolation.json`;
  await writeFile(path.join(root, file), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ file, status: report.status, arms: report.arms.map(a => [a.label, a.sequence?.converterRenders]), failures: report.failures }));
}
