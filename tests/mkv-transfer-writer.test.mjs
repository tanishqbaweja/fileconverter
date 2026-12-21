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
      hooks.command?.(data, transfers);
      if (data.kind === "snapshot") data = structuredClone(data);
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
  runInNewContext(Buffer.from(child).toString(), { self: scope, Uint8Array, ArrayBuffer, SharedArrayBuffer, Error });
  const transfer = { pipeline: { submitted: 0, completed: 0, completedBytes: 0, blockedHandoffs: 0, readsDuringWrite: 0 },
    strategy: "copy", copiedBytes: 0, borrowedBytes: 0 };
  const opening = openTransferredMkvOutput({ async createWritable(o) {
    assert.equal(o.keepExistingData, false);
    return { getWriter() {
      return {
        async write(chunk) {
          if (chunk.type === "truncate") trace.push(["truncate", chunk.size]);
          else {
            const view = chunk.data ?? chunk;
            assert.equal(view.buffer.byteLength, 1048576);
            trace.push(["write", chunk.position, ...view]);
          }
          await hooks.write?.(chunk);
        },
        async abort() { trace.push("abort"); },
        async close() { trace.push("close"); await hooks.close?.(); },
        releaseLock() { trace.push("unlock"); },
      };
    } };
  } }, transfer, () => worker, hooks.snapshot);
  return { opening, trace, transfer, stopped: () => stops };
}

async function snapshot(hooks = {}) {
  const result = setup({ snapshot: true, ...hooks });
  const writer = await result.opening;
  const metrics = { outputBytes: 0, peakQueuedBytes: 0, maxWriteChunkBytes: 0, mkvOutputTransfer: result.transfer };
  const queue = createMkvOutputPipeline(writer, metrics, () => {});
  return { ...result, writer, metrics, queue };
}

test("snapshot binds the shared heap once, releases AVIO after copy and the same slot only after commit", async () => {
  const gate = Promise.withResolvers(), commands = [], views = [];
  const { writer, metrics, queue, transfer, trace, stopped } = await snapshot({
    command(c, list) {
      if (c.kind !== "snapshot") return;
      assert.equal(list.length, 0);
      assert.equal(c.data, undefined);
      commands.push([Object.hasOwn(c,"heap"), c.start, c.length]);
    },
    write(c) {
      if (c.type === "truncate") return;
      views.push(c.data ?? c);
      return gate.promise;
    },
  });
  const memory = new WebAssembly.Memory({ initial: 1, maximum: 3, shared: true });
  const src = new Uint8Array(memory.buffer, 20, 3);
  src.set([1,2,3]);
  const first = queue.write(0, src);
  assert.equal(transfer.copiedBytes, 0);
  assert.equal(await first, 3);
  src.fill(99);
  assert.deepEqual([...views[0]], [1,2,3]);
  assert.equal(transfer.copiedBytes, 3);
  assert.equal(metrics.outputBytes, 0);
  assert.equal(metrics.queuedBytes, 3);
  const second = queue.write(2 ** 32 + 1, src.subarray(1));
  await assert.rejects(writer.close(), /one operation/);
  assert.equal(commands.length, 1);
  gate.resolve();
  await second;
  await queue.drain();
  assert.equal(metrics.outputBytes, 2 ** 32 + 3);
  memory.grow(1);
  await queue.write(1, new Uint8Array(memory.buffer, 65536, 1));
  await queue.drain();
  await writer.truncate(2);
  await writer.close();
  assert.ok(views.every(v => v.buffer instanceof ArrayBuffer && v.buffer === views[0].buffer));
  assert.deepEqual(commands, [[true,20,3], [false,21,2], [true,65536,1]]);
  assert.deepEqual(trace, [["truncate",0], ["write",undefined,1,2,3], ["write",2 ** 32 + 1,99,99],
    ["write",1,0], ["truncate",2], "close", "unlock"]);
  assert.deepEqual(transfer.snapshot, { heapBindings: 2, acknowledged: 3, slotAllocations: 1 });
  assert.deepEqual([transfer.copiedBytes, transfer.pipeline.completedBytes, metrics.pendingOperations, stopped()], [6,6,0,1]);
});

test("snapshot rejects unshared or out-of-bounds memory; a rejected disk write never advances progress", async () => {
  const input = new Uint8Array(new SharedArrayBuffer(16), 4, 8);
  const { writer, queue, metrics, stopped, trace } = await snapshot({
    write(c) { if (c.type !== "truncate") throw new Error("sink failure"); },
  });
  await assert.rejects(writer.write(new Uint8Array(1)), /shared native heap/);
  await queue.write(0, input);
  await assert.rejects(queue.drain(), /sink failure/);
  await writer.abort();
  assert.deepEqual([metrics.outputBytes, metrics.pendingOperations, metrics.queuedBytes, stopped()], [0,0,0,1]);
  assert.deepEqual(trace.slice(-2), ["abort", "unlock"]);
  const corrupt = await snapshot({ command(c) { if (c.kind === "snapshot") c.start = 10; } });
  await assert.rejects(corrupt.queue.write(0, input), /snapshot extent/);
  assert.equal(corrupt.transfer.copiedBytes, 0);
  assert.deepEqual(corrupt.trace, [["truncate",0], "abort", "unlock"]);
});

test("a missing or mismatched copy acknowledgement never releases AVIO as a successful write", async () => {
  for (const invalid of [0, 9, undefined]) {
    const { queue, stopped, transfer } = await snapshot({ reply(r) {
      if (r.copied) r.copied = invalid;
    } });
    await assert.rejects(queue.write(0, new Uint8Array(new SharedArrayBuffer(8))), /snapshot/);
    assert.equal(transfer.copiedBytes, 0);
    assert.equal(stopped(), 1);
  }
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
