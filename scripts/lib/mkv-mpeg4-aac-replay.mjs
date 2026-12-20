import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";

const read = file => readFile(new URL("../../" + file, import.meta.url));
const sha = data => createHash("sha256").update(data).digest("hex");

// The successful cold proof predates the wait for the test bridge on reload.
// Require a byte-for-byte reversible, two-place observer change. Never omit a
// production, validator or packaging pin, or reinterpret the failed recovery.
export async function verifyReadinessChange(before, current) {
  const file = "scripts/lib/check-mkv-mpeg4-aac.mjs";
  const bytes = await read(file);
  assert.equal(sha(bytes), current[file]);
  if (before[file] === current[file]) {
    assert.deepEqual(current, before);
    return { changed: false };
  }
  const old = "53bef1a0816f7b98941f75e2bfc86caec166a1a41c84a3fb86f63e48c3196536";
  const fixed = "26a537cae22d5b8322aeb6e6ffbeef52302501c36590562945913b739fe0d029";
  assert.equal(current[file], fixed);
  const original = bytes.toString("utf8")
    .replace('  const { verifyReadinessChange } = await import("./mkv-mpeg4-aac-replay.mjs");\n' +
      '  report.recoverySourceProof = await verifyReadinessChange(prior.sourcePins, report.sourcePins);',
      '  assert.deepEqual(prior.sourcePins, report.sourcePins);')
    .replace("window.__WITHIN_TEST__?.getState().workerStatus", "window.__WITHIN_TEST__.getState().workerStatus");
  assert.equal(sha(original), old);
  assert.deepEqual({ ...current, [file]: old }, before);
  return { changed: true, file, old, fixed, reversedExactly: true, observerSha256: sha(await read("scripts/lib/mkv-mpeg4-aac-replay.mjs")) };
}

export async function replay(file, pin) {
  const bytes = await read(file);
  assert.equal(sha(bytes), pin);
  const r = JSON.parse(bytes);
  assert.equal(r.staged.build.publicAcceptance, false);
  assert.ok(r.blank.stable && r.loaded.stable && r.headless && r.windowsHide);
  assert.deepEqual(r.forbiddenRequests, []);
  assert.ok(r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  for (const item of r.served) {
    assert.equal(item.sha256, r.staged.build.files[item.relative.split("/").at(-1)].sha256);
    assert.ok(item.securityHeadersVerified && r.engineRequests.includes("/" + item.relative));
  }
  const gz = await read(r.archive.file);
  assert.equal(sha(gz), r.archive.sha256);
  const samples = JSON.parse(gunzipSync(gz, { maxOutputLength: 16 * 1048576 }));
  assert.equal(r.jobs.length, 2);
  for (const [i, j] of r.jobs.entries()) {
    const input = r.inputs[i].facts;
    assert.deepEqual(j.memory, summarizeProtectedWindow(samples, { start: j.start, end: j.end }, r.blank.privateBytes));
    assert.equal(j.memory.unavailableSamples, 0);
    assert.equal(j.cleanupAboveIdleMiB, (j.after.privateBytes - r.loaded.privateBytes) / 1048576);
    assert.ok(j.outputRemoved && j.cleanupAboveIdleMiB <= 96);
    assert.equal(j.metrics.peakWasmMemoryBytes, 96 * 1048576);
    assert.ok(j.metrics.peakQueuedBytes <= 262144 && j.metrics.peakPendingOperations === 1);
    const v = j.validation;
    if (!v) continue;
    assert.deepEqual(v.structure.streams.map(s => s.codec_name), ["mpeg4", "aac"]);
    assert.deepEqual(v.pts, { count: Number(input.streams[0].nb_read_packets), maxErrorSeconds: 0 });
    assert.equal(v.aac.packets, Number(input.streams[1].nb_read_packets));
    assert.ok(v.aac.packetBytesIdentical);
    assert.equal(v.aac.initialSkipSamples, input.skipSamples);
    assert.equal("1,a," + v.decodedAudio, input.decoded[1]);
    assert.equal(v.timeline.tracks[1].edits[0].mediaTimeTicks, String(input.skipSamples));
  }
  return r;
}

export function sameSettings(a, b) {
  assert.deepEqual(a.inputs, b.inputs);
  assert.deepEqual(a.browser, b.browser);
  for (const [i, job] of a.jobs.entries()) assert.equal(job.plan, b.jobs[i].plan);
  for (const [name, pin] of Object.entries(a.sourcePins)) {
    if (!name.startsWith("scripts/")) assert.equal(b.sourcePins[name], pin, name);
  }
  const first = a.staged.build, second = b.staged.build;
  for (const key of ["config", "sdk", "release", "heapBytes", "mov"])
    assert.deepEqual(first[key], second[key], key);
  assert.deepEqual(first.link.slice(1, -1), second.link.slice(1, -1));
  assert.deepEqual(first.files["config_components.h"], second.files["config_components.h"]);
  assert.notEqual(first.files["within-mkv-mpeg4.wasm"].sha256, second.files["within-mkv-mpeg4.wasm"].sha256);
}
