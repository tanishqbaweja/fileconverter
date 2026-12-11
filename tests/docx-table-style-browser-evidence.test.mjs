import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { reconcileChromiumBirths } from "../scripts/lib/reconcile-chromium-births.mjs";
import { readArchivedGitSource } from "./helpers/archived-git-source.mjs";

const read = file => readFile(new URL(`../${file}`, import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const pilotFile = "evidence/2026-12-11T19-12-56-566Z-docx-html-qualification.json";
const pilotSha = "1d7d16116a4dc0a6320f3018e6bdb92adf77637fcca21591a7ff2f232fc9692f";

async function authenticated(file, digest) {
  const bytes = await read(file);
  assert.equal(sha(bytes), digest, file);
  return JSON.parse(bytes);
}

async function nativeSamples(archive) {
  const packed = await read(archive.file);
  assert.equal(packed.length, archive.bytes);
  assert.equal(sha(packed), archive.sha256);
  const raw = gunzipSync(packed, { maxOutputLength: 8388608 });
  assert.equal(raw.length, archive.decodedBytes);
  assert.equal(sha(raw), archive.decodedSha256);
  return JSON.parse(raw);
}

test("table-style pilot stops at the original blank gate and releases only its verified scratch", async () => {
  const pilot = await authenticated(pilotFile, pilotSha);
  assert.equal(pilot.executedHead, "b41353781cf0488106461e0c8ac94d0f0043755d");
  for (const file of ["workers/docx-table-style.ts", "workers/docx-html-conversion.ts", "scripts/qualify-docx-html.mjs", "scripts/lib/docx-row-span-fixtures.py"])
    readArchivedGitSource(pilot.executedHead, file, pilot.sourcePins[file]);
  assert.equal(pilot.status, "failed-not-acceptance");
  assert.match(pilot.failures[0], /Unchanged30s\/five-sample\/8s\/2% stable baseline unavailable/);
  assert.deepEqual(pilot.cases, []);
  assert.equal(pilot.requestCount, 0);
  assert.deepEqual(pilot.validatorControls.map(control => control.exitCode), [0, ...Array(17).fill(1)]);
  assert.equal(pilot.tableFixture.shadingDeclarations, 9);
  assert.equal(pilot.ownedRuntimeRemoved, undefined);
  assert.ok(pilot.serverCleanup.ownedRootAbsent);
  assert.deepEqual(pilot.protectedOriginalAfter, pilot.protectedOriginalBefore);
  assert.equal(pilot.protectedOriginalAfter.sha256, "31f36695b5b44c62125a9e4264e84dc085accd21c02cc3487aae597f54b9db34");
  const samples = await nativeSamples(pilot.nativeArchive);
  const { identity, observedPids } = pilot.browserCleanup;
  const held = await authenticated("evidence/2026-12-11T19-19-57-623Z-docx-table-style-owned-recovery.json",
    "88cc2251189729d7bc6bee2d3959ddc6a73ee5271ed664be53d735cb0598210e");
  const removed = await authenticated("evidence/2026-12-11T19-23-25-041Z-docx-table-style-owned-recovery.json",
    "d32aa08cbfda90700d92a06434a96810ec3559e4f071fe834a1556f35d6e145d");
  for (const r of [held, removed]) {
    assert.equal(r.source, pilotFile);
    assert.equal(r.sourceSHA, pilotSha);
    assert.equal(r.observedPids, 37);
    assert.ok(r.noForcedStop && r.originalFailedStatusUnchanged);
    for (const { current, ...replayed } of r.observations)
      assert.deepEqual(reconcileChromiumBirths({ identity, observedPids, samples, current }), replayed);
  }
  assert.equal(held.observations.at(-1).unresolved.length, 2);
  assert.equal(held.ownedScratchRemoved, false);
  assert.equal(removed.observations.at(-1).allObservedBirthsAbsent, true);
  assert.equal(removed.ownedScratchRemoved, true);
});

test("table-style retry still fails before any app request and recovers without acting on recycled PIDs", async () => {
  const file = "evidence/2026-12-11T19-24-02-699Z-docx-html-qualification.json";
  const digest = "4ff001b0189c1d4b4bde8cba27d1f01389ee623df9ac1d7b1c4c2fce0642b513";
  const retry = await authenticated(file, digest);
  for (const script of ["scripts/qualify-docx-html.mjs", "scripts/lib/graceful-owned-chromium-cleanup.mjs"])
    readArchivedGitSource(retry.executedHead, script, retry.sourcePins[script]);
  assert.equal(retry.executedHead, "72bfc12c84f17e50337f8bf033f820bc880461d8");
  assert.equal(retry.status, "failed-not-acceptance");
  assert.match(retry.failures[0], /Unchanged30s\/five-sample\/8s\/2% stable baseline unavailable/);
  assert.equal(retry.requestCount, 0);
  assert.deepEqual(retry.cases, []);
  assert.equal(retry.browserDataCleanupSkippedOutsideAppOrigin, true);
  assert.equal(retry.browserCleanup.gracefulClose.requestAttempted, true);
  assert.equal(retry.browserCleanup.rootKillAttempted, false);
  assert.equal(retry.ownedRuntimeRemoved, undefined);
  assert.equal(retry.serverCleanup.ownedRootAbsent, true);
  assert.deepEqual(retry.protectedOriginalAfter, retry.protectedOriginalBefore);
  assert.equal(retry.protectedOriginalAfter.sha256, "31f36695b5b44c62125a9e4264e84dc085accd21c02cc3487aae597f54b9db34");
  const samples = await nativeSamples(retry.nativeArchive);
  assert.equal(samples.length, 272);
  assert.ok(samples.every(sample => sample.privateBytes !== null && sample.processes.length &&
    sample.processes.reduce((total, process) => total + process.privateBytes, 0) === sample.privateBytes));
  assert.equal(Math.min(...samples.map(sample => sample.privateBytes)) / 1048576, 271.02734375);
  assert.equal(Math.max(...samples.map(sample => sample.privateBytes)) / 1048576, 514.671875);
  const recovered = await authenticated("evidence/2026-12-11T19-27-34-076Z-docx-table-style-owned-recovery.json",
    "cb2d0d250e9a9e4e7cba80c14b24e9dfc021f0ad7ab6a56a8d69637a1406d7c0");
  assert.equal(recovered.source, file);
  assert.equal(recovered.sourceSHA, digest);
  assert.ok(recovered.ownedScratchRemoved && recovered.noForcedStop && recovered.originalFailedStatusUnchanged);
  const { identity, observedPids } = retry.browserCleanup;
  const { current, ...replayed } = recovered.observations.at(-1);
  assert.equal(replayed.observedPidCount, 48);
  assert.equal(replayed.reused.length, 2);
  assert.equal(replayed.allObservedBirthsAbsent, true);
  assert.deepEqual(reconcileChromiumBirths({ identity, observedPids, samples, current }), replayed);
});
