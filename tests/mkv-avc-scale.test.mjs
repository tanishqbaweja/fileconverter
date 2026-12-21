import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { inspectScaleIndex, trialPolicy } from "../scripts/lib/mkv-avc-scale.mjs";
import { AVC_MP4_LIMIT, mkvAvcSizeProblem } from "../lib/mkv-iso-clock-qualification.ts";

test("scaled AVC trial is one exact exception in a separate build; no public threshold change", async () => {
  const source = await readFile(new URL("../lib/mkv-iso-clock-qualification.ts", import.meta.url), "utf8");
  const trial = trialPolicy(source, 5350000000);
  assert.equal(trial.replace("(f.size > AVC_MP4_LIMIT && f.size !== 5350000000)", "f.size > AVC_MP4_LIMIT"), source);
  assert.equal(AVC_MP4_LIMIT, 163327853);
  assert.ok(mkvAvcSizeProblem([{ size: 5350000000 }]));
  for (const bytes of [NaN, 5350000000.1, 2958573265, 5349999999, 5550000000])
    assert.throws(() => trialPolicy(source, bytes));
  assert.throws(() => trialPolicy(source + source, 5350000000));
});

// Metadata-reader unit test only. No placeholder media or disk allocation.
function indexExample(offset) {
  const boxes = new Map();
  let size = 0;
  function header(type, length, data = Buffer.alloc(8)) {
    data.writeUInt32BE(length);
    data.write(type, 4);
    boxes.set(size, data);
    size += length;
  }
  header("ftyp", 32); header("moov", 64);
  const first = size;
  for (let i = 0; i < 2; i++) {
    header("moof", 64); header("mdat", 2 ** 31 - 64);
  }
  const last = size;
  header("moof", 64); header("mdat", 128);
  const trailer = Buffer.alloc(8 + 2 * 62 + 16);
  for (const i of [0,1]) {
    const at = 8 + 62 * i;
    trailer.writeUInt32BE(62, at);
    trailer.write("tfra", at + 4);
    trailer[at + 8] = 1;
    trailer.writeUInt32BE(i + 1, at + 12);
    trailer.writeUInt32BE(2, at + 20);
    trailer.writeBigUInt64BE(BigInt(first), at + 32);
    trailer.writeBigUInt64BE(BigInt(offset ?? last), at + 51);
  }
  trailer.writeUInt32BE(16, trailer.length - 16);
  trailer.write("mfro", trailer.length - 12);
  trailer.writeUInt32BE(trailer.length, trailer.length - 4);
  header("mfra", trailer.length, trailer);
  return inspectScaleIndex({ read(buffer, start, n, at) {
    assert.ok(n === 8 || n === trailer.length);
    return { bytesRead: boxes.get(at).copy(buffer, start, 0, n) };
  } }, size);
}

test("AVC MP4 index checks 64-bit fragment starts on both tracks; wrapped or interior offsets fail", async () => {
  const result = await indexExample();
  assert.equal(result.fragments, 3);
  assert.deepEqual(result.tracks.map(t => [t.above4GiB, t.last]), [[1, 4294967392], [1, 4294967392]]);
  await assert.rejects(indexExample(96), /wrapped/);
  await assert.rejects(indexExample(4294967393), /Missing/);
});
