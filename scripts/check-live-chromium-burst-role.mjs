// Headless role-observer control only. No app, media, or acceptance baseline.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { gzipSync } from "node:zlib";
import { chromium } from "playwright";
import { createChromiumBurstRoleWitness } from "./lib/chromium-burst-role-witness.mjs";
import { createOwnedRuntimeScratch, finishOwnedCleanup } from "./lib/owned-runtime-scratch.mjs";
import { inspectInstalledChromePin } from "./lib/installed-chrome-pin.mjs";
import { inspectStressHostMemory } from "./lib/host-memory-preflight.mjs";
import { queryReliableProcessIdentity } from "./lib/reliable-owned-identity.mjs";
import { startChromiumMemoryMonitor } from "./lib/birth-aware-chromium-memory.mjs";
import { cleanupOwnedChromium } from "./lib/owned-chromium-cleanup.mjs";

const root = path.resolve(import.meta.dirname, ".."), stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
const prefix = `evidence/${stamp}-chromium-live-burst-role`, sha = bytes => createHash("sha256").update(bytes).digest("hex");
const report = { status: "failed-live-role-control", scope: "No-media live renderer role witness with a reduced diagnostic trigger only", headless: true,
  browserServicesDisabled: false, conversions: 0, protectedFileRead: false, acceptanceMetric: false, failures: [] };
let runtime, child, identity, browser, session, monitor, witness, active = false;
const samples = [];
async function drain() {
  if (!monitor) return;
  const batch = await monitor.drain();
  assert.equal(batch.overflow, false);
  assert.ok(samples.length + batch.samples.length <= 400);
  samples.push(...batch.samples); witness?.observe(batch.samples, () => active);
}
try {
  const sources = ["scripts/check-live-chromium-burst-role.mjs", "scripts/lib/chromium-burst-role-witness.mjs", "scripts/lib/birth-aware-chromium-memory.mjs"];
  report.sourcePins = Object.fromEntries(await Promise.all(sources.map(async file => [file, sha(await readFile(path.join(root, file)))])));
  report.host = await inspectStressHostMemory(); assert.equal(report.host.safeToStart, true);
  report.browser = await inspectInstalledChromePin();
  runtime = await createOwnedRuntimeScratch("browser-live-role-");
  const profile = path.join(runtime.directory, "profile");
  const args = ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "about:blank"];
  child = spawn(report.browser.launcher.path, args, { cwd: root, env: runtime.env, windowsHide: true, stdio: "ignore" });
  let spawnError; child.on("error", error => { spawnError = error; });
  identity = await queryReliableProcessIdentity(child.pid); assert.ok(identity);
  await writeFile(path.join(runtime.directory, "launch.json"), JSON.stringify({ identity, args, windowsHide: true }), { flag: "wx" });
  monitor = await startChromiumMemoryMonitor(child.pid, runtime.directory, 100);
  let port;
  for (let attempt = 0; attempt < 40 && !port; attempt++) {
    if (spawnError) throw spawnError;
    try { [port] = (await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split(/\r?\n/); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    if (!port) await pause(250);
  }
  assert.match(port, /^\d{1,5}$/);
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  session = await browser.newBrowserCDPSession();
  await pause(350); await drain();
  const blank = samples.findLast(s => s.privateBytes !== null);
  witness = createChromiumBurstRoleWitness({ rootPid: child.pid, blankRow: blank, minimumBytes: 4 * 1048576,
    query: () => session.send("SystemInfo.getProcessInfo") });
  active = true;
  const shortContext = await browser.newContext();
  const shortPage = await shortContext.newPage();
  await shortPage.goto("data:text/html,<p>role observer control</p>", { timeout: 5000 });
  const stopAt = Date.now() + 1250;
  do { await pause(200); await drain(); } while (Date.now() < stopAt);
  active = false;
  report.witness = witness.close(); witness = null;
  await shortContext.close();
  await pause(350); await drain();
  assert.ok(report.witness.rows.some(row => row.candidates.some(c => c.role === "renderer")), "No exact native-bracketed live renderer witness");
  report.status = "passed-live-role-control-not-memory-acceptance";
} catch (error) { report.failures.push(String(error.stack ?? error).slice(0, 2048)); }
finally {
  if (witness) report.witness = witness.close();
  if (session) report.detached = await Promise.race([session.detach().then(() => true, () => false), pause(500, false)]);
  try {
    await finishOwnedCleanup([async () => monitor?.close(), async () => {
      if (!identity) { assert.ok(!child || child.exitCode !== null, "Retain profile for unverified browser ownership"); return; }
      report.browserCleanup = await cleanupOwnedChromium({ identity,
        observedPids: [...new Set(samples.flatMap(s => (s.processes ?? []).map(p => p.pid)))], disconnect: async () => { await browser?.close(); } });
      assert.equal(report.browserCleanup.status, "owned-observed-pids-absent");
    }]);
    await runtime?.close(); report.ownedRuntimeRemoved = Boolean(runtime);
  } catch (error) { report.failures.push(String(error).slice(0, 1024)); }
  if (report.failures.length) report.status = "failed-live-role-control";
  const raw = Buffer.from(JSON.stringify(samples)), zipped = gzipSync(raw);
  report.archive = { file: `${prefix}-native.json.gz`, sha256: sha(zipped), decodedSha256: sha(raw), samples: samples.length };
  await writeFile(path.join(root, report.archive.file), zipped, { flag: "wx" });
  await writeFile(path.join(root, `${prefix}.json`), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ file: `${prefix}.json`, status: report.status, failures: report.failures }));
  if (report.failures.length) process.exitCode = 1;
}
