import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { makeNormalProfileMemoryRecipe } from "../scripts/lib/normal-profile-memory-recipe.mjs";
import { before3gpM4v } from "../scripts/lib/reviewed-m4v-profiler.mjs";
import { readArchivedGitSource } from "./helpers/archived-git-source.mjs";

const root = path.resolve(import.meta.dirname, "..");
const owned = path.join(root, "work", "mp4-avi-normal-aBcDe1");
const base = await readFile(path.join(root, "scripts", "memory-profile.mjs"), "utf8");

test("only the reviewed route entries reconstruct the exact prior profiler and do not alter current recipes", () => {
  const original = readArchivedGitSource("afff24c0d6040d7826fb284da584c34b70744b40","scripts/memory-profile.mjs");
  assert.deepEqual(before3gpM4v(base),original);
  assert.throws(()=>before3gpM4v(base.replace("3gp-to-m4v","mp4-to-m4v")));
  assert.throws(()=>before3gpM4v(base+"\n"));
  const {generated} = makeNormalProfileMemoryRecipe(base,root,owned);
  assert.equal(generated.split('"3gp-to-m4v"').length,4);
});

test("normal Chrome recheck keeps the original conversion and native AVI validators byte-for-byte", () => {
  const { generated, editCount } = makeNormalProfileMemoryRecipe(base, root, owned);
  assert.ok(editCount > 0);
  const range = (source, first, last) => source.slice(source.indexOf(first), source.indexOf(last));
  assert.equal(range(generated, "async function validateMediaOutput", "async function findProjectLocalPayload"),
    range(base, "async function validateMediaOutput", "async function findProjectLocalPayload"));
  assert.ok(generated.includes("(peakPrivateBytes - blankPrivateBytes) / (1024 * 1024) <= 250"));
  assert.match(generated, /await nativeObserver\.through\(conversionStoppedAt\)/);
  assert.match(generated, /await waitForStableMemory\([\s\S]*?"blank-baseline"/);
  assert.match(generated, /--headless=new/);
  assert.doesNotMatch(generated, /--disable-(?:features|background-networking|component-update)|await killProcessTree\(/);
  const syntax = spawnSync(process.execPath, ["--check", "--input-type=module"], {
    input: generated, windowsHide: true, encoding: "utf8",
  });
  assert.equal(syntax.status, 0, syntax.stderr);
});

test("normal Chrome recheck fails closed on source drift, unowned paths and unconfirmed cleanup", () => {
  assert.throws(() => makeNormalProfileMemoryRecipe(base + "\n", root, owned));
  assert.throws(() => makeNormalProfileMemoryRecipe(base, root, path.join(root, "outputs", path.basename(owned))));
  const { generated } = makeNormalProfileMemoryRecipe(base, root, owned);
  assert.match(generated, /chromeIdentity\.parentPid !== process\.pid/);
  assert.match(generated, /const identities = nativeObserver\?\.report\(\)\.identities/);
  assert.match(generated, /current: await queryObservedPidCensus/);
  assert.match(generated, /browser\?\.status === "owned-observed-pids-absent"/);
  assert.match(generated, /terminal\.browserAbsent && terminal\.monitorAbsent && terminal\.serverAbsent/);
  assert.match(generated, /sameOriginReadOnlyAppRequests: network\.observed > 0 && network\.forbidden === 0/);
});

test("checked native subprocess deadlines do not kill the browser driver during teardown", async () => {
  const launcher = await readFile(path.join(root, "scripts", "recheck-mp4-to-avi.mjs"), "utf8");
  const start = launcher.indexOf("  const child = spawn(");
  const end = launcher.indexOf("  receipt.driverExitCode", start);
  assert.ok(start > 0 && end > start);
  const launch = launcher.slice(start, end);
  assert.doesNotMatch(launch, /timeout|\.\.\.hidden/);
  assert.match(launch, /windowsHide: true/);
  assert.match(launch, /\[code, signal\]/);
});

test("normal Chrome receipt keeps passing conversion evidence separate from interrupted teardown", async () => {
  const json = async file => JSON.parse(await readFile(path.join(root, "evidence", file), "utf8"));
  const [current, old] = await Promise.all([json("2026-12-12-mp4-avi-normal-chrome-regression.json"), json("mp4-to-avi-current-chrome-optimization-2026-09-21.json")]);
  assert.equal(current.fixture.sha256, old.stressSource.sha256);
  assert.equal(current.browserServicesDisabled, false);
  assert.equal(current.matchedSpeedComparison, false);
  assert.equal(current.outerWrapper.cleanupReceiptMissing, true);
  assert.equal(current.independentCleanup.removedDisposableData, true);
  assert.equal(current.independentCleanup.noProcessesKilled, true);
  assert.deepEqual(current.network, { observed: 62, forbidden: 0 });
  assert.equal(current.cancellation.projectLocalEntriesAfter.length, 0);
  assert.equal(current.cancellation.passed, true);
  assert.equal(current.runMetrics.length, 3);
  for (const run of current.runMetrics) {
    assert.equal(run.sha256, old.output.sha256);
    assert.equal(run.peakPendingOperations, 1);
    assert.equal(run.peakQueuedBytes, 262144);
    assert.equal(run.incrementalPrivateMiB, (run.peakPrivateBytes - current.blankBytes) / 1048576);
    assert.ok(run.incrementalPrivateMiB <= 250);
  }
  assert.equal(current.incrementalPrivateMiB, Math.max(...current.runMetrics.map(run => run.incrementalPrivateMiB)));
});
