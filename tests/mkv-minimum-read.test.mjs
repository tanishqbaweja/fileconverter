import assert from "node:assert/strict";
import test from "node:test";
import { readMkvMinimum } from "../workers/mkv-minimum-read.ts";

test("a short final request sets a byte minimum on one reusable slot, including at EOF", async () => {
  let next = 0;
  const stream = new ReadableStream({ type: "bytes", pull(controller) {
    const request = controller.byobRequest;
    const size = Math.min(request.view.byteLength, 16384, 262147 - next);
    request.view.fill(next === 262144 ? 32 : 31, 0, size);
    next += size;
    request.respond(size);
    if (next === 262147) controller.close();
  } });
  const reader = stream.getReader({ mode: "byob" });
  try {
    const buffer = new Uint8Array(262144);
    const first = await readMkvMinimum(reader, buffer);
    assert.equal(buffer.byteLength, 0);
    assert.equal(first.value.byteLength, 262144);
    assert.ok(first.value.every(v => v === 31));
    const last = await readMkvMinimum(reader, first.value.subarray(0, 3));
    assert.deepEqual([...last.value], [32, 32, 32]);
    assert.equal(last.value.buffer.byteLength, 262144);
  } finally { reader.releaseLock(); }
});

test("only valid fixed backing and prefix lengths reach the reader; errors propagate", async () => {
  let calls = 0;
  const reader = { async read(view, options) {
    calls++;
    assert.equal(options.min, view.byteLength);
    throw new Error("disk error");
  } };
  const slot = new Uint8Array(262144);
  for (const v of [slot.subarray(0, 0), slot.subarray(1), new Uint8Array(262145), new Uint8Array(1024)])
    assert.throws(() => readMkvMinimum(reader, v), /Invalid MKV/);
  await assert.rejects(readMkvMinimum(reader, slot.subarray(0, 333)), /disk error/);
  assert.equal(calls, 1);
});
