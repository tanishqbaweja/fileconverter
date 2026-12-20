// Tie the measured production-browser qualification to the shipped engine.
// No browser, user file or conversion is needed for replay.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { readAvcWebm, verifyAvcWebmJob } from "./lib/avc-webm-evidence.mjs";
import { releaseManifest } from "./lib/stage-avc-webm.mjs";
import { summarizeProtectedWindow } from "./lib/mkv-protected-repeat-contract.mjs";
import { checkRun, formula, sha } from "./lib/public-stress-measurements.mjs";

const url = file => new URL("../" + file, import.meta.url);
const manifest = await readFile(url("public/engines/avc-webm/build-manifest.json"));
assert.equal(sha(manifest), releaseManifest);
const build = JSON.parse(manifest);
for (const [name, row] of Object.entries(build.files)) {
  const bytes = await readFile(url("public/engines/avc-webm/" + name));
  assert.deepEqual(row, { bytes: bytes.length, sha256: sha(bytes) });
}
const records = {
  matrix: ["evidence/2026-12-20T22-51-15-526Z-avc-webm-matrix.json", "bde127aaacc61e142612342614a5efe4f4a3bf071b9ed46f206a4f440adb1d5f"],
  offline: ["evidence/2026-12-20T23-30-10-965Z-avc-webm-offline.json", "09e4e3836440a17388842267c9b8b63b0fb5bdda6030cc7d2c8fc9ba1d4baa0b"],
  caps: ["evidence/2026-12-20T23-32-03-833Z-avc-webm-caps.json", "6652732f4ccffcd1993a3e8b9ce735dc5e358436acfa4be07e113a4ecdd5778a"],
  vp8: ["evidence/2026-12-20T23-13-10-960Z-avc-webm-vp8-stress.json", "a49d8288afc6858148f01f6fa708df3aa8676271119ba758394964c872bdd3c4"],
  vp9: ["evidence/2026-12-20T22-53-51-790Z-avc-webm-vp9-stress.json", "a8ce8bbb02a04cff9ff065c1b536f93e26a3acff0ea9533295352cce8459fd07"],
  vp8Recovery: ["evidence/2026-12-20T23-16-24-561Z-avc-webm-vp8-recovery.json", "35a0ef546e1588bde2dcbc97122b7519b6b1cc4b1b0906368a057840d143a5ec"],
  vp9Recovery: ["evidence/2026-12-20T23-08-29-628Z-avc-webm-vp9-recovery.json", "c39a9209de9df835dcd6ba5755a96120109d793a1e08e6d059d7f22226a43815"],
  limit: ["evidence/2026-12-20T23-33-50-124Z-avc-webm-limit.json", "e956823bc409ed191dd7d814ec40e754aa04d9da8fd46736408fda507ad3e432"],
};

async function session(key, release, actions) {
  const { report: r, samples } = await readAvcWebm(...records[key]);
  assert.equal(r.status, (release ? "passed-release-" : "passed-private-") + "avc-webm-" + r.avcWebm);
  assert.equal(!!r.staged.directReleaseAssets, release);
  for (const field of ["files", "links", "config", "wrapper"]) assert.deepEqual(r.staged.build[field], build[field]);
  assert.deepEqual([r.failures, r.forbiddenRequests, r.pageErrors], [[], [], []]);
  assert.deepEqual(r.jobs.map(j => j.action), actions);
  assert.equal(r.conversions, actions.filter(a => a !== "reject" && a !== "cancel").length);
  for (const [index, j] of r.jobs.entries()) {
    if (j.action !== "cancel" && j.action !== "reject") {
      assert.equal(j.state, "complete");
      verifyAvcWebmJob(r, samples, index);
    } else {
      const measured = summarizeProtectedWindow(samples, { start: j.start, end: j.end }, r.blank.privateBytes);
      assert.deepEqual(measured, j.memory);
      assert.equal(measured.unavailableSamples, 0);
      assert.ok(j.emptyOrAbsent && !j.validation && j.outputRemoved);
      assert.equal(j.selection.contentPayloadsSent, 0);
      assert.ok(j.after.stable && j.cleanupAboveIdleMiB <= 96);
      assert.equal(j.cleanupAboveIdleMiB, (j.after.privateBytes - r.loaded.privateBytes) / 1048576);
      assert.deepEqual([j.metrics.pendingOperations, j.metrics.queuedBytes], [0, 0]);
      assert.ok(j.metrics.peakPendingOperations <= 1 && j.metrics.peakQueuedBytes <= 262144);
      if (j.action === "cancel") {
        assert.equal(j.state, "cancelled");
        assert.ok(j.acknowledged >= 1048576);
      } else {
        assert.equal(j.state, "error");
        assert.match(j.error, /destination rejected a bounded write/i);
      }
    }
  }
  return r;
}

const save = n => Array(n).fill("save");
const small = await session("matrix", false, save(4));
const caps = await session("caps", true, save(2));
const offline = await session("offline", true, ["online", "online", "offline", "offline"]);
const limit = await session("limit", true, save(2));
const network = offline.offline;
assert.ok(network.offline && network.serverStopped && network.serverClosure.ownedRootAbsent && network.pickerDetached);
assert.equal(network.onlineRequests, offline.requests);
assert.equal(network.checkpoints.length, 8);
assert.ok(network.checkpoints.every(row => row.online === false && !row.events.includes("online")));
assert.deepEqual(network.after, network.warm);
assert.equal(network.cacheBodies.length, 2);
for (const entry of offline.served) {
  const match = network.cacheBodies.find(r => r.relative === entry.relative);
  assert.ok(match.maxRead > 0 && match.maxRead <= 65536);
  assert.deepEqual([match.bytes, match.sha256], [entry.bytes, entry.sha256]);
}

