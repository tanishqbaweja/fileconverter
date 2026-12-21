import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { deriveScalingRepeatWindow } from "../scripts/lib/mkv-large-scaling-repeat-report.mjs";
import { replayChromiumBurstRoles, sameChromiumBirth } from "../scripts/lib/replay-chromium-burst-role.mjs";
import { mkvProtectedCopy } from "../scripts/lib/mkv-protected-copy-contract.mjs";

const read = path => readFile(new URL("../" + path, import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
async function replay(stamp, pin) {
  const raw = await read("evidence/" + stamp + "-mkv-mp4-picker.json");
  assert.equal(sha(raw), pin);
  const r = JSON.parse(raw);
  const archive = await read(r.archive.file);
  assert.equal(sha(archive), r.archive.sha256);
  const samples = JSON.parse(gunzipSync(archive, { maxOutputLength: 96*1048576 }));
  assert.equal(samples.length, r.memoryDiagnostic.samples);
  assert.equal(r.observer.intervalMs, 50);
  assert.ok(r.headless && r.windowsHide && !r.publicEngineReplacement && !r.wholeGoalComplete);
  assert.ok(r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  assert.deepEqual(r.originalBefore, { bytes: mkvProtectedCopy.bytes, sha256: mkvProtectedCopy.sha256 });
  assert.deepEqual(r.originalAfter, r.originalBefore);
  assert.notEqual(r.publicPage.sha256, r.pickerPage.sha256);
  assert.equal(r.pickerPage.sha256, r.pageBinding.sha256);
  assert.ok(r.pageBinding.securityHeadersVerified);
  for (const j of r.jobs) {
    assert.ok(j.dismissalLeftNoFile && j.outputRemoved);
    assert.notEqual(j.initial, "mkv-to-mp4");
    assert.match(j.limits, /directly to the selected file/);
  }
  const windows = r.jobs.map(({ start, end }) => deriveScalingRepeatWindow(samples, { start, end }, r.blank.privateBytes));
  return { r, samples, windows };
}

test("picked-file controls keep both denied POSTs and the late whole-tree failure", async () => {
  const first = await replay("2026-12-21T08-36-47-340Z", "78e755cb2ba262ac3a8e6ead136e926926ee3d4bcc952edbf000ac2377957aaf");
  assert.deepEqual(first.r.forbiddenRequests.map(x => x.method), ["POST","POST"]);
  const second = await replay("2026-12-21T08-40-27-159Z", "fbed701d504d90485b3bd230657943d89a13daca871add7b14a6aef82cea1930");
  for (const { r } of [first, second]) {
    assert.equal(r.status, "failed-private-mkv-mp4-picked-file");
    assert.equal(r.conversions, 0);
    assert.equal(r.jobs.length, 1);
  }
  const { r, samples, windows: [failed] } = second;
  assert.deepEqual([failed.validSamples, failed.unavailableSamples, failed.incrementalPrivateMiB], [2532,0,279.1796875]);
  const roles = replayChromiumBurstRoles(r.burstRoleWitness, samples);
  const child = roles.find(p => p.role === "on_device_model.mojom.OnDeviceModelService");
  assert.equal(failed.peak.processes.find(p => sameChromiumBirth(p, child)).privateBytes / 1048576, 237.6015625);
  assert.ok(r.lifetimes.targets.every(t => t.closed && t.closed < Date.parse(child.createdAt)));
});

test("local headless Chrome: two picked-file retries save the exact reference bytes with no public route", async () => {
  const { r, windows } = await replay("2026-12-21T08-45-58-198Z", "7a75c3d34f9d1387ff6de29fe12a3016467888f1bd88076d0d8a6e50b70749a6");
  assert.equal(r.status, "passed-private-mkv-mp4-picked-file");
  assert.deepEqual(r.failures, []);
  assert.deepEqual(r.forbiddenRequests, []);
  assert.deepEqual(r.pageErrors, []);
  assert.deepEqual(r.engineRequests.sort(), r.served.filter(a => /\.(mjs|wasm)$/.test(a.relative)).map(a => "/" + a.relative).sort());
  assert.equal(r.conversions, 2);
  assert.equal(r.jobs.length, 2);
  const release = await read("evidence/2026-12-21T08-49-14-056Z-mkv-publication-ui.json");
  assert.equal(sha(release), "3ce9ab52805cc1157a31a62093d605f994faae66c9ed20b0955add300e1b6ec6");
  const current = JSON.parse(release);
  assert.equal(current.status, "passed-headless-selector-only-not-conversion-acceptance");
  assert.equal(current.sourcePins["app/converter/ConverterApp.tsx"], r.sourcePins["app/converter/ConverterApp.tsx"]);
  assert.ok(current.ownedRuntimeRemoved && current.privateQualificationRetained);
  assert.ok(!current.publicOptionIds.includes("mkv-to-mp4") && !current.originalOptions.includes("mkv-to-mp4"));
  assert.deepEqual(current.originalAfter, r.originalAfter);
  assert.deepEqual(current.forbiddenRequests, []);
  assert.ok(r.jobs[1].selection.completeOriginalSelected && !r.jobs[1].selection.remotePlaywrightUpload);
  assert.ok(r.lifetimes.stopped && !r.lifetimes.overflow && !r.lifetimes.forcedGc);
  for (const list of [r.lifetimes.targets,r.lifetimes.playwright]) {
    assert.equal(list.length, 6);
    assert.ok(list.every(w => w.closed >= w.born));
  }
  const hashes = [
    "c7567132d63a1496fba6f43b1f9d7d492a3e9296a797a0d7fb55d96633699e3a",
    "f61d3609e4b47e6f3b3851427c80f18255a72673d58d74ef205115d44c870d17",
  ];
  for (const [i,job] of r.jobs.entries()) {
    const bytes = await read(r.references[i].file);
    assert.equal(sha(bytes), hashes[i]);
    const saved = JSON.parse(bytes).arms[0].cases[0];
    assert.ok(saved.validation.candidateGate.passed);
    assert.equal(job.outputSha256, saved.validation.outputSha256);
    assert.equal(job.binding.logicalBytes, saved.metrics.outputBytes);
    assert.deepEqual(job.memory, windows[i]);
    assert.equal(job.memory.unavailableSamples, 0);
    assert.equal(job.memory.validSamples, [7,1028][i]);
    assert.equal(job.memory.incrementalPrivateMiB, [165.33984375,183.44140625][i]);
    assert.equal(job.cleanupMiB, (job.after.privateBytes-r.loaded.privateBytes)/1048576);
    assert.ok(job.cleanupMiB <= 96);
    assert.match(job.terminalMetrics, /Queued0 B.*Conversion workers2/);
  }
});
