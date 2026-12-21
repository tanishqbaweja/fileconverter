// No npm install, app, media, elevated access, service flags or browser options
// that change the sandbox. Fail before the expensive build if Chrome exits.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createOwnedRuntimeScratch } from "./lib/owned-runtime-scratch.mjs";
import { linuxIdentity, linuxTreeSample } from "./lib/linux-chromium-memory.mjs";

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
  for (let i = 0; i < 60 && stillOwned(); i++) {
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
