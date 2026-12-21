// Check a separate Windows host without user media, changing Chrome settings,
// or generating gigabytes before capacity and the native monitor are known.
import "./lib/hidden-unit-subprocesses.mjs";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { statfs } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";
import { promisify } from "node:util";
import { createOwnedRuntimeScratch } from "./lib/owned-runtime-scratch.mjs";
import { inspectInstalledChromePin } from "./lib/installed-chrome-pin.mjs";
import { inspectStressHostMemory } from "./lib/host-memory-preflight.mjs";
import { startCensusMonitor } from "./lib/windows-census-monitor.mjs";
import { MKV_SCALE_5GB } from "./lib/mkv-large-scaling.mjs";
import { MKV_SCALE_NEAR10GB } from "./lib/mkv-near10gb-scaling.mjs";

assert.equal(process.platform, "win32");
assert.equal(process.arch, "x64");
const runtime = await createOwnedRuntimeScratch("mkv-host-");
let monitor;
try {
  const disk = await statfs(runtime.directory);
  const freeBytes = disk.bavail * disk.bsize;
  const host = await inspectStressHostMemory();
  console.log("WIN_HOST", JSON.stringify({ freeBytes, host, media: false, gpuRequested: false,
    room5: freeBytes >= MKV_SCALE_5GB.requiredDiskBytes,
    roomNear: freeBytes >= MKV_SCALE_NEAR10GB.requiredDiskBytes }));
  assert.ok(host.safeToStart);
  const chrome = await inspectInstalledChromePin();
  console.log("WIN_CHROME", JSON.stringify({ version: chrome.version, library: chrome.library.sha256 }));
  const programs = ["gcc", "make", "mingw32-make", "bash", "git"];
  const versions = await Promise.all(programs.map(async name => {
    try {
      const result = await promisify(execFile)("where.exe", [name], {
        windowsHide: true, env: runtime.env, timeout: 5000, maxBuffer: 8192,
      });
      return [name, result.stdout.trim().split(/\r?\n/)[0]];
    } catch (e) { if (e.code !== 1) throw e; return [name, null]; }
  }));
  console.log("WIN_BUILD_TOOLS", JSON.stringify(Object.fromEntries(versions)));
  // No browser memory inference: observe only this process and the observer.
  monitor = await startCensusMonitor(process.pid, runtime);
  await pause(1250);
  const { samples } = await monitor.drain();
  assert.ok(samples.length >= 10);
  for (const row of samples) {
    assert.ok(!row.sampleError && row.privateBytes > 0 && row.rssBytes > 0);
    for (const pid of [process.pid, monitor.pid]) assert.ok(row.processes.some(p => p.pid === pid));
  }
  console.log("WIN_OBSERVER", JSON.stringify({ samples: samples.length,
    intervalMs: monitor.intervalMs, sha256: monitor.ownershipSummary().generatedSha256 }));
  assert.ok(freeBytes >= MKV_SCALE_5GB.requiredDiskBytes, "Not enough workspace for 5.35 GB gate");
} finally {
  try { await monitor?.close(); } finally { await runtime.close(); }
}