function project(r, j) {
  const m = j.metrics;
  return {
    stage: r.staged.directReleaseAssets ? "release" : "qualification",
    action: j.action, state: j.state, removed: j.outputRemoved,
    sourceBytes: j.selection.selectedFileBytes, outputBytes: m.outputBytes,
    validationBytes: j.binding?.logicalBytes, sha256: j.validation?.sha256, elapsedMs: m.elapsedMs,
    blankBytes: r.blank.privateBytes, loadedBytes: r.loaded.privateBytes, peakPrivateBytes: j.memory.peak.privateBytes,
    incrementalPrivateMiB: j.memory.incrementalPrivateMiB, cleanupAboveIdleMiB: j.cleanupAboveIdleMiB,
    activeSamples: j.memory.validSamples, unavailable: j.memory.unavailableSamples,
    peakPendingOperations: m.peakPendingOperations, peakQueuedBytes: m.peakQueuedBytes,
    maxReadChunkBytes: m.maxReadChunkBytes, maxWriteChunkBytes: m.maxWriteChunkBytes,
    peakWasmMemoryBytes: m.peakWasmMemoryBytes, sharedArrayBufferBytes: m.sharedArrayBufferBytes,
    activeWorkerCount: m.activeWorkerCount,
  };
}

assert.ok(process.argv.length === 3 && ["--create", "--check"].includes(process.argv[2]));
for (const [index, profileId] of build.profiles.entries()) {
  const codec = index === 0 ? "vp8" : "vp9";
  const recovery = codec + "Recovery";
  const series = await session(codec, false, save(3));
  const retry = await session(recovery, false, ["cancel", "save", "reject", "save"]);
  assert.deepEqual([retry.webmReference.file, retry.webmReference.hash], records[codec]);
  assert.equal(new Set([limit, series, retry].map(r => r.browserBirth.createdAt)).size, 3);
  for (const r of [series, retry, caps, offline, small]) {
    assert.deepEqual(r.browser, limit.browser);
    assert.equal(r.sourcePins["scripts/lib/avc-webm-validation.mjs"], limit.sourcePins["scripts/lib/avc-webm-validation.mjs"]);
  }
  for (const r of [caps, offline]) {
    for (const name of ["workers/media-remux.ts", "workers/conversion.worker.ts", "lib/avc-webm.ts",
      "lib/elementary-video-inspection.ts", "lib/media-conversion-plan.ts", "lib/capability-registry.ts", "app/converter/ConverterApp.tsx"])
      assert.equal(r.sourcePins[name], limit.sourcePins[name]);
  }
  for (const j of [offline.jobs[index], offline.jobs[index + 2]]) {
    assert.equal(j.profileId, profileId);
    assert.deepEqual(j.validation, small.jobs[index].validation);
  }
  assert.deepEqual(caps.jobs[index].validation, small.jobs[index + 2].validation);
  assert.deepEqual(caps.jobs[index].variant, { codec, quality: "higher", cap: index ? 30 : 15 });
  const verified = limit.jobs[index].validation;
  for (const r of [series, retry, limit]) {
    assert.equal(r.inputs[0].decodedSha256, limit.inputs[0].decodedSha256);
    for (const j of r === limit ? [r.jobs[index]] : r.jobs) {
      assert.equal(j.profileId, profileId);
      assert.deepEqual(j.variant, { codec, cap: 0, quality: "automatic" });
      if (j.state === "complete") assert.deepEqual(j.validation, verified);
      if (!index) {
        const t = j.metrics.audioInputTransport, life = j.metrics.mkvInputLifecycle;
        assert.deepEqual([t.strategy, t.explicitBufferAllocations, t.explicitAllocatedBufferBytes], ["persistent-byob", 1, 262144]);
        assert.ok(life.opened && life.opened === life.released && !life.releaseFailures);
      }
    }
  }
  const runs = series.jobs.map(j => project(series, j));
  const additional = [...retry.jobs.map(j => project(retry, j)), project(limit, limit.jobs[index])];
  const all = [...runs, ...additional];
  const source = { bytes: 145801019, sha256: limit.inputs[0].sha256 };
  for (const item of all) if (item.state === "complete") checkRun(item, runs[0], source.bytes);
  const report = {
    profileId, browser: "Chrome " + limit.browser.version, headless: true,
    scope: "Direct browser writer with adapted handle. Three qualification repeats, two interruption recoveries and one packaged confirmation for the same engine. Not MKV or manual picker evidence.",
    releaseManifest, formula, passed: true, limitMiB: 250,
    incrementalPrivateMiB: Math.max(...all.map(j => j.incrementalPrivateMiB)),
    checks: { processTreePrivateMemory: true, repeatableOutputHash: true, pendingOperations: true, queuedBytes: true,
      readChunkBytes: true, writeChunkBytes: true, wasmMemoryBytes: true, cleanupRecovery: true,
      timestamps: true, decodedFrames: true, releaseMatch: true, offlineMatch: true, caps: true },
    receipts: Object.fromEntries(["matrix", "offline", "caps", codec, recovery, "limit"].map(key => [key, records[key]])),
    source, validation: verified, runs, additional,
  };
  const file = records.limit[0].replace("avc-webm-limit", profileId + "-stress");
  const data = JSON.stringify(report, null, 2) + "\n";
  if (process.argv[2] === "--create") await writeFile(url(file), data, { flag: "wx" });
  else assert.equal(await readFile(url(file), "utf8"), data);
  console.log(JSON.stringify({ file, sha256: sha(data), peak: report.incrementalPrivateMiB }));
}
