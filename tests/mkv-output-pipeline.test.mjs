import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { summarizeProtectedWindow } from "../scripts/lib/mkv-protected-repeat-contract.mjs";
import { readPipelineMkvRecovery } from "../scripts/lib/mkv-current-production-recovery.mjs";
import { requirePipelineOriginal } from "../scripts/lib/mkv-pipeline-original.mjs";
import { pipeline5Gb, requirePipeline5Gb } from "../scripts/lib/mkv-pipeline-5gb.mjs";
import { headerProtectedReference, readHeaderProtectedReference } from "../scripts/lib/mkv-header-protected-reference.mjs";
import { build } from "esbuild";
import test from "node:test";
import { requireMkvOutputPipeline, CORRECTED_DIRECT_MKV_WRITE_BYTES } from "../lib/mkv-corrected-direct-qualification.ts";

const built = await build({ stdin: { contents: `
  export { createMkvOutputPipeline } from "./workers/mkv-output-pipeline";
  export { reuseCorrectedDirectMkvOutput } from "./workers/mkv-corrected-direct-output";`,
  resolveDir: process.cwd() }, format: "esm", platform: "browser", bundle: true, write: false });
const { createMkvOutputPipeline, reuseCorrectedDirectMkvOutput } = await import("data:text/javascript;base64," +
  Buffer.from(built.outputFiles[0].contents).toString("base64"));

function setup() {
  let cancelled = false;
  const calls = [], stats = { submitted: 0, completed: 0, completedBytes: 0, blockedHandoffs: 0, readsDuringWrite: 0 };
  const transfer = { strategy: "copy", borrowedBytes: 0, copiedBytes: 0, pipeline: stats };
  const metrics = { outputBytes: 0, peakQueuedBytes: 0, maxWriteChunkBytes: 0, mkvOutputTransfer: transfer };
  const writer = reuseCorrectedDirectMkvOutput({
    requiresOwnedWriteBuffer: true, maximumWriteBytes: CORRECTED_DIRECT_MKV_WRITE_BYTES,
    write({ position, data }) {
      const gate = Promise.withResolvers();
      calls.push({ position, data, gate });
      return gate.promise;
    },
  }, transfer);
  const queue = createMkvOutputPipeline(writer, metrics, () => {
    if (cancelled) throw new DOMException("Cancelled", "AbortError");
  });
  return { queue, calls, metrics, stats, cancel() { cancelled = true; } };
}

test("only the explicit corrected, owned-slot localhost mode enables pipelining", () => {
  assert.equal(requireMkvOutputPipeline(undefined, true, false, false), false);
  assert.equal(requireMkvOutputPipeline(true, true, false, false), true);
  for (const args of [[true,false,false,false], [true,true,true,false], [true,true,false,true], ["true",true,false,false]])
    assert.throws(() => requireMkvOutputPipeline(...args));
});

test("a blocked write frees Wasm but never its owned slot, and only acknowledged data advances the high-water mark", async () => {
  const { queue, calls, metrics, stats } = setup();
  const source = new Uint8Array(new SharedArrayBuffer(3));
  source.set([1, 2, 3]);
  const offset = 2 ** 32 + 31;
  assert.equal(await queue.write(offset, source), 3);
  source.fill(4);
  queue.beforeRead();
  const next = queue.write(0, source);
  assert.deepEqual([...calls[0].data], [1, 2, 3]);
  assert.equal(metrics.outputBytes, 0);
  assert.equal(calls.length, 1);
  assert.equal(metrics.queuedBytes, 3);
  await assert.rejects(queue.write(0, source), /Overlapping/);
  calls[0].gate.resolve();
  await next;
  assert.equal(calls[1].data.buffer, calls[0].data.buffer);
  assert.deepEqual([...calls[1].data], [4, 4, 4]);
  assert.equal(metrics.outputBytes, offset + 3);
  assert.equal(metrics.pendingOperations, 1);
  const drained = queue.drain();
  calls[1].gate.resolve();
  await drained;
  assert.deepEqual([metrics.outputBytes, metrics.pendingOperations, metrics.queuedBytes], [offset + 3, 0, 0]);
  assert.deepEqual(stats, { submitted: 2, completed: 2, completedBytes: 6, blockedHandoffs: 1, readsDuringWrite: 1 });
});

