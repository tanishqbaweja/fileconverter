import assert from "node:assert/strict";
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
