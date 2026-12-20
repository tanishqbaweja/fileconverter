import assert from "node:assert/strict";
import test from "node:test";
import { m4aTracks, withM4aEdits, M4A_METADATA_BYTES } from "../lib/m4a-aac-edits.ts";
import { inspectMkvMp4TimelineBoxes } from "../scripts/lib/mkv-mp4-timeline-boxes.mjs";

const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
function box(name, ...parts) {
  const payload = Buffer.concat(parts);
  return Buffer.concat([u32(payload.length + 8), Buffer.from(name), payload]);
}
const tracks = [{ sampleRate: 48000, delayNs: 105375000 }, { sampleRate: 44100, delayNs: 23219955 }];
const header = (type, scale) => box(type, Buffer.alloc(12), u32(scale), u32(0));
function example(flags = 0x020000) {
  const movie = box("moov", header("mvhd", 1000),
    ...tracks.map(({ sampleRate }, i) => box("trak", header("tkhd", i + 1),
      box("mdia", header("mdhd", sampleRate), box("hdlr", Buffer.alloc(8), Buffer.from("soun"))))),
    box("mvex"));
  const prefix = Buffer.concat([box("ftyp", Buffer.from("iso6")), movie]);
  const moof = box("moof", ...tracks.map((_, i) => box("traf",
    box("tfhd", u32(flags), u32(i + 1)), box("tfdt", u32(0), u32(0)))));
  const payload = Buffer.alloc(501, 0x45);
  const fragment = Buffer.concat([moof, box("mdat", payload)]);
  const index = box("mfra", ...tracks.map((_, i) => box("tfra", u32(0x01000000), u32(i + 1), u32(0), u32(1),
    Buffer.alloc(12), u32(prefix.length), Buffer.from([1, 1, 1]))), box("mfro", u32(0), u32(110)));
  return { bytes: Buffer.concat([prefix, fragment, index]), fragment, first: prefix.length };
}

test("one-byte and crossing AVIO writes retain every byte of media and rebase both track indexes", async () => {
  const { bytes, fragment, first } = example();
  for (const split of [1, 7, 97, bytes.length]) for (const sync of [true, false]) {
    const output = Buffer.alloc(bytes.length + 72);
    let written = 0, final, active = false;
    const add = (pos, data) => {
      assert.equal(pos, written);
      output.set(data, pos);
      written += data.length;
      return data.length;
    };
    const bridge = withM4aEdits({
      writeSync: add, rotate: sync ? undefined : async () => {},
      async write(pos, data) {
        assert.ok(!active); active = true;
        await Promise.resolve();
        active = false;
        return add(pos, data);
      },
      truncateSync(size) { final = size; }, async truncate(size) { final = size; },
    }, tracks);
    assert.equal(!!bridge.writeSync, sync);
    for (let pos = 0; pos < bytes.length; pos += split) {
      const part = bytes.subarray(pos, pos + split);
      assert.equal(sync ? bridge.writeSync(pos, part) : await bridge.write(pos, part), part.length);
    }
    if (sync) bridge.truncateSync(bytes.length); else await bridge.truncate(bytes.length);
    assert.equal(final, output.length);
    assert.equal(written, final);
    const metadata = await inspectMkvMp4TimelineBoxes((at, size) => output.subarray(at, at + size), final);
    assert.deepEqual(metadata.tracks.map(t => t.edits[0].mediaTimeTicks), ["5058", "1024"]);
    assert.deepEqual(output.subarray(first + 72, first + 72 + fragment.length), fragment);
    for (const offset of [40, 83]) assert.equal(output.readBigUInt64BE(output.length - 110 + offset), BigInt(first + 72));
  }
});

test("only bounded, matching delayed AAC tracks install the edit filter", () => {
  const audio = { mediaType: "audio", codec: "AAC", sampleRateHz: 48000 };
  const bridge = {};
  assert.equal(withM4aEdits(bridge, m4aTracks({ streams: [audio] })), bridge);
  const delayed = { ...audio, codecDelayNs: 105375000 };
  assert.deepEqual(m4aTracks({ streams: [{ mediaType: "video" }, delayed] }), [tracks[0]]);
  for (const changes of [{ sampleRateHz: null }, { codecDelayNs: 1000000001 }, { codec: "MP3" }])
    assert.throws(() => m4aTracks({ streams: [{ ...delayed, ...changes }] }), /AAC timing/);
  assert.throws(() => m4aTracks({ streams: Array(33).fill(delayed) }), /AAC timing/);
});

test("no fallback on an unexpected base, seek, oversized metadata, changed tracks, short write or incomplete trailer", () => {
  const { bytes } = example();
  let committed = false;
  const sink = { writeSync: (_, data) => data.length, truncateSync: () => { committed = true; } };
  const wrap = () => withM4aEdits(sink, tracks);
  assert.throws(() => wrap().writeSync(0, example(1).bytes), /AAC timing/);
  assert.throws(() => wrap().writeSync(1, bytes), /AAC timing/);
  assert.throws(() => wrap().writeSync(0, Buffer.concat([u32(M4A_METADATA_BYTES + 1), Buffer.from("ftyp")])), /AAC timing/);
  assert.throws(() => withM4aEdits(sink, tracks.slice(1)).writeSync(0, bytes), /AAC timing/);
  assert.throws(() => withM4aEdits({ ...sink, writeSync: () => -1 }, tracks).writeSync(0, bytes), /AAC timing/);
  const missing = wrap();
  missing.writeSync(0, bytes.subarray(0, -1));
  assert.throws(() => missing.truncateSync(bytes.length - 1), /AAC timing/);
  assert.equal(committed, false);
});

test("a rejected or cancelled write propagates without submitting the following fragment", async () => {
  const { bytes } = example();
  for (const reason of [new Error("write rejected"), new DOMException("cancelled", "AbortError")]) {
    let writes = 0;
    const bridge = withM4aEdits({ async write(_, data) {
      if (++writes === 2) throw reason;
      return data.length;
    } }, tracks);
    await assert.rejects(bridge.write(0, bytes), error => error === reason);
    assert.equal(writes, 2);
  }
});
