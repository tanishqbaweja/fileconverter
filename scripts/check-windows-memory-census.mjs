// A/B diagnostics only: no user files, no conversion or release acceptance.
import "./lib/hidden-unit-subprocesses.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { gzipSync } from "node:zlib";
import { chromium } from "playwright";
import { createOwnedRuntimeScratch, finishOwnedCleanup } from "./lib/owned-runtime-scratch.mjs";
import { inspectInstalledChromePin } from "./lib/installed-chrome-pin.mjs";
import { inspectStressHostMemory } from "./lib/host-memory-preflight.mjs";
import { queryReliableProcessIdentity } from "./lib/reliable-owned-identity.mjs";
import { startChromiumMemoryMonitor } from "./lib/birth-aware-chromium-memory.mjs";
import { startCensusMonitor } from "./lib/windows-census-monitor.mjs";
import { compareCensus } from "./lib/windows-census-pair.mjs";
import { queryObservedPidCensus } from "./lib/owned-chromium-cleanup.mjs";
import { cleanupOwnedEdgeChromium as cleanupWithGrace, gracefulCdpExit } from "./lib/graceful-owned-chromium-cleanup.mjs";
import { reconcileChromiumBirths } from "./lib/reconcile-chromium-births.mjs";

const root = path.resolve(import.meta.dirname, ".."), stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
const prefix = "evidence/" + stamp + "-windows-memory-census", sha = data => createHash("sha256").update(data).digest("hex");
const report = { scope: "Paired Windows observers on one fresh Chrome. No media. Not conversion or memory acceptance.",
  publicAcceptance: false, browserServicesDisabled: false, headless: true, failures: [] };
const samples = { census: [], legacy: [] };
let browser, child, identity, runtime, census, legacy;
async function drain() {
  await Promise.all([["census", census], ["legacy", legacy]].map(async ([name, observer]) => {
    const batch = await observer.drain();
    assert.ok(samples[name].length + batch.samples.length <= 1000);
    samples[name].push(...batch.samples);
  }));
}
try {
  report.host = await inspectStressHostMemory(); assert.ok(report.host.safeToStart);
  report.browser = await inspectInstalledChromePin();
  runtime = await createOwnedRuntimeScratch("browser-census-");
  const profile = path.join(runtime.directory, "profile");
  const args = ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check", "about:blank"];
  child = spawn(report.browser.launcher.path, args, { cwd: root, env: runtime.env, windowsHide: true, stdio: "ignore" });
  child.on("error", e => report.failures.push(String(e)));
  report.browserBirth = identity = await queryReliableProcessIdentity(child.pid);
  assert.ok(identity);
  await writeFile(path.join(runtime.directory, "launch.json"), JSON.stringify({ identity, args, windowsHide: true }), { flag: "wx" });
  const started = await Promise.allSettled([
    startCensusMonitor(child.pid, runtime).then(value => { census = value; }),
    startChromiumMemoryMonitor(child.pid, runtime.directory, 100).then(value => { legacy = value; }),
  ]);
  for (const item of started) if (item.status === "rejected") throw item.reason;
  const [port] = (await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split(/\r?\n/);
  assert.match(port, /^\d{1,5}$/);
  browser = await chromium.connectOverCDP("http://127.0.0.1:" + port);
  await pause(1800);
  await drain();
  const contexts = [];
  report.pages = [];
  for (let i = 0; i < 4; i++) {
    const context = await browser.newContext();
    contexts.push(context);
    const page = await context.newPage();
    await page.goto("data:text/html,<p>Local observer control</p>");
    const bytes = await page.evaluate(() => {
      window.observerControl = new Uint8Array(16 * 1024 * 1024);
      window.observerControl.fill(173);
      return window.observerControl.byteLength;
    });
    report.pages.push(bytes);
  }
  const start = Date.now();
  await pause(3400);
  report.hold = { start, end: Date.now() };
  await drain();
  await Promise.all(contexts.map(c => c.close()));
  report.releasedAt = Date.now();
  // Both old failures were ~33 seconds after root birth. Include that window
  // regardless of the actual updater population. Drain before either queue fills.
  const until = Date.parse(identity.createdAt) + 45000;
  while (Date.now() < until) {
    await pause(Math.min(8000, Math.max(0, until - Date.now())));
    await drain();
  }
  report.census = census.ownershipSummary();
  report.legacy = legacy.ownershipSummary();
  const d = report.diagnostics = compareCensus(samples, child.pid, report.hold);
  assert.ok(d.censusSamples >= 600 && d.censusGaps.length === 0, "Incomplete census");
  assert.ok(d.holds >= 10 && d.identicalMembers >= 200 && d.compared > 1000);
  assert.ok(d.exactPrivate > d.compared * 0.7 && d.exactRss > d.compared * 0.7);
  assert.deepEqual(d.bracketedMissing, []);
  const during = samples.census.filter(s => Date.parse(s.timestamp) >= start && Date.parse(s.completedAt) <= report.hold.end);
  const after = samples.census.find(s => Date.parse(s.timestamp) >= report.releasedAt + 2000);
  const released = during[0].processes.filter(p => !after.processes.some(row => row.pid === p.pid && row.creationFileTime === p.creationFileTime));
  report.departingBytes = released.reduce((n, p) => n + p.privateBytes, 0);
  assert.ok(released.length >= 4 && report.departingBytes >= 64 * 1048576);
} catch (e) { report.failures.push(String(e.stack ?? e).slice(0, 1200)); }
finally {
  try {
    await finishOwnedCleanup([() => census?.close(), () => legacy?.close(), async () => {
      if (!identity) { assert.ok(!child || child.exitCode !== null); return; }
      const rows = [...samples.legacy, ...samples.census];
      const observedPids = [...new Set([identity.pid, ...rows.flatMap(s => (s.processes ?? []).map(p => p.pid))])];
      report.browserCleanup = await cleanupWithGrace({ identity, observedPids,
        requestGracefulClose: gracefulCdpExit(browser), disconnect: async () => { await browser?.close(); } });
      const current = await queryObservedPidCensus(observedPids);
      if (!rows.length) {
        // Startup errors can precede the first drain. The launch receipt
        // and an independently absent root suffice only to remove scratch.
        assert.equal(report.browserCleanup.status, "owned-observed-pids-absent");
        assert.deepEqual(current, []);
        report.noSampleRootGone = true;
        return;
      }
      report.birthCleanup = reconcileChromiumBirths({ identity, observedPids, samples: rows, current });
      assert.ok(report.birthCleanup.allObservedBirthsAbsent);
    }]);
  } catch (e) { report.failures.push(String(e.stack ?? e).slice(0, 1024)); }
  try {
    assert.ok(!child || report.birthCleanup?.allObservedBirthsAbsent || report.noSampleRootGone);
    await runtime?.close(); report.ownedRuntimeRemoved = Boolean(runtime);
  } catch (e) { report.failures.push(String(e)); }
  const packed = gzipSync(JSON.stringify(samples));
  report.archive = { file: prefix + "-native.json.gz", sha256: sha(packed) };
  report.status = report.failures.length ? "failed-census-control" : "passed-paired-census-no-media";
  await writeFile(path.join(root, report.archive.file), packed, { flag: "wx" });
  await writeFile(path.join(root, prefix + ".json"), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ prefix, status: report.status, failures: report.failures, counts: report.diagnostics }));
  if (report.failures.length) process.exitCode = 1;
}
