import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import test from "node:test";
import { build } from "esbuild";

const bundle = async (name, format) => (await build({ entryPoints: ["workers/" + name + ".ts"],
  bundle: true, format, platform: "browser", write: false })).outputFiles[0].contents;
const [parent, child] = await Promise.all([bundle("mkv-corrected-direct-output", "esm"), bundle("mkv-transfer.worker", "iife")]);
const { openTransferredMkvOutput } = await import("data:text/javascript;base64," + Buffer.from(parent).toString("base64"));
const { createMkvOutputPipeline } = await import("data:text/javascript;base64," +
  Buffer.from(await bundle("mkv-output-pipeline", "esm")).toString("base64"));

function setup(hooks = {}) {
  const trace = [];
  let stops = 0;
  const worker = {
    postMessage(data, transfers = []) {
      if (transfers.length) {
        const sent = structuredClone(data, { transfer: transfers });
        assert.equal(data.data.buffer.byteLength, 0);
        data = sent;
      }
      queueMicrotask(() => scope.onmessage({ data }));
    },
    terminate() { stops++; },
  };
  const scope = {
    postMessage(reply, transfers) {
      const data = structuredClone(reply, { transfer: transfers });
      if (reply.buffer) assert.equal(reply.buffer.byteLength, 0);
      hooks.reply?.(data);
      queueMicrotask(() => worker.onmessage?.({ data }));
    },
  };
  runInNewContext(Buffer.from(child).toString(), { self: scope, Uint8Array, ArrayBuffer, Error });
  const transfer = { pipeline: {}, strategy: "copy", copiedBytes: 0, borrowedBytes: 0 };
  const opening = openTransferredMkvOutput({ async createWritable(o) {
    assert.equal(o.keepExistingData, false);
    return { getWriter() {
      return {
        async write(chunk) {
          if (chunk.type === "truncate") trace.push(["truncate", chunk.size]);
          else {
            const view = chunk.data ?? chunk;
            assert.equal(view.buffer.byteLength, 1048576);
            if (hooks.large) trace.push(["write", chunk.position, view.length, view[0], view.at(-1)]);
            else trace.push(["write", chunk.position, ...view]);
          }
          await hooks.write?.(chunk);
        },
        async abort() { trace.push("abort"); },
        async close() { trace.push("close"); await hooks.close?.(); },
        releaseLock() { trace.push("unlock"); },
      };
    } };
  } }, transfer, () => worker);
  return { opening, trace, transfer, stopped: () => stops };
}

async function packed(hooks = {}) {
  const control = setup({ large: true, ...hooks }), dest = await control.opening;
  const stats = control.transfer.pipeline;
  Object.assign(stats, { submitted: 0, completed: 0, completedBytes: 0, readsDuringWrite: 0, blockedHandoffs: 0 });
  const metrics = { outputBytes: 0, maxWriteChunkBytes: 0, queuedBytes: 0, pendingOperations: 0,
    peakQueuedBytes: 0, mkvOutputTransfer: control.transfer };
  const pipeline = createMkvOutputPipeline(dest, metrics, () => {
    if (hooks.cancelled?.()) throw new Error("cancelled");
  });
  return { ...control, metrics, stats, dest, pipeline };
}

test("pack contiguous AVIO chunks, split at capacity, flush before a seek and acknowledge the exact tail", async () => {
  const gate = Promise.withResolvers(), seen = Promise.withResolvers();
  const { pipeline, dest, metrics, stats, transfer, trace } = await packed({
    write(c) { if (c.length === 1048576) { seen.resolve(); return gate.promise; } },
  });
  const a = new Uint8Array(700000).fill(1), b = new Uint8Array(400000).fill(2);
  await pipeline.write(0, a);
  a.fill(9);
  assert.equal(metrics.queuedBytes, a.length);
  const spanning = pipeline.write(a.length, b);
  await seen.promise;
  assert.equal(metrics.outputBytes, 0);
  assert.equal(metrics.pendingOperations, 1);
  assert.throws(() => dest.mkvSlot(), /one operation/);
  await assert.rejects(pipeline.write(0, b), /Overlapping/);
  gate.resolve();
  assert.equal(await spanning, b.length);
  b.fill(8);
  assert.equal(metrics.outputBytes, 1048576);
  assert.equal(metrics.queuedBytes, 51424);
  await pipeline.write(2 ** 33, Uint8Array.of(3));
  await pipeline.write(2 ** 33 + 1, Uint8Array.of(4));
  await pipeline.drain();
  await dest.truncate(2 ** 33 + 2);
  await dest.close();
  assert.deepEqual(trace, [["truncate", 0], ["write", undefined, 1048576, 1, 2],
    ["write", undefined, 51424, 2, 2], ["write", 2 ** 33, 2, 3, 4], ["truncate", 2 ** 33 + 2], "close", "unlock"]);
  assert.equal(metrics.outputBytes, 2 ** 33 + 2);
  assert.equal(stats.completedBytes, 1100002);
  assert.deepEqual(transfer.packing, { callbacks: 4, split: 1, seeks: 1, full: 1, tails: 2, discardedBytes: 0 });
});

