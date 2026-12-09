import assert from "node:assert/strict";
import test from "node:test";
import { timedTextCo64Seed } from "../scripts/lib/timed-text-browser-fixture.mjs";
import { verifyTimedTextCo64Table } from "../scripts/lib/timed-text-co64-table.mjs";

function atom(type, ...parts) {
  const payload = Buffer.concat(parts), header = Buffer.alloc(8);
  header.writeUInt32BE(8 + payload.length);
  header.write(type, 4, "latin1");
  return Buffer.concat([header, payload]);
}

function sample({ entries = 1, offset = 2 ** 32 + 64, includeStco = false, version = 1 } = {}) {
  const header = Buffer.alloc(16), mdatEnd = 2 ** 32 + 4096;
  header.writeUInt32BE(1);
  header.write("mdat", 4, "latin1");
  header.writeBigUInt64BE(BigInt(mdatEnd), 8);
  const tkhd = id => {
    const box = Buffer.alloc(24);
    box[0] = version;
    box.writeUInt32BE(id, version === 1 ? 20 : 12);
    return atom("tkhd", box);
  };
  const data = Buffer.alloc(16);
  data.writeUInt32BE(entries, 4);
  data.writeBigUInt64BE(BigInt(offset), 8);
  const leaf = [atom("co64", data)];
  if (includeStco) leaf.push(atom("stco", Buffer.alloc(8)));
  const tail = atom("moov", atom("trak", tkhd(3)), atom("trak", tkhd(4),
    atom("mdia", atom("minf", atom("stbl", ...leaf)))));
  return { size: mdatEnd + tail.length, read(position, length) {
    assert.ok(length <= 24, "Never read an entire table or media payload");
    if (position < 16) return header.subarray(position, position + length);
    assert.ok(position >= mdatEnd, "Media payload must be skipped by its extended length");
    return tail.subarray(position - mdatEnd, position - mdatEnd + length);
  } };
}

test("binds a physical 64-bit table to the selected track with only small reads", async () => {
  for (const version of [0, 1]) {
    const fixture = sample({ version });
    const table = await verifyTimedTextCo64Table(fixture.size, 4, fixture.read);
    assert.equal(table.selectedTrackId, 4);
    assert.equal(table.type, "co64");
    assert.equal(table.lastChunkOffset, 2 ** 32 + 64);
    assert.ok(table.offsetTableAt > 2 ** 32 && table.readBytes < 160);
  }
});

test("rejects an absent track, mixed or malformed tables and non-media 64-bit offsets", async () => {
  const good = sample();
  await assert.rejects(verifyTimedTextCo64Table(good.size, 5, good.read), /track absent/);
  for (const options of [{ entries: 3 }, { offset: 500 }, { offset: 2 ** 32 + 8192 }, { includeStco: true }, { version: 2 }]) {
    const bad = sample(options);
    await assert.rejects(verifyTimedTextCo64Table(bad.size, 4, bad.read));
  }
});

test("the large 3GP recipe pins a muxable AVC seed without changing the MP4 recipe", () => {
  assert.equal(timedTextCo64Seed("3gp").codec, "h264");
  assert.equal(timedTextCo64Seed("3gp").frames * timedTextCo64Seed("3gp").loops, 480000);
  assert.equal(timedTextCo64Seed("mp4"), timedTextCo64Seed("mov"));
  assert.equal(timedTextCo64Seed("mp4").frames * timedTextCo64Seed("mp4").loops, 221184);
  assert.throws(() => timedTextCo64Seed("mkv"));
});
