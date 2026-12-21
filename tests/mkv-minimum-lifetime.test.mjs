import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import test from "node:test";
import { readPipelineMkvRecovery } from "../scripts/lib/mkv-current-production-recovery.mjs";
import { summarizeProtectedWindow } from "../scripts/lib/mkv-protected-repeat-contract.mjs";

const sha = b => createHash("sha256").update(b).digest("hex");
const read = file => readFile(new URL("../" + file, import.meta.url));
test("the native minimum reader's current worker retires on success, cancellation, rejection and recovery", async () => {
  const file = "evidence/2026-12-21T07-27-47-265Z-mkv-transfer-small.json";
  const bytes = await read(file), r = JSON.parse(bytes);
  const prior = await read("evidence/2026-12-21T07-24-39-246Z-mkv-transfer-lifetime.json");
  assert.equal(sha(prior), "efe2f7d1cd16432b2dbb6cb176a7eb5b50b7deed382941ab96349f48b88a1491");
  const same = JSON.parse(prior), [a] = same.arms;
  const reference = { file, sha256: "c7567132d63a1496fba6f43b1f9d7d492a3e9296a797a0d7fb55d96633699e3a" };
  const proof = readPipelineMkvRecovery(bytes, same.candidateBuild, same.sourcePins, reference, a.browser);
  assert.equal(proof.workerSha256, a.releaseWorker.sha256);
  assert.equal(proof.page.sha256, a.productionPageBinding.sha256);
  assert.deepEqual(proof.fileWorker, a.fileWorker);
  for (const [name, h] of Object.entries(r.sourcePins))
    if (/^(workers|lib|app)\//.test(name)) assert.equal(h, same.sourcePins[name], name);
  assert.ok(a.ownedRuntimeRemoved && a.serverCleanup.ownedRootAbsent && same.fixtureRuntimeRemoved);
  assert.equal(a.browserCleanup.status, "owned-observed-pids-absent");
  const packed = await read(a.archive.file);
  assert.equal(sha(packed), a.archive.sha256);
  const raw = gunzipSync(packed, { maxOutputLength: 16*1048576 });
  assert.equal(sha(raw), a.archive.decodedSha256);
  const samples = JSON.parse(raw);
  for (const list of [a.workerLifetimes.targets, a.workerLifetimes.playwright]) {
    assert.equal(list.length, 9);
    assert.ok(list.every(w => w.closed !== null && w.closed >= w.born));
  }
  assert.equal(a.cases.length, 3);
  for (const c of a.cases) {
    assert.equal(c.terminalWorker, "standby");
    assert.ok(c.outputRemoved && c.validation.candidateGate.passed && c.validation.fullDecode);
    assert.equal(c.validation.outputSha256, same.currentCoreLoopReference.outputSha256);
    assert.equal(c.metrics.mkvOutputTransfer.minimumReads.calls, 46);
    assert.deepEqual(c.memory, summarizeProtectedWindow(samples, c.conversionWindow, a.blank.privateBytes));
    assert.equal(c.memory.unavailableSamples, 0);
    assert.equal(c.cleanupAboveIdleMiB, (c.cleanupStable.privateBytes-a.loaded.privateBytes)/1048576);
    assert.ok(c.cleanupAboveIdleMiB <= 96);
  }
});
