// Exact, narrowly scoped follow-up for the two recorded failed headless runs.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, readFile, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { gunzipSync } from "node:zlib";
import { chromium } from "playwright";
import { boundedErrorDetails } from "./lib/bounded-error-details.mjs";
import { queryObservedPidCensus } from "./lib/owned-chromium-cleanup.mjs";
import { queryReliableProcessIdentity } from "./lib/reliable-owned-identity.mjs";
import { reconcileChromiumBirths } from "./lib/reconcile-chromium-births.mjs";

assert.equal(process.platform, "win32");
assert.ok(process.argv.length === 2 || (process.argv.length === 3 && process.argv[2] === "--retry"));
const root = path.resolve(import.meta.dirname, "..");
const [stamp, sourceSHA, scratch, inode, born] = process.argv[2] === "--retry"
  ? ["19-24-02-699Z", "4ff001b0189c1d4b4bde8cba27d1f01389ee623df9ac1d7b1c4c2fce0642b513", "cy6Mo9", "1125899908625095", "2026-12-11T19:24:23.354Z"]
  : ["19-12-56-566Z", "1d7d16116a4dc0a6320f3018e6bdb92adf77637fcca21591a7ff2f232fc9692f", "4IMkny", "3096224745599132", "2026-12-11T19:13:32.808Z"];
const source = `evidence/2026-12-11T${stamp}-docx-html-qualification.json`;
const sha = value => createHash("sha256").update(value).digest("hex");
const bytes = await readFile(path.join(root, source));
assert.equal(sha(bytes), sourceSHA);
const r = JSON.parse(bytes);
assert.equal(r.status, "failed-not-acceptance");
assert.deepEqual(r.cases, []);
assert.equal(r.ownedRuntimeRemoved, undefined);
assert.equal(r.serverCleanup.ownedRootAbsent, true);
const journal = await readFile(path.join(root, r.nativeArchive.file));
assert.equal(sha(journal), r.nativeArchive.sha256);
const raw = gunzipSync(journal, { maxOutputLength: 8 * 1048576 });
assert.equal(sha(raw), r.nativeArchive.decodedSha256);
const samples = JSON.parse(raw);
const { identity, observedPids } = r.browserCleanup;
assert.deepEqual(identity, r.browserLaunchIdentity);
const work = path.join(root, "work"), directory = path.join(work, `docx-html-qualification-${scratch}`);
assert.equal(await realpath(directory), directory);
assert.equal(path.dirname(directory), await realpath(work));
assert.equal(r.launchArguments.find(arg => arg.startsWith("--user-data-dir=")), "--user-data-dir=" + path.join(directory, "profile"));
const verifyScratch = async () => {
  const info = await lstat(directory, { bigint: true });
  assert.ok(info.isDirectory() && !info.isSymbolicLink());
  assert.equal(String(info.dev), "1887170595");
  assert.equal(String(info.ino), inode);
  assert.equal(info.birthtime.toISOString(), born);
  assert.equal(await realpath(directory), directory);
};
await verifyScratch();
const report = { source, sourceSHA, observedPids: observedPids.length, gracefulCloseRequested: false,
  noForcedStop: true, ownedScratchRemoved: false, observations: [], originalFailedStatusUnchanged: true };
const observe = async () => {
  try {
    const current = await queryObservedPidCensus(observedPids);
    const reopened = reconcileChromiumBirths({ identity, observedPids, samples, current });
    report.observations.push({ current, ...reopened });
    return reopened.allObservedBirthsAbsent;
  } catch (error) {
    report.observations.push({ unavailable: boundedErrorDetails(error) });
    return false;
  }
};
let absent = await observe();
if (!absent) {
  const liveRoot = await queryReliableProcessIdentity(identity.pid);
  if (liveRoot && liveRoot.createdAt === identity.createdAt) {
    assert.deepEqual(liveRoot, identity);
    const profile = path.join(directory, "profile"), portFile = path.join(profile, "DevToolsActivePort");
    assert.equal(await realpath(portFile), portFile);
    const [port] = (await readFile(portFile, "utf8")).split(/\r?\n/);
    assert.match(port, /^\d{4,5}$/);
    let browser;
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 4000 });
      const session = await browser.newBrowserCDPSession();
      const owners = (await session.send("SystemInfo.getProcessInfo")).processInfo.filter(p => p.type === "browser");
      assert.deepEqual(owners.map(p => p.id), [identity.pid]);
      assert.deepEqual(await queryReliableProcessIdentity(identity.pid), identity);
      report.gracefulCloseRequested = true;
      await session.send("Browser.close");
    } catch (error) { report.closeError = boundedErrorDetails(error); }
    finally { await browser?.close().catch(() => {}); }
  }
  for (let attempts = 0; attempts < 4 && !absent; attempts++) {
    await pause(2000); absent = await observe();
  }
}
if (absent) {
  assert.notDeepEqual(await queryReliableProcessIdentity(r.serverLaunchIdentity.pid), r.serverLaunchIdentity);
  await verifyScratch();
  await rm(directory, { recursive: true, maxRetries: 3, retryDelay: 200 });
  await assert.rejects(lstat(directory), { code: "ENOENT" });
  report.ownedScratchRemoved = true;
}
const file = `evidence/${new Date().toISOString().replaceAll(/[:.]/g, "-")}-docx-table-style-owned-recovery.json`;
await writeFile(path.join(root, file), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
console.log(JSON.stringify({ file, removed: report.ownedScratchRemoved, gracefulCloseRequested: report.gracefulCloseRequested }));
if (!report.ownedScratchRemoved) process.exitCode = 1;
