import assert from "node:assert/strict";
import test from "node:test";
import { createMkvAheadInput } from "../workers/mkv-ahead-input.ts";

const slot = 262144;

test("one transferable read-ahead slot handles smaller requests, nonsequential seeks, and EOF exactly", async () => {
  const bytes = Uint8Array.from({ length: slot * 3 + 71 }, (_, i) => (i * 31 ^ (i >>> 8)) & 255);
  const source = createMkvAheadInput(new Blob([bytes]), () => {});
  const output = new Uint8Array(slot);
  const verify = async (at, size) => {
    const view = output.subarray(0, size);
    const count = await source.read(at, view);
    assert.ok(count > 0 && count <= size);
    assert.deepEqual(view.subarray(0, count), bytes.subarray(at, at + count));
    return count;
  };
  let at = await verify(0, slot);
  const reads = source.stats.reads;
  assert.equal(source.stats.aheadReads, 1);
  at += await verify(at, 113);
  assert.equal(source.stats.reads, reads, "A smaller request consumes the buffered prefix without rereading it");
  at += await verify(at, slot);
  assert.ok(at > slot);
  await verify(412, 97);
  assert.equal(source.stats.seeks, 1);
  assert.equal(source.stats.released, 1);
  await verify(bytes.length - 71, 256);
  assert.equal(await source.read(bytes.length, output), 0);
  await source.close();
  assert.equal(source.stats.opened, source.stats.released);
  assert.equal(source.stats.fulfilledBytes, source.stats.deliveredBytes + source.stats.discardedBytes);
  assert.ok(source.stats.aheadHits > 0 && source.stats.maximumReadBytes <= slot);
  assert.equal(source.stats.maximumBufferBytes, slot);
  assert.equal(source.stats.peakPendingReads, 1);
  await assert.rejects(source.read(0, output), /one active native read/);
});

test("cancelled speculative reads are settled before unlocking; the source opens no second reader", async () => {
  const pendingPull = Promise.withResolvers();
  let pulls = 0, cancelled = false;
  const stream = new ReadableStream({ type: "bytes", pull(controller) {
    pulls++;
    if (pulls === 1) {
      controller.byobRequest.view.fill(73);
      controller.byobRequest.respond(controller.byobRequest.view.byteLength);
    } else return pendingPull.promise;
  }, cancel() { cancelled = true; pendingPull.resolve(); } });
  const source = createMkvAheadInput({ size: slot * 2, slice() { return { stream: () => stream }; } }, () => {});
  assert.equal(await source.read(0, new Uint8Array(slot)), slot);
  assert.equal(source.stats.aheadReads, 1);
  await source.close();
  assert.equal(stream.locked, false);
  assert.equal(cancelled, true);
  assert.equal(source.stats.opened, 1);
  assert.equal(source.stats.allocations, 1);
  assert.equal(source.stats.fulfilledBytes, slot);
});

test("a speculative failure is consumed only if the caller needs that range", async () => {
  const original = new Error("underlying read failed");
  for (const readAgain of [true, false]) {
    let reads = 0;
    const stream = new ReadableStream({ type: "bytes", pull(controller) {
      if (++reads === 1) controller.byobRequest.respond(controller.byobRequest.view.byteLength);
      else controller.error(original);
    } });
    const source = createMkvAheadInput({ size: slot * 2, slice() { return { stream: () => stream }; } }, () => {});
    const buffer = new Uint8Array(slot);
    assert.equal(await source.read(0, buffer), slot);
    if (readAgain) await assert.rejects(source.read(slot, buffer), error => error === original);
    // As with the production source, the actual reader cancellation error
    // remains explicit, but the lock is released either way.
    await assert.rejects(source.close(), error => error === original);
    assert.equal(stream.locked, false);
  }
});
