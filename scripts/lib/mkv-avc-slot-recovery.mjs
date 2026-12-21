import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { workerRole } from "./mkv-worker-lifetimes.mjs";

// The prior cleanup check failed. Its decoded output is a content reference
// only, not a successful session, and never substitutes for fresh validation.
export const slotContent = Object.freeze({
  file: "evidence/2026-12-21T11-46-55-857Z-mkv-avc-mp4.json",
  digest: "74ae1ecc4eec216ce0de662131c7649b0f41733636309fc1e420d5b707044d86",
  input: "e789415a354756ae51bdf56884123a16c263548418c0a955559302106295826f",
  output: "3df22925fc06b17fef388c2e3b671c35ebb0dea166e22cee5aadc2e92e0ebcb5",
  threshold: 2 ** 32,
});

// Pinned release range and user disclosures. The native core, output
// pipeline, input reader, timing and media handling have not changed.
export const releaseAdmission = Object.freeze({
  limit: 5420421371,
  picker: "evidence/2026-12-21T12-55-05-693Z-mkv-publication-ui.json",
  pickerHash: "10e3305154b808a2a0e44617b656fc1b1394d36fd755d00c1b3ffbc1808cda64",
  changes: Object.freeze({
    "lib/mkv-iso-clock-qualification.ts": "c57b9953706644691ce240fe408ce830ac17692a391d4898c40bfed42a10c5dd",
    "app/converter/ConverterApp.tsx": "55433a4b4f4be5b37fb027a06e1f8f6c094a663283fbce0262631a0df146fd1d",
    "workers/conversion.worker.ts": "5512c10bde283c8ec7955d583de01fc3bf52baf38ad4572e9504b27141014dc7",
    "lib/capability-registry.ts": "510a37baf3ceded434a9210a5f76de68ca1ab30f87e0f43d48c7982c3c28aaac"
  }),
});

export async function checkSlotReference(r) {
  const bytes = await readFile(new URL("../../"+slotContent.file, import.meta.url));
  assert.equal(createHash("sha256").update(bytes).digest("hex"),slotContent.digest);
  const prior = JSON.parse(bytes);
  assert.equal(prior.status,"failed-mkv-avc-probe-slot5gb");
  assert.equal(prior.inputs[0].sha256, slotContent.input);
  assert.equal(prior.jobs.length,3);
  assert.ok(prior.jobs.every(j=>j.state==="complete" && !j.validation.errors.length &&
    j.validation.sha256===slotContent.output && j.outputRemoved));
  assert.deepEqual(r.inputs,prior.inputs);
  if (r.releaseAdmission) {
    assert.deepEqual(r.releaseAdmission,releaseAdmission);
    assert.equal(r.probeTrial,"release5gb");
    assert.equal(Number(r.inputs[0].facts.format.size),releaseAdmission.limit);
    const {directReleaseAssets,build,pin,avcMp4} = prior.staged;
    assert.deepEqual(r.staged,{directReleaseAssets,build,pin,avcMp4});
  } else assert.deepEqual(r.staged,prior.staged);
  assert.deepEqual(r.browser,prior.browser);
  assert.deepEqual(r.releaseProof,prior.releaseProof);
  assert.notEqual(r.runtime,prior.runtime);
  if (r.browserBirth) assert.notEqual(r.browserBirth.createdAt,prior.browserBirth.createdAt);
  for (const [name,hash] of Object.entries(prior.sourcePins)) {
    if (name.startsWith("scripts/")) continue;
    // Publication replaces the evidence entry *after* the measurement.
    // The original and exact released manifests are both authenticated;
    // neither is a change to the runtime or a wildcard for other files.
    if (r.releaseAdmission && name==="evidence/public-profile-evidence.json" &&
        r.sourcePins[name]==="33a80527fb11c15ca1772dd03318ceaeca248d3c322cd99f31839b917a79bde0") continue;
    assert.equal(r.sourcePins[name],r.releaseAdmission?.changes[name] ?? hash,name);
  }
}

// Self-contained: installed by Playwright in the one disposable converter
// worker, after inspection. No bytes or handles leave the worker. Only the
// failing call is intercepted; restore the API before propagating the error.
export function rejectLateWrite({origin,threshold}) {
  if (globalThis.location.origin !== origin || !/^http:\/\/127\.0\.0\.1:\d+$/.test(origin) ||
    threshold !== 2 ** 32) throw new Error("Not the local large-file test");
  const stream = globalThis.FileSystemWritableFileStream.prototype;
  const write = stream.write;
  let position = 0;
  stream.write = async function(operation) {
    const view = operation instanceof Uint8Array ? operation : operation.data;
    const at = operation instanceof Uint8Array ? position : operation.position ?? position;
    const size = view.byteLength;
    if (!Number.isSafeInteger(at) || at < 0 || !(size > 0 && size <= 262144))
      throw new Error("Invalid test write");
    if (at >= threshold) {
      stream.write = write;
      throw new Error("The destination rejected a bounded write at byte " + at + ".");
    }
    await write.call(this,operation);
    position = at+size;
  };
  return threshold;
}

export async function armLateWrite(page,baseURL,wide=false) {
  const origin = new URL(baseURL).origin;
  assert.equal(page.url(), origin+"/?test=1&directory=1"+(wide ? "&mkv-direct=avc-wide" : ""));
  const workers = page.workers().filter(w=>workerRole(w.url(),origin)==="conversion");
  assert.equal(workers.length,1);
  const threshold = slotContent.threshold;
  assert.equal(await workers[0].evaluate(rejectLateWrite,{origin,threshold}),threshold);
  return threshold;
}

export function checkLateStop(j) {
  const m = j.metrics, t = m.mkvOutputTransfer, pipe = t.pipeline;
  assert.ok(["cancel","reject"].includes(j.action) && j.emptyOrAbsent);
  assert.ok(m.outputBytes >= slotContent.threshold && m.outputBytes < 5420812642);
  assert.equal(pipe.completedBytes,m.outputBytes);
  assert.deepEqual(t.avcSlot,{capacityBytes:262144,allocations:1,released:true});
  assert.ok(pipe.completed && !t.borrowedBytes && !t.slotWorker);
  assert.deepEqual([m.activeWorkerCount,m.peakWasmMemoryBytes,m.sharedArrayBufferBytes],[1,33554432,4]);
  assert.deepEqual([m.peakPendingOperations,m.pendingOperations,m.queuedBytes],[1,0,0]);
  for (const k of ["maxReadChunkBytes","maxWriteChunkBytes","peakQueuedBytes"])
    assert.ok(m[k]>0 && m[k]<=262144);
  assert.ok(m.mkvInputLifecycle.opened && m.mkvInputLifecycle.opened===m.mkvInputLifecycle.released &&
    !m.mkvInputLifecycle.releaseFailures);
  if (j.action==="reject") {
    assert.equal(j.state,"error");
    assert.equal(j.rejectAt,slotContent.threshold);
    assert.equal(j.error,"The destination rejected a bounded write at byte "+m.outputBytes+".");
    assert.ok(m.outputBytes < j.rejectAt+262144);
    assert.equal(pipe.submitted,pipe.completed+1);
    assert.ok(t.copiedBytes>m.outputBytes && t.copiedBytes<=m.outputBytes+262144);
  } else {
    assert.equal(j.state,"cancelled");
    assert.ok(j.acknowledged>=slotContent.threshold && j.acknowledged<=m.outputBytes);
    assert.equal(pipe.submitted,pipe.completed);
    assert.equal(t.copiedBytes,m.outputBytes);
  }
}
