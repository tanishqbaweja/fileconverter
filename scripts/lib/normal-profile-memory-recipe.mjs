import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";

const baseSha256 = "b4ab56636eb381df7eeae9f18a28db8a8301c4f20b0e0f9a106b7eb0bad1965c";
const sha = value => createHash("sha256").update(value).digest("hex");

// Reuse the independently reviewed validators and 100 ms whole-tree gates.
// The historical driver remains immutable; only its launch/ownership and
// observations change. Assert every edit is exact and reversible before use.
export function makeNormalProfileMemoryRecipe(source, root, directory) {
  assert.equal(sha(source), baseSha256);
  assert.equal(path.dirname(directory), path.join(root, "work"));
  assert.match(path.basename(directory), /^mp4-avi-normal-[a-zA-Z0-9]{6}$/);
  const url = file => JSON.stringify(pathToFileURL(path.join(root, file)).href);
  const q = JSON.stringify;
  const start = source.indexOf("  serverProcess = spawn(\n");
  const end = source.indexOf("  blankStable = await waitForStableMemory(\n", start);
  assert.ok(start > 0 && end > start);
  const cleanupStart = source.indexOf('  process.off("SIGINT", onSigint);');
  const cleanupEnd = source.indexOf("\n}\n\nasync function validateMediaOutput", cleanupStart);
  assert.ok(cleanupStart > end && cleanupEnd > cleanupStart);
  const edits = [
    ['const projectRoot = path.resolve(\n  path.dirname(fileURLToPath(import.meta.url)),\n  "..",\n);', `const projectRoot = ${q(root)};`],
    ['const profileRoot = path.resolve(workRoot, "memory-profile-chrome");', `const profileRoot = ${q(path.join(directory, "chrome-profile"))};`],
    ['const reportRoot = path.resolve(projectRoot, "outputs", "reports");', `const reportRoot = ${q(path.join(root, "outputs", "reports", path.basename(directory)))};`],
    ['  env: options.env ?? runtimeScratch?.env ?? process.env,', '  env: options.env ?? runtimeScratch?.env ?? process.env,\n  windowsHide: true,'],
    ['const sourceHashes = {};', `const sourceHashes = {};
import { startOwnedProductionTestServer } from ${url("scripts/lib/owned-production-test-server.mjs")};
import { queryReliableProcessIdentity } from ${url("scripts/lib/reliable-owned-identity.mjs")};
import { cleanupOwnedEdgeChromium } from ${url("scripts/lib/graceful-owned-chromium-cleanup.mjs")};
import { observeOwnedProcessExit } from ${url("scripts/lib/owned-process-exit-observation.mjs")};
import { queryObservedPidCensus } from ${url("scripts/lib/owned-chromium-cleanup.mjs")};
import { reconcileChromiumBirths } from ${url("scripts/lib/reconcile-chromium-births.mjs")};
let chromeIdentity, monitorIdentity, launch;
const network = { observed: 0, forbidden: 0 };`],
    [`  void (async () => {
    await browser?.close().catch(() => {});
    if (chromeProcess?.pid) await killProcessTree(chromeProcess.pid);
    if (serverProcess?.pid) await killProcessTree(serverProcess.pid);
  })();`, `  // The driver reaches its own finally and verifies births before any cleanup.`],
    [source.slice(start, end), `  serverProcess = await startOwnedProductionTestServer({ root: projectRoot, directory: ${q(directory)}, env: runtimeScratch.env, port: serverPort });
  browserStartedAt = Date.now();
  const args = ["--headless=new", "--remote-debugging-port=0", \`--user-data-dir=\${profileRoot}\`, "--no-first-run", "--no-default-browser-check", "about:blank"];
  await writeFile(${q(path.join(directory, "browser-launch-marker.json"))}, JSON.stringify({ executable: chromePath, args }), { flag: "wx" });
  chromeProcess = spawn(chromePath, args, { cwd: projectRoot, env: runtimeScratch.env, stdio: "ignore", windowsHide: true });
  chromeProcess.on("error", error => { terminationSignal = error.message; });
  chromeIdentity = await queryReliableProcessIdentity(chromeProcess.pid);
  if (!chromeIdentity || chromeIdentity.parentPid !== process.pid) throw new Error("Unable to authenticate this Chrome launch");
  launch = { executable: chromePath, args, identity: chromeIdentity, headless: true, browserServicesDisabled: false };
  await writeFile(${q(path.join(directory, "owned-browser-launch.json"))}, JSON.stringify(launch), { flag: "wx" });
  nativeTemporary = await mkdtemp(path.join(${q(directory)}, "memory-observer-"));
  nativeObserver = await startParallelMemoryObserver(chromeProcess.pid, nativeTemporary);
  monitorIdentity = await queryReliableProcessIdentity(nativeObserver.pid);
  if (!monitorIdentity) throw new Error("Unauthenticated native monitor");
  const debugPort = await waitForDebugPort(profileRoot, 30_000);
  browser = await chromium.connectOverCDP(\`http://127.0.0.1:\${debugPort}\`);
  const context = browser.contexts()[0];
  const pages = context.pages();
  if (pages.length !== 1 || pages[0].url() !== "about:blank") throw new Error("Expected this newly launched normal-profile blank page");
  page = pages[0];
  context.on("request", request => {
    network.observed++;
    if (!request.url().startsWith(serverUrl + "/") || !["GET", "HEAD"].includes(request.method()) || request.postData() !== null)
      network.forbidden++;
  });
  const cdp = await context.newCDPSession(page);
  await cdp.send("DOM.enable");

`],
    ['  const checks = {\n', '  const checks = {\n    sameOriginReadOnlyAppRequests: network.observed > 0 && network.forbidden === 0,\n'],
    ['  const report = {\n', '  const report = {\n    launch, network,\n'],
    ['      await writeFailureReports({\n', '      await writeFailureReports({\n        launch, network,\n'],
    [source.slice(cleanupStart, cleanupEnd), `  process.off("SIGINT", onSigint);
  process.off("SIGTERM", onSigterm);
  const terminal = { browser: null, monitor: null, server: null };
  const identities = nativeObserver?.report().identities ?? [];
  const seen = [...new Set(identities.map(row => row.pid))];
  try {
    await finishOwnedCleanup([
      async () => { await nativeObserver?.stop(); if (monitorIdentity) terminal.monitor = await observeOwnedProcessExit(monitorIdentity); },
      async () => { if (serverProcess) { await serverProcess.close(); terminal.server = await observeOwnedProcessExit(serverProcess.identity); } },
      async () => { if (chromeProcess && !chromeIdentity) throw new Error("Chrome cleanup lacks its launch identity");
        if (chromeIdentity) {
          terminal.browser = await cleanupOwnedEdgeChromium({ identity: chromeIdentity, observedPids: seen,
            requestGracefulClose: browser?.isConnected() ? async () => { await (await browser.newBrowserCDPSession()).send("Browser.close"); } : undefined,
            disconnect: async () => { await browser?.close(); } });
          if (terminal.browser.status !== "owned-observed-pids-absent")
            terminal.browserBirths = reconcileChromiumBirths({ identity: chromeIdentity, observedPids: seen,
              samples: [{ processes: identities }], current: await queryObservedPidCensus([...new Set([chromeIdentity.pid, ...seen])]) });
        } },
    ]);
  } finally {
    terminal.browserAbsent = !chromeProcess || terminal.browser?.status === "owned-observed-pids-absent" || terminal.browserBirths?.allObservedBirthsAbsent === true;
    terminal.monitorAbsent = !nativeObserver || terminal.monitor?.status === "owned-identity-absent";
    terminal.serverAbsent = !serverProcess || terminal.server?.status === "owned-identity-absent";
    if (terminal.browserAbsent && terminal.monitorAbsent && terminal.serverAbsent) await runtimeScratch?.close();
    await writeFile(${q(path.join(directory, "cleanup.json"))}, JSON.stringify(terminal), { flag: "wx" });
  }
  if (!terminal.browserAbsent || !terminal.monitorAbsent || !terminal.serverAbsent) throw new Error("Owned-process exit not proven");`],
  ];
  let generated = source;
  for (const [before, after] of edits) { assert.equal(generated.split(before).length, 2, before.slice(0, 80)); generated = generated.replace(before, () => after); }
  let reversed = generated;
  for (const [before, after] of edits.toReversed()) { assert.equal(reversed.split(after).length, 2); reversed = reversed.replace(after, () => before); }
  assert.equal(reversed, source, "Only reversible launch/ownership/observation changes are permitted");
  generated = generated.replace(/^(import[^\n]+from) "(\.\/lib\/[^"\n]+)";/gm,
    (_, prefix, relative) => `${prefix} ${url("scripts/" + relative.slice(2))};`);
  assert.doesNotMatch(generated, /--disable-(?:features|background-networking|component-update)|await killProcessTree\(/);
  return { generated, baseSha256, generatedSha256: sha(generated), editCount: edits.length };
}
