import assert from "node:assert/strict";
import test from "node:test";
import { AVC_MAX_PACKET, openSoftwareAvc, softwareAvcConfig, verifyAvcSupport } from "../workers/webcodecs-avc-bridge.mjs";

const bytes = new Uint8Array(16 * 16 * 3 / 2);
const source = () => {
  const counts = { created: 0, closed: 0, stops: 0 };
  class Frame {
    constructor(data, format) {
      counts.created++;
      assert.equal(data, bytes);
      assert.equal(format.format, "I420");
      assert.equal(format.colorSpace.matrix, "bt709");
      this.format = format;
    }
    close() { counts.closed++; }
  }
  class Encoder {
    static async isConfigSupported(config) { return { supported: true, config }; }
    constructor(handlers) { this.handlers = handlers; this.state = "unconfigured"; }
    configure(config) {
      assert.equal(config.hardwareAcceleration, "prefer-software");
      assert.equal(config.avc.format, "annexb");
      this.state = "configured";
    }
    encode(frame, { keyFrame }) {
      this.encodeQueueSize = 1;
      this.chunk = { timestamp: frame.format.timestamp, type: keyFrame ? "key" : "delta", byteLength: 6,
        copyTo(data) { data.set([0, 0, 0, 1, 101, 55]); } };
    }
    async flush() { this.handlers.output(this.chunk); this.encodeQueueSize = 0; }
    close() { this.state = "closed"; counts.stops++; }
  }
  return { Encoder, Frame, counts, width: 16, height: 16, fps: 24, bitrate: 2000000 };
};

test("AVC support must preserve the requested framing, geometry, rate and preference", () => {
  const c = softwareAvcConfig(1920, 804, 24, 2000000);
  for (const [w, h] of [[1919, 804], [1920, 1082], [16, 0], [Infinity, 16]])
    assert.throws(() => softwareAvcConfig(w, h, 24, 2000000));
  assert.throws(() => verifyAvcSupport(c, { supported: false }));
  for (const key of Object.keys(c)) assert.throws(() => verifyAvcSupport(c, {
    supported: true, config: { ...c, [key]: undefined },
  }));
});

test("the private high-profile comparison changes only the codec profile", () => {
  const args = [1920, 804, 24, 4000000, "quality"];
  const original = softwareAvcConfig(...args);
  const high = softwareAvcConfig(...args, "high");
  assert.equal(original.codec, "avc1.420028");
  assert.deepEqual(high, { ...original, codec: "avc1.640028" });
  assert.throws(() => verifyAvcSupport(high, { supported: true, config: original }), /codec/);
  assert.throws(() => softwareAvcConfig(...args, "unknown"), /profile/);
});

test("the destination must consume each packet before reuse, even on immediate output", async () => {
  const cfg = source(), e = await openSoftwareAvc(cfg);
  const consumed = Promise.withResolvers(), entered = Promise.withResolvers();
  const flight = e.encode(bytes, 0, 41667, true, async (packet, pts, key) => {
    assert.deepEqual([pts, key, packet.length], [0, true, 6]);
    entered.resolve();
    await consumed.promise;
    assert.equal(packet[5], 55);
  });
  await entered.promise;
  assert.equal(cfg.counts.closed, 1);
  await assert.rejects(e.encode(bytes, 41667, 41666, false, () => {}), /one frame/);
  consumed.resolve();
  await flight;
  await assert.rejects(e.encode(bytes, 0, 41667, false, () => {}), /Invalid/);
  await e.encode(bytes, 41667, 41666, false, () => {});
  e.close(); e.close();
  assert.equal(e.snapshot().packets, 2);
  assert.deepEqual(cfg.counts, { created: 2, closed: 2, stops: 1 });
});

test("reject changed order, missing keyframes, duplicates, wrong framing, dropped and oversized packets", async () => {
  for (const act of [
    (o, c) => o({ ...c, timestamp: 1 }),
    (o, c) => o({ ...c, type: "delta" }),
    (o, c) => { o(c); o(c); },
    (o, c) => o({ ...c, copyTo: u => u.fill(0) }),
    () => {},
    (o, c) => o({ ...c, byteLength: AVC_MAX_PACKET + 1 }),
    (o, c) => o(c, { decoderConfig: { description: Uint8Array.of(1) } }),
  ]) {
    const cfg = source();
    cfg.Encoder.prototype.flush = async function() { act(this.handlers.output, this.chunk); };
    const e = await openSoftwareAvc(cfg);
    let writes = 0;
    await assert.rejects(e.encode(bytes, 0, 41667, true, () => writes++));
    assert.equal(writes, 0);
    assert.equal(e.snapshot().pending, false);
    assert.deepEqual(cfg.counts, { created: 1, closed: 1, stops: 1 });
  }
});

test("failed writes and cancellation close the encoder without leaving a frame or packet", async () => {
  for (const cancel of [false, true]) {
    const cfg = source(), controller = new AbortController();
    const e = await openSoftwareAvc({ ...cfg, signal: controller.signal });
    await assert.rejects(e.encode(bytes, 0, 41667, true, async () => {
      if (cancel) controller.abort();
      else throw new Error("destination failed");
    }), cancel ? { name: "AbortError" } : /destination failed/);
    assert.deepEqual(cfg.counts, { created: 1, closed: 1, stops: 1 });
    const s = e.snapshot();
    assert.ok(s.closed && !s.pending && !s.busy && !s.packets);
  }
});