test("late failure survives native exit and blocks further reads, writes and success", async () => {
  const { queue, calls, metrics } = setup();
  const fault = new Error("disk failed"), bytes = new Uint8Array(12);
  await queue.write(0, bytes);
  calls[0].gate.reject(fault);
  await assert.rejects(queue.drain(), e => e === fault);
  assert.throws(queue.beforeRead, e => e === fault);
  await assert.rejects(queue.write(0, bytes), e => e === fault);
  assert.deepEqual([calls.length, metrics.outputBytes, metrics.queuedBytes, metrics.pendingOperations], [1, 0, 0, 0]);
});

test("cancellation during backpressure prevents a second write", async () => {
  const { queue, calls, cancel } = setup();
  await queue.write(0, new Uint8Array(7));
  const next = queue.write(7, new Uint8Array(7));
  cancel();
  calls[0].gate.resolve();
  await assert.rejects(next, { name: "AbortError" });
  await queue.drain();
  assert.equal(calls.length, 1);
});

test("pipeline recovery binds the served progress display and the stylesheet, not only the worker", async () => {
  const file = "evidence/2026-12-20T13-53-05-165Z-mkv-pipeline-small.json";
  const bytes = await readFile(file), r = JSON.parse(bytes), [a] = r.arms;
  const ref = { file, sha256: "f5b27ba8fe3100d3bd08b8819391fb14f9a0d64e1ca2e8ba62ae833f2c6f02c4" };
  const verify = (pins, value = bytes, reference = ref) =>
    readPipelineMkvRecovery(value, r.candidateBuild, pins, reference, a.browser);
  assert.ok(verify(r.sourcePins).pipelineChecked);
  for (const key of ["app/globals.css", "dist/client" + a.progressDisplay.sheet])
    assert.throws(() => verify({ ...r.sourcePins, [key]: "0".repeat(64) }));
  a.progressDisplay.transition = "width";
  const changed = Buffer.from(JSON.stringify(r));
  assert.throws(() => verify(r.sourcePins, changed, { file, sha256: createHash("sha256").update(changed).digest("hex") }));
});

test("the progress build passes full-original validation and both memory gates before scaling", async () => {
  const proof = await requirePipelineOriginal("evidence/2026-12-20T13-54-28-211Z-mkv-pipeline-original-repeats.json",
    "67d743b62f94141c307ea4db78b7bd9d56617f549731138a400a7b2615cfd16f");
  assert.equal(proof.file, "evidence/2026-12-20T13-53-05-165Z-mkv-pipeline-small.json");
  assert.ok(proof.pipelineChecked);
});

test("near-10 GB requires 5.35 GB repeats with all original samples and the same production code", async () => {
  const r = JSON.parse(await readFile(pipeline5Gb.file));
  assert.deepEqual(await requirePipeline5Gb(readFile, r), r.pipelineOriginalReference);
  const altered = { ...r, sourcePins: { ...r.sourcePins, "workers/media-remux.ts": "0".repeat(64) } };
  await assert.rejects(requirePipeline5Gb(readFile, altered), /media-remux/);
  await assert.rejects(requirePipeline5Gb(file => file === r.arms[1].archive.file ? Buffer.from("missing") : readFile(file), r));
  const next = { ...r.productionDirectRecoveryReference, workerSha256: "0".repeat(64) };
  await assert.rejects(requirePipeline5Gb(readFile, { ...r, productionDirectRecoveryReference: next }));
});

