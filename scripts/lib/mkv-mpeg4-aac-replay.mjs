import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";

const read = file => readFile(new URL("../../" + file, import.meta.url));
const sha = data => createHash("sha256").update(data).digest("hex");

async function recordedSession(file, pin) {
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
  assert.equal(r.archive.file, file.replace(".json", "-native.json.gz"));
  const gz = await read(r.archive.file);
  assert.equal(sha(gz), r.archive.sha256);
  const samples = JSON.parse(gunzipSync(gz, { maxOutputLength: 16 * 1048576 }));
  return { r, samples };
}

function observedJob(r, j, samples) {
  assert.deepEqual(j.memory, summarizeProtectedWindow(samples, { start: j.start, end: j.end }, r.blank.privateBytes));
  assert.equal(j.memory.unavailableSamples, 0);
  assert.equal(j.cleanupAboveIdleMiB, (j.after.privateBytes - r.loaded.privateBytes) / 1048576);
  assert.ok(j.outputRemoved && j.after.stable);
  assert.ok([64, 96].includes(r.staged.build.heapBytes / 1048576));
  assert.equal(j.metrics.peakWasmMemoryBytes, r.staged.build.heapBytes);
  if (r.staged.build.heapBytes === 64 * 1048576)
    assert.ok(j.workerClosedAt >= j.start && j.workerClosedAt <= Date.parse(j.after.lastTimestamp));
}

export async function replay(file, pin) {
  const { r, samples } = await recordedSession(file, pin);
  assert.equal(r.jobs.length, 2);
  for (const [i, j] of r.jobs.entries()) {
    const input = r.inputs[i].facts;
    observedJob(r, j, samples);
    assert.ok(j.cleanupAboveIdleMiB <= 96);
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

export async function recoverySession(file, pin) {
  const { r, samples } = await recordedSession(file, pin);
  const parent = await replay(r.prior.file, r.prior.sha256);
  assert.equal(parent.status, "passed-private-mkv-mpeg4-aac-fixtures");
  assert.deepEqual(parent.staged.build, r.staged.build);
  assert.deepEqual(parent.browser, r.browser);
  assert.deepEqual(parent.inputs, r.inputs);
  assert.deepEqual(r.originalBefore, {
    bytes: 2958573265, sha256: "31f36695b5b44c62125a9e4264e84dc085accd21c02cc3487aae597f54b9db34",
  });
  assert.deepEqual(r.originalAfter, r.originalBefore);
  const jobs = r.jobs.filter(j => j.end);
  assert.ok(jobs.length > 0 && jobs.length <= 4);
  for (const [i, j] of jobs.entries()) {
    observedJob(r, j, samples);
    assert.equal(j.state, ["cancelled", "complete", "error", "complete"][i]);
    const life = j.metrics.mkvInputLifecycle;
    assert.ok(life.opened && life.opened === life.released && !life.releaseFailures);
    assert.deepEqual([j.metrics.pendingOperations, j.metrics.queuedBytes], [0, 0]);
    if (i % 2) {
      assert.deepEqual(j.validation, parent.jobs[1].validation);
    } else {
      assert.ok(j.protectedOriginal && j.selection.completeOriginalSelected && j.emptyOrAbsent);
      if (i === 0) assert.ok(j.acknowledged >= 1048576);
      else assert.match(j.error, /destination rejected a bounded write/i);
    }
  }
  const passed = jobs.length === 4 && jobs.every(j => j.cleanupAboveIdleMiB <= 96);
  assert.equal(r.status === "passed-private-mkv-mpeg4-aac-recovery", passed);
  return { report: r, samples };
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
