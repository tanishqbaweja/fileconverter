// Native fixture verification only. This deliberately imports no app parser.
import assert from "node:assert/strict";

export async function verifyTimedTextCo64Table(size, selectedTrackId, read) {
  assert.ok(Number.isSafeInteger(size) && size >= 2 ** 32);
  assert.ok(Number.isInteger(selectedTrackId) && selectedTrackId > 0);
  let reads = 0, readBytes = 0;
  const at = async (offset, length) => {
    assert.ok(++reads <= 512 && length > 0 && length <= 24 && offset >= 0 && offset + length <= size);
    readBytes += length;
    const data = await read(offset, length);
    assert.equal(data.length, length);
    return data;
  };
  const list = async (start, end) => {
    const atoms = [];
    for (let cursor = start; cursor < end;) {
      assert.ok(end - cursor >= 8, "Truncated atom header");
      const head = await at(cursor, 8), type = head.toString("latin1", 4, 8);
      const n = head.readUInt32BE(0), headerLength = n === 1 ? 16 : 8;
      assert.ok(end - cursor >= headerLength, "Truncated extended atom header");
      const length = n === 1 ? Number((await at(cursor + 8, 8)).readBigUInt64BE()) : n || end - cursor;
      assert.ok(Number.isSafeInteger(length) && length >= headerLength && length <= end - cursor);
      atoms.push({ type, offset: cursor, body: cursor + headerLength, end: cursor + length });
      cursor += length;
    }
    return atoms;
  };
  const one = (atoms, type) => {
    const found = atoms.filter(atom => atom.type === type);
    assert.equal(found.length, 1, `Expected one ${type} atom`);
    return found[0];
  };
  const inside = atom => list(atom.body, atom.end);
  const roots = await list(0, size), moov = one(roots, "moov"), tracks = (await inside(moov)).filter(atom => atom.type === "trak");
  let selected;
  for (const track of tracks) {
    const children = await inside(track), tkhd = one(children, "tkhd");
    assert.ok(tkhd.end - tkhd.body >= 24);
    const header = await at(tkhd.body, 24), version = header[0];
    assert.ok(version === 0 || version === 1);
    if (header.readUInt32BE(version === 0 ? 12 : 20) === selectedTrackId) {
      assert.equal(selected, undefined, "Duplicate track id");
      selected = one(children, "mdia");
    }
  }
  assert.ok(selected, "Selected track absent");
  const minf = one(await inside(selected), "minf"), tables = await inside(one(await inside(minf), "stbl"));
  assert.ok(!tables.some(atom => atom.type === "stco"), "Selected track must not use stco");
  const co64 = one(tables, "co64");
  assert.ok(co64.end - co64.body >= 16);
  const fields = await at(co64.body, 8), entries = fields.readUInt32BE(4);
  assert.equal(fields.readUInt32BE(0), 0);
  assert.ok(entries > 0 && co64.end - co64.body === 8 + entries * 8);
  const lastChunkOffset = Number((await at(co64.end - 8, 8)).readBigUInt64BE());
  assert.ok(Number.isSafeInteger(lastChunkOffset) && lastChunkOffset >= 2 ** 32 &&
    roots.some(atom => atom.type === "mdat" && lastChunkOffset >= atom.body && lastChunkOffset < atom.end));
  return { type: "co64", selectedTrackId, entries, lastChunkOffset, offsetTableAt: co64.offset, readBytes };
}
