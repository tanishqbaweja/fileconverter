import assert from "node:assert/strict";
import test from "node:test";
import { createInputFeed } from "../workers/mkv-input-feed.ts";

const capacity = 262144;
function harness(size = capacity * 5 + 17) {
  const file = { size };
  const returned = [];
  let stops = 0;
  const worker = {
    postMessage(data, handles) {
      if (data !== file) returned.push(structuredClone(data, { transfer: handles }));
    },
    terminate() { stops++; },
  };
  const feed = createInputFeed(worker, file);
  const send = (id, buffer = new ArrayBuffer(capacity), offset = id * capacity) => {
    const value = new Uint8Array(buffer, 0, Math.min(capacity, size - offset));
    value.fill(id + 1);
    worker.onmessage({ data: { id, position: offset, value } });
    return value;
  };
  return { feed, send, returned, stops: () => stops, worker };
}

test("transfers only consumed slots, in order, including a short final extent", async () => {
  const { feed, send, returned, worker, stops } = harness();
  const blocks = [0, 1, 2, 3].map(i => send(i));
  const destination = new Uint8Array(capacity);
  for (let i = 0; i < 6; i++) {
    const length = i === 5 ? 17 : capacity;
    assert.equal(await feed.read(i * capacity, destination.subarray(0, length)), length);
    assert.equal(destination[0], i + 1);
    assert.equal(destination[length - 1], i + 1);
    if (i < 2) {
      assert.equal(blocks[i].byteLength, 0);
      assert.equal(returned[i].id, i);
      send(i + 4, returned[i].buffer);
    }
  }
  const result = feed.finish();
  worker.onmessage({ data: { complete: true, slots: 4, capacity, sent: 6, peak: 4,
    position: 5 * capacity + 17, released: true } });
  assert.equal((await result).peakQueue, 4);
  assert.equal(returned.length, 2);
  assert.equal(stops(), 1);
});

test("backpressure, worker errors and stop cannot leak or resolve a pending read twice", async () => {
  for (const fault of ["cancel", "duplicate", "wrong-offset", "crash", "truncated", "bad-size"]) {
    const { feed, worker, send, stops } = harness();
    const pending = feed.read(0, new Uint8Array(capacity));
    await assert.rejects(feed.read(0, new Uint8Array(capacity)), /Invalid/);
    if (fault === "cancel") feed.stop();
    if (fault === "duplicate") { send(0); send(0); }
    if (fault === "wrong-offset") send(0, undefined, 1);
    if (fault === "crash") worker.onerror({});
    if (fault === "truncated") worker.onmessage({ data: { complete: true, sent: 0 } });
    if (fault === "bad-size") worker.onmessage({ data: { id: 0, position: 0, value: new Uint8Array(7) } });
    await assert.rejects(pending, /closed|contract/);
    feed.stop();
    assert.equal(stops(), 1);
  }
});

test("a fifth unsolicited block or missing final release proof fails closed", async () => {
  const a = harness();
  for (let i = 0; i < 5; i++) a.send(i);
  assert.equal(a.stops(), 1);
  await assert.rejects(a.feed.read(0, new Uint8Array(capacity)), /Invalid/);
  const b = harness(9);
  b.send(0);
  await b.feed.read(0, new Uint8Array(9));
  const finished = b.feed.finish();
  b.worker.onmessage({ data: { complete: true, slots: 4, capacity, sent: 1, peak: 1, position: 9, released: false } });
  await assert.rejects(finished, /contract/);
  assert.equal(b.stops(), 1);
});