test("the earlier four correct outputs cannot authorize scaling after failed cold cleanup", async () => {
  const file = "evidence/2026-12-20T13-35-24-978Z-mkv-pipeline-original-repeats.json";
  await assert.rejects(requirePipelineOriginal(file, "3c0769072ba83d11747dad031aa7737d406b7a3cb0b3806d1607b1ce022c5044"), /No scaling/);
  await assert.rejects(requirePipelineOriginal(file, "0".repeat(64)));
});

test("all four complete MP4s match, but retained full-tree memory still rejects the pipeline", async () => {
  const sha = bytes => createHash("sha256").update(bytes).digest("hex");
  const bytes = await readFile("evidence/2026-12-20T13-35-24-978Z-mkv-pipeline-original-repeats.json");
  assert.equal(sha(bytes), "3c0769072ba83d11747dad031aa7737d406b7a3cb0b3806d1607b1ce022c5044");
  const r = JSON.parse(bytes);
  assert.equal(r.status, "failed-not-acceptance");
  assert.deepEqual(r.originalAfter, r.originalBefore);
  const ref = readHeaderProtectedReference(await readFile(headerProtectedReference.file), r.candidateBuild);
  assert.deepEqual(r.arms.map(a => a.cases.length), [3, 1]);
  const retention = [];
  let valid = 0;
  for (const a of r.arms) {
    assert.equal(a.mediaInspection.created, a.cases.length);
    assert.equal(a.mediaInspection.closed, a.mediaInspection.created);
    assert.ok(a.ownedRuntimeRemoved && a.serverCleanup.ownedRootAbsent);
    assert.deepEqual(a.forbiddenRequests, []);
    const packed = await readFile(a.archive.file);
    assert.equal(sha(packed), a.archive.sha256);
    const rows = JSON.parse(gunzipSync(packed, { maxOutputLength: 32 * 1048576 }));
    const medianRow = baseline => rows.find(row => row.timestamp >= baseline.firstTimestamp &&
      row.timestamp <= baseline.lastTimestamp && row.privateBytes === baseline.privateBytes);
    for (const [i, job] of a.cases.entries()) {
      assert.equal(job.selection.reselected, i !== 0);
      assert.equal(job.validation.outputSha256, ref.outputSha256);
      assert.equal(job.metrics.outputBytes, ref.outputBytes);
      assert.ok(job.outputRemoved && job.metrics.mkvOutputTransfer.pipeline.readsDuringWrite > 0);
      const replay = summarizeProtectedWindow(rows, job.conversionWindow, a.blank.privateBytes);
      assert.deepEqual(replay, job.memory);
      assert.equal(replay.unavailableSamples, 0);
      valid += replay.validSamples;
      const before = medianRow(a.loaded), after = medianRow(job.cleanupStable);
      const increase = (after.privateBytes - before.privateBytes) / 1048576;
      retention.push(increase);
      if (increase <= r.cleanupLimitMiB) continue;
      const sameBirth = (x, y) => x.pid === y.pid && x.parentPid === y.parentPid &&
        x.creationFileTime === y.creationFileTime && x.createdAt === y.createdAt;
      const changes = after.processes.map(p => {
        const prior = before.processes.find(b => sameBirth(b, p));
        const role = a.observer.birthTypeCapture.records.find(b => sameBirth(b, p));
        return [role?.type, prior ? (p.privateBytes - prior.privateBytes) / 1048576 : null];
      }).filter(([, change]) => change !== null).sort((x, y) => y[1] - x[1]);
      assert.deepEqual(changes.slice(0, 2), [["renderer", 115.5390625], ["browser", 21.9296875]]);
    }
  }
  assert.equal(valid, 500);
  assert.deepEqual(retention, [36.671875, 43.625, 54.72265625, 130.41015625]);
  assert.equal(r.cleanupLimitMiB, 96);
  assert.equal(r.publicAcceptance, false);
});
