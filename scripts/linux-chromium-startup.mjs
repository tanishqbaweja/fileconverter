// No npm install, app, media, elevated access, service flags or browser options
// that change the sandbox. Fail before the expensive build if Chrome exits.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createOwnedRuntimeScratch } from "./lib/owned-runtime-scratch.mjs";
import { linuxIdentity, linuxTreeSample, linuxBurstTick, scheduledRollups, census, createLinuxCensus } from "./lib/linux-chromium-memory.mjs";

assert.equal(process.platform, "linux");
assert.notEqual(process.getuid(), 0);
// Keep Chromium's temporary SingletonSocket below Linux sun_path limits.
const scratch = await createOwnedRuntimeScratch("ch-");
const profile = path.join(scratch.directory, "p");
const report = { conversion: false, cpuOnly: true, connected: false, scratchRemoved: false };
let child, identity, stderr = "";
const stillOwned = () => {
  if (!identity || child.exitCode !== null || child.signalCode !== null) return false;
  try {
    const current = linuxIdentity(identity.pid);
    return current.startTicks === identity.startTicks && current.session === identity.pid && !current.zombie;
  } catch (e) { if (e.code === "ENOENT") return false; throw e; }
};
try {
  report.socketPathBudget = 107 - Buffer.byteLength(scratch.directory);
  assert.ok(report.socketPathBudget >= 43, "Checkout too deep for Chrome temporary sockets");
  child = spawn("/opt/google/chrome/chrome", ["--headless=new", "--remote-debugging-port=0",
    "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check", "about:blank"],
  { cwd: scratch.directory, env: scratch.env, detached: true, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
  child.stderr.on("data", b => { stderr = (stderr + b).slice(-8192); });
  await once(child, "spawn");
  identity = linuxIdentity(child.pid);
  assert.equal(identity.session, identity.pid);
  const launched = performance.now();
  // This is readiness on a disposable preflight process only. Do not
  // delay the conversion browser or move its first stable blank window.
  while (performance.now() - launched < 45000 && stillOwned()) {
    let port;
    try { port = Number((await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]); }
    catch (e) { if (e.code !== "ENOENT") throw e; }
    if (port > 1024 && port <= 65535) {
      const response = await fetch("http://127.0.0.1:" + port + "/json/version",
        { redirect: "error", signal: AbortSignal.timeout(3000) });
      assert.ok(response.ok);
      report.browser = (await response.json()).Browser;
      report.connected = true;
      break;
    }
    await delay(250);
  }
  report.endpointWaitMs = Math.round(performance.now() - launched);
  assert.ok(report.connected, "No Chrome debugging endpoint");
  const seen = new Set();
  for (let i = 1; i <= 3; i++) {
    await delay(1000);
    assert.ok(stillOwned());
    const row = await linuxTreeSample(identity, seen, i);
    if (row.processes?.length > 1) {
      report.visible = row.processes.length;
      break;
    }
    report.sampleError = row.sampleError;
  }
  assert.ok(report.visible, "Cannot measure the browser tree");
  if (process.env.WITHIN_BLANK_CENSUS === "1") {
    // No work in the page. Observe the same startup interval where
    // both full media controls saw simultaneous process births and exits.
    const start = performance.now();
    const counts = report.census = { samples: 0, firstNull: 0, secondNull: 0, unresolved: 0,
      afterWarmup: 0, missedAfterWarmup: 0, additionalValid: 0, peakProcesses: 0, examples: [] };
    const reader = scheduledRollups();
    const compareCensus = process.env.WITHIN_SCAN_PAIR === "1";
    const scan = compareCensus ? createLinuxCensus() : null;
    if (compareCensus) {
      assert.deepEqual(scan().find(p => p.pid === identity.pid), identity);
      report.censusPair = { sameRollupReader: true, scanIncludesBothMembershipChecks: true };
    }
    const comparison = report.comparison = { order: "ABBA", controlFirst: [], candidateFirst: [],
      changedOrRetriedPairs: 0, controlMissing: 0, candidateMissing: 0 };
    let prior;
    while (performance.now() - start < 76000 && counts.samples < 800) {
      const at = performance.now();
      assert.ok(stillOwned());
      const scheduled = [1, 2].includes(counts.samples % 4);
      let scanMs = 0;
      const measure = () => {
        const t = performance.now();
        try { return scheduled ? scan() : census(); }
        finally { scanMs += performance.now() - t; }
      };
      const sources = compareCensus ? { ...reader, scan: measure } : scheduled ? reader : undefined;
      const row = await linuxBurstTick(identity, seen, ++counts.samples, sources);
      const micros = Math.round(1000 * (performance.now() - at));
      const scanMicros = Math.round(1000 * scanMs);
      const fromStartMs = Math.round(at - start);
      if (row.failedAttempt || row.sampleError) counts.firstNull++;
      if (row.failedAttempt?.failedRetry || row.failedRetry?.sampleError) counts.secondNull++;
      if (row.sampleError) counts.unresolved++;
      else {
        assert.equal(row.processes.reduce((n, p) => n + p.privateBytes, 0), row.privateBytes);
        counts.peakProcesses = Math.max(counts.peakProcesses, row.processes.length);
      }
      if (row.failedAttempt?.failedRetry) counts.additionalValid++;
      if (fromStartMs >= 15000) {
        counts.afterWarmup++;
        if (row.sampleError) {
          counts.missedAfterWarmup++;
          comparison[scheduled ? "candidateMissing" : "controlMissing"]++;
        }
        // For cost only, compare adjacent first-attempt reads of exactly
        // the same births. Count all errors in the gate above regardless.
        const ids = row.processes?.map(p => p.pid + ":" + p.startTicks).join();
        if (row.sequence % 2) prior = { ids, micros, scanMicros, retried: !!row.failedAttempt };
        else if (prior) {
          if (ids && ids === prior.ids && !prior.retried && !row.failedAttempt) {
            if (scheduled) comparison.controlFirst.push([prior.micros, micros, ...(compareCensus ? [prior.scanMicros, scanMicros] : [])]);
            else comparison.candidateFirst.push([micros, prior.micros, ...(compareCensus ? [scanMicros, prior.scanMicros] : [])]);
          } else comparison.changedOrRetriedPairs++;
          prior = undefined;
        }
      }
      if ((row.failedAttempt?.failedRetry || row.sampleError) && counts.examples.length < 32) {
        const original = row.failedAttempt ?? row;
        counts.examples.push({ fromStartMs, sequence: row.sequence, original: original.sampleError,
          second: original.failedRetry?.sampleError ?? null, final: row.finalAttempt?.sampleError ?? null,
          readMs: row.attemptSpanMs ?? row.totalReadMs ?? row.nativeElapsedMs,
          monotonicMs: row.monotonicMs ?? null, privateBytes: row.privateBytes });
      }
      await delay(Math.max(0, 100 - (performance.now() - at)));
    }
    counts.elapsedMs = Math.round(performance.now() - start);
    assert.ok(counts.elapsedMs >= 76000 && counts.afterWarmup >= 500);
    assert.equal(counts.missedAfterWarmup, 0, "Unresolved process churn after browser startup");
  }
} finally {
  report.beforeCleanup = { code: child?.exitCode, signal: child?.signalCode };
  try {
    if (stillOwned()) {
      child.kill("SIGTERM");
      await Promise.race([once(child, "exit"), delay(5000)]);
    }
    assert.ok(!stillOwned());
    report.rootAbsent = true;
    await scratch.close();
    report.scratchRemoved = true;
  } finally {
    // Only fixed categories from Chrome startup, never unfiltered user or launch data.
    const categories = ["Socket path too long", "No usable sandbox", "Failed to move to new namespace", "Operation not permitted",
      "zygote_host_impl_linux", "Unable to open X display", "Permission denied",
      "chrome_crashpad_handler", "Failed to create", "Check failed", "FATAL:", "Trace/breakpoint trap",
      "Could not create a ProcessSingleton", "Missing X server", "error while loading shared libraries"];
    report.causes = categories.filter(c => stderr.toLowerCase().includes(c.toLowerCase()));
    report.fatalLocation = stderr.match(/FATAL:([a-zA-Z0-9_/.-]+:\d+)/)?.[1] ?? null;
    console.log("LINUX_CHROME_STARTUP " + JSON.stringify(report));
  }
}