test("an uncommitted tail is discarded on abort, never counted as saved", async () => {
  const { pipeline, dest, metrics, transfer, trace } = await packed();
  await pipeline.write(0, Uint8Array.of(5));
  await pipeline.drain(false);
  await dest.abort();
  assert.equal(transfer.packing.discardedBytes, 1);
  assert.deepEqual([metrics.outputBytes, metrics.pendingOperations, metrics.queuedBytes], [0, 0, 0]);
  assert.deepEqual(trace, [["truncate", 0], "abort", "unlock"]);
});

test("a rejected full slot never copies the remainder, even when the callback spans slots", async () => {
  const { pipeline, dest, metrics, transfer, stopped } = await packed({
    write(c) { if (!c.type) throw new Error("denied"); },
  });
  await pipeline.write(0, new Uint8Array(800000));
  await assert.rejects(pipeline.write(800000, new Uint8Array(800000)), /denied/);
  await assert.rejects(pipeline.drain(false), /denied/);
  await dest.abort();
  assert.equal(transfer.copiedBytes, 1048576);
  assert.deepEqual([metrics.outputBytes, metrics.pendingOperations, metrics.queuedBytes], [0, 0, 0]);
  assert.equal(stopped(), 1);
});

test("both ends detach the one slot; no concurrent re-use, stale tail or 32-bit offsets", async () => {
  const gate = Promise.withResolvers();
  const { opening, trace, transfer, stopped } = setup({ write(chunk) { if (!chunk.type) return gate.promise; } });
  const writer = await opening;
  const shared = new Uint8Array(new SharedArrayBuffer(3));
  shared.set([1, 2, 3]);
  const write = writer.write(shared);
  shared.fill(9);
  assert.equal(transfer.copiedBytes, 3);
  await assert.rejects(writer.write(shared), /one operation/);
  await assert.rejects(writer.truncate(1), /one operation/);
  await assert.rejects(writer.close(), /one operation/);
  gate.resolve();
  await write;
  await writer.write({ type: "write", position: 2 ** 32 + 5, data: new Uint8Array([4]) });
  await writer.truncate(42);
  await writer.write({ type: "write", position: 1, data: new Uint8Array([5]) });
  await writer.close();
  await writer.abort();
  assert.deepEqual(trace, [["truncate", 0], ["write", undefined, 1, 2, 3], ["write", 2 ** 32 + 5, 4],
    ["truncate", 42], ["write", 1, 5], "close", "unlock"]);
  assert.deepEqual(transfer.slotWorker, { sent: 3, returned: 3, stopped: true, slotBytes: 1048576 });
  assert.equal(stopped(), 1);
});

test("cancellation aborts once, malformed writes never reach the sink", async () => {
  const { opening, trace, stopped } = setup();
  const d = await opening;
  for (const [position, length] of [[0, 0], [0, 1048577], [-1, 1], [Number.MAX_SAFE_INTEGER, 1]])
    await assert.rejects(d.write({ type: "write", position, data: new Uint8Array(length) }));
  await d.write(Uint8Array.of(42));
  await d.abort();
  await d.abort();
  assert.equal(stopped(), 1);
  assert.deepEqual(trace, [["truncate", 0], ["write", undefined, 42], "abort", "unlock"]);
});

for (const phase of ["truncate", "write", "close"]) test(phase + " rejection aborts and releases before failure", async () => {
  const reject = () => { throw new Error("denied"); };
  const { opening, trace, stopped } = setup({
    write(chunk) { if ((chunk.type ?? "write") === phase) reject(); },
    close() { if (phase === "close") reject(); },
  });
  if (phase === "truncate") await assert.rejects(opening, /denied/);
  else {
    const writer = await opening;
    await assert.rejects(phase === "close" ? writer.close() : writer.write(Uint8Array.of(1)), /denied/);
    await writer.abort();
  }
  assert.deepEqual(trace.slice(-2), ["abort", "unlock"]);
  assert.equal(stopped(), 1);
});
