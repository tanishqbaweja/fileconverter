import assert from "node:assert/strict";
import test from "node:test";
import { checkHevcOutput, hevcWindow } from "../scripts/lib/check-original-hevc.mjs";
import { hevcElementaryOutput } from "../workers/hevc-elementary-output.ts";

const capacity = 262144;
function raw(write, active = () => {}) {
  const calls = [];
  const metrics = { hevcExtraction: { nativeWrites: 0, destinationWrites: 0, acknowledgedBytes: 0 },
    maxWriteChunkBytes: 0, peakQueuedBytes: 0 };
  const sink = { requiresOwnedWriteBuffer: true, write,
    truncate: async end => { calls.push(["truncate", end]); }, flush: async () => { calls.push(["flush"]); } };
  return { adapter: hevcElementaryOutput(sink, metrics, active), metrics, calls };
}

test("AVIO rotation owns one immutable packet group, retries once, drains the tail before truncate/flush", async () => {
  const barrier = Promise.withResolvers(), writes = [];
  const { adapter: a, metrics: m, calls } = raw(async ({ position, data }) => {
    writes.push([position, data.length, data.buffer, data.at(-1)]);
    await barrier.promise;
    assert.equal(data.at(-1), writes.at(-1)[3]);
  });
  const packet = new Uint8Array(capacity - 1).fill(17);
  const tail = new Uint8Array([8, 9]);
  assert.equal(a.writeSync(0, packet), packet.length);
  packet.fill(55);
  assert.equal(a.writeSync(packet.length, tail), -4096);
  const waiting = a.rotate();
  assert.deepEqual([m.pendingOperations, m.queuedBytes], [1, capacity - 1]);
  assert.throws(() => a.writeSync(packet.length, tail), /order/);
  barrier.resolve();
  await waiting;
  assert.equal(a.writeSync(packet.length, tail), 2);
  a.truncateSync(capacity + 1);
  a.flushSync();
  await a.finish();
  assert.equal(writes[0][2], writes[1][2]);
  assert.deepEqual(writes.map(([pos, len, , last]) => [pos, len, last]), [[0, capacity - 1, 17], [capacity - 1, 2, 9]]);
  assert.deepEqual(calls, [["truncate", capacity + 1], ["flush"]]);
  assert.deepEqual([m.pendingOperations, m.queuedBytes, m.hevcExtraction.acknowledgedBytes], [0, 0, capacity + 1]);
  await assert.rejects(a.finish(), /order/);
});

test("raw HEVC fails closed on a seek, missing flush, cancellation or rejected tail", async () => {
  let cancelled = false;
  const { adapter: a, calls, metrics } = raw(async () => { throw new Error("sink rejected"); },
    () => { if (cancelled) throw new Error("cancelled"); });
  assert.throws(() => a.writeSync(1, new Uint8Array(1)), /extent/);
  assert.throws(() => a.writeSync(0, new Uint8Array(capacity + 1)), /extent/);
  a.writeSync(0, new Uint8Array(1));
  assert.throws(() => a.truncateSync(0), /truncation/);
  cancelled = true;
  await assert.rejects(a.rotate(), /cancelled/);
  cancelled = false;
  a.truncateSync(1);
  await assert.rejects(a.finish(), /order/);
  a.flushSync();
  await assert.rejects(a.finish(), /sink rejected/);
  assert.deepEqual([metrics.queuedBytes, metrics.pendingOperations, metrics.hevcExtraction.acknowledgedBytes], [0, 0, 0]);
  assert.deepEqual(calls, []);
});

test("active HEVC peak includes delayed terminal rows and retains unavailable samples", () => {
  const MiB = 1048576;
  const rows = [500, 300, null, 355, 600].map((n, i) => ({
    timestamp: new Date(1000 + i).toISOString(), privateBytes: n && n * MiB,
    processes: n && [{ privateBytes: n * MiB }], rssBytes: n && n * 2 * MiB,
  }));
  const r = hevcWindow(rows, { start: 1001, end: 1003 }, { privateBytes: 100 * MiB });
  assert.deepEqual([r.validSamples, r.unavailableSamples, r.incrementalPrivateMiB, r.peakRssBytes],
    [2, 1, 255, 710 * MiB]);
});

test("raw HEVC cannot pass with a container, missing packets, wrong dimensions or different payload", () => {
  const bytes = 2710000000, digest = "a".repeat(64);
  const video = { codec_type: "video", codec_name: "hevc", profile: "Main", width: 1920, height: 804,
    pix_fmt: "yuv420p", nb_read_packets: "296160" };
  const p = { format: { format_name: "hevc", size: String(bytes) }, streams: [video] };
  checkHevcOutput(p, bytes, digest, digest);
  for (const bad of [{ ...p, streams: [video, {}] }, { ...p, format: { ...p.format, format_name: "matroska" } },
    ...[{ nb_read_packets: "296159" }, { width: 1280 }, { codec_name: "h264" }].map(edit => ({ ...p, streams: [{ ...video, ...edit }] }))])
    assert.throws(() => checkHevcOutput(bad, bytes, digest, digest));
  assert.throws(() => checkHevcOutput(p, bytes, digest, "b".repeat(64)));
});
