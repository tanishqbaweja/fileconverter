import assert from "node:assert/strict";
import test from "node:test";
import { withM4vConfiguration } from "../lib/m4v-configuration.ts";
import { readIsoM4vConfiguration, inspectMediaSource } from "../lib/media-source-inspection.ts";

const config = Buffer.from("000001b001000001b58913000001000000012000c48d8800c50a041e1463", "hex");
const packet = Buffer.from("000001b3001007000001b610604d82e1ac0683c0", "hex");

function input({ extra = config, truncateDecoder = false, entryCount = 1, codec = "mp4v" } = {}) {
  function box(name, ...payload) {
    const bytes = Buffer.concat([Buffer.alloc(8), ...payload]);
    bytes.writeUInt32BE(bytes.length);
    bytes.write(name, 4, "ascii");
    return bytes;
  }
  function desc(tag, payload, trim = 0) {
    return Buffer.concat([Buffer.from([tag, payload.length - trim]), payload]);
  }
  const decoder = desc(4, Buffer.concat([Buffer.from([32, 17]), Buffer.alloc(11), desc(5, extra)]), Number(truncateDecoder));
  const esds = box("esds", Buffer.alloc(4), desc(3, Buffer.concat([Buffer.from([0, 1, 0]), decoder])));
  const visual = Buffer.alloc(78);
  visual.writeUInt16BE(320, 24);
  visual.writeUInt16BE(240, 26);
  const description = box("stsd", Buffer.from([0,0,0,0,0,0,0,entryCount]), box(codec, visual, esds));
  const media = box("mdia", box("hdlr", Buffer.alloc(8), Buffer.from("vide")), box("minf", box("stbl", description)));
  return new Blob([box("ftyp", Buffer.from("3gp4")), box("moov", box("trak", media))]);
}

test("configuration belongs to one unambiguous visual entry and never reaches preview", async () => {
  assert.deepEqual(await readIsoM4vConfiguration(input()), Uint8Array.from(config));
  const preview = await inspectMediaSource(input(), "3gp");
  assert.equal(preview.streams[0].codec, "MPEG-4 Part 2");
  assert.equal(preview.streams[0].m4vConfig, undefined);
  assert.equal(await readIsoM4vConfiguration(input({ truncateDecoder: true })), undefined);
  for (const opts of [{ entryCount: 2 }, { codec: "avc1" }])
    await assert.rejects(readIsoM4vConfiguration(input(opts)), /unambiguous/);
});

test("packet offsets, progress and truncation include exactly one header on both bridges", async () => {
  for (const sync of [false, true]) {
    for (const inBand of [true, false]) {
      const calls = [];
      let pending = 0;
      const write = (offset, data) => { calls.push([offset, data]); return data.length; };
      const sink = withM4vConfiguration({
        writeSync: sync ? write : undefined,
        async write(offset, data) {
          assert.equal(pending++, 0);
          await Promise.resolve();
          pending--;
          return write(offset, data);
        },
        truncateSync: sync ? size => calls.push(size) : undefined,
        truncate: async size => calls.push(size),
        progress: p => calls.push(p.outputSize),
      }, config);
      const first = inBand ? Buffer.concat([config, packet]) : packet;
      const push = sink.writeSync ?? sink.write;
      assert.equal(await push(0, first), first.length);
      assert.equal(await push(first.length, packet), packet.length);
      const size = first.length + packet.length;
      sink.progress({ outputSize: size });
      await (sink.truncateSync ?? sink.truncate)(size);
      const end = config.length + packet.length * 2;
      assert.deepEqual(calls, [...(inBand ? [[0, first]] : [[0, config], [config.length, packet]]),
        [config.length + packet.length, packet], end, end]);
    }
  }
});

test("no packet escapes a failed, missing or picture-bearing configuration", async () => {
  let writes = 0;
  const sink = { async write() { writes++; throw new Error("rejected"); } };
  for (const extra of [undefined, packet, Buffer.concat([config, packet]), Buffer.alloc(4097)])
    await assert.rejects(withM4vConfiguration(sink, extra).write(0, packet), /video layer/);
  assert.equal(writes, 0);
  await assert.rejects(withM4vConfiguration(sink, config).write(0, packet), /rejected/);
  assert.equal(writes, 1);
  const short = withM4vConfiguration({ writeSync: () => 1 }, config);
  assert.throws(() => short.writeSync(0, packet), /Short/);
  const rotate = withM4vConfiguration({ writeSync: () => -4096 }, config);
  assert.equal(rotate.writeSync(0, packet), -4096);
});
