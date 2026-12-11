import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { summarizeProtectedWindow } from "../scripts/lib/mkv-protected-repeat-contract.mjs";
import { readArchivedGitSource } from "./helpers/archived-git-source.mjs";

const read = file => readFile(new URL(`../${file}`, import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

test("the authenticated unshared MKV core preserves full content with the unchanged writer and recovery caps", async () => {
  const receipt = await read("evidence/2026-12-11T11-27-06-345Z-mkv-hevc-header-core-production-static-small.json");
  assert.equal(sha(receipt), "36eb0ea097ea99dadb0024526d7956391068e1305efe882b7c81deeadfa7f822");
  const r = JSON.parse(receipt), [a] = r.arms, candidate = r.experimentalSuspensionCandidate;
  const { actualBuild: b, hostedArchive } = candidate;
  assert.equal(r.status, "passed-private-brave-unshared-jspi-small-unchanged-writer");
  assert.equal(r.executedHead, "b3b2507bfe5e301eb77a62a95bd80f854e6075b7");
  for (const name of ["workers/media-remux.ts", "lib/native-input-memory-observation.ts", "workers/mkv-corrected-direct-output.ts",
    "scripts/qualify-mkv-direct-reuse.mjs", "scripts/lib/mkv-jspi-build-artifact.mjs", "scripts/lib/mkv-unshared-link.mjs"])
    readArchivedGitSource(r.executedHead, name, r.sourcePins[name]);
  assert.deepEqual(b.job, { GITHUB_RUN_ID: "48770883256", GITHUB_RUN_ATTEMPT: "1", GITHUB_JOB: "corrected-mkv-jspi",
    GITHUB_SHA: "e9daa04b145633457f8a1746f1ce224c52932e85" });
  assert.equal(hostedArchive.artifactId, 16515789063);
  assert.equal(hostedArchive.sha256, "db39c6ec18e5668935a08e1821c84f1297a9ba5a12f50b208bc6f29b4a307f60");
  assert.ok(b.control.tenArtifactsByteIdentical && b.buildProof.exactComponentConfiguration && b.buildProof.configuredWithoutThreads);
  assert.deepEqual(b.wasmMemory, [{ imported: true, initialPages: 384, maximumPages: 1024, shared: false }]);
  assert.deepEqual(b.control.wasmMemory, [{ ...b.wasmMemory[0], shared: true }]);
  assert.ok(candidate.usesUnchangedOwnedWriterCopy);
  assert.equal(b.artifacts["within-direct.wasm"].bytes, 1883656);
  assert.equal(b.artifacts["within-direct.wasm"].sha256, "740a07392828990d27dfea8f8c3a1eab0cae8185835895b4d2c1b27462cb2fa7");
  assert.ok(a.staticPackage.assets.some(x => x.relative.endsWith(".wasm") && x.sha256 === b.artifacts["within-direct.wasm"].sha256));
  assert.deepEqual(a.staticPackage.experimentalBuild, b.job);
  assert.equal(a.staticPackage.browserResponseBodiesOverridden, 0);
  assert.deepEqual(a.engineResponses, { module: 5, wasm: 5 });
  assert.deepEqual(a.directEngineRequests, a.engineResponses);
  for (const flag of ["headed", "browserServicesDisabled", "nativeConversionUsed", "originalMediaSelected", "productionFilesReplaced", "speedGainProven", "publicAcceptance"])
    assert.equal(r[flag], false, flag);
  assert.equal(a.browser.version, "159.1.101.63");
  assert.equal(r.fixture.bytes, 11887449);
  assert.deepEqual(a.cases.map(c => c.state), ["complete", "cancelled", "complete", "error", "complete"]);
  for (const c of a.cases) {
    const m = c.metrics;
    assert.ok(c.outputRemoved && m.maxReadChunkBytes <= 262144 && m.peakQueuedBytes <= 1048576 && m.maxWriteChunkBytes <= 1048576);
    assert.equal(m.peakPendingOperations, 1); assert.equal(m.pendingOperations, 0);
    assert.equal(m.sharedArrayBufferBytes, 4); assert.equal(m.peakWasmMemoryBytes, 25165824);
    const { opened, released, releaseFailures } = m.mkvInputLifecycle;
    assert.deepEqual({ opened, released, releaseFailures }, { opened: 1, released: 1, releaseFailures: 0 });
    if (c.state !== "complete") continue;
    assert.equal(m.outputBytes, 11894121);
    assert.equal(c.validation.outputSha256, "19adadcc74ba2a2acde01de262303ba2dcc43035de371999160c115eb7d750e9");
    assert.ok(c.validation.completeEncodedStreamHashesEqual && c.validation.completeDecodedVideoAndPcmEqual && c.validation.candidateGate.passed);
    assert.equal(c.validation.video.packets, 576);
  }
  assert.equal(a.cases[1].cancellationBefore.outputBytes, 9973919);
  assert.match(a.cases[3].error, /destination rejected a bounded write/);
  const packed = await read(a.archive.file), native = gunzipSync(packed, { maxOutputLength: 8 * 1048576 });
  assert.equal(sha(packed), a.archive.sha256); assert.equal(sha(native), a.archive.decodedSha256);
  const rows = JSON.parse(native);
  assert.equal(rows.length, 471);
  const window = rows.filter(row => a.memory.start <= Date.parse(row.timestamp) && Date.parse(row.timestamp) <= a.memory.end);
  assert.equal(window.length, 274);
  assert.ok(window.every(row => row.privateBytes !== null && row.processes.reduce((n, p) => n + p.privateBytes, 0) === row.privateBytes));
  const summary = summarizeProtectedWindow(rows, a.memory, a.blank.privateBytes);
  for (const field of ["validSamples", "unavailableSamples", "incrementalPrivateMiB", "peak"]) assert.deepEqual(summary[field], a.memory[field]);
  assert.equal(a.memory.incrementalPrivateMiB, 196.32421875);
  assert.equal((a.cleanupStable.privateBytes - a.loaded.privateBytes) / 1048576, 67.9140625);
  assert.deepEqual(a.forbiddenRequests, []);
  assert.deepEqual(r.failures, []);
  assert.equal(a.browserCleanup.status, "owned-observed-pids-absent");
  assert.equal(a.browserCleanup.rootKillAttempted, false);
  assert.equal(a.browserCleanup.observedPids.length, 30);
  assert.ok(r.toolDownloadRemoved && r.fixtureRuntimeRemoved && a.ownedRuntimeRemoved && a.serverCleanup.ownedRootAbsent);
  assert.deepEqual(r.originalAfter, r.originalBefore);
  assert.equal(r.originalAfter.sha256, "31f36695b5b44c62125a9e4264e84dc085accd21c02cc3487aae597f54b9db34");
});
