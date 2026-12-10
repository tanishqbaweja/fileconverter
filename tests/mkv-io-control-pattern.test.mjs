import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { IO_BATCH_BYTES, IO_BATCH_INTERVAL_MS, IO_FIXTURE_BYTES, IO_READ_BYTES, IO_WRITE_BYTES,
  newIoPatternBuffer, tagIoPatternBlock } from "../scripts/lib/mkv-io-control-pattern.mjs";

test("paced synthetic control shapes use real bounded, reproducible blocks with unique range tags", () => {
  assert.equal(IO_FIXTURE_BYTES, 256 * 1024 ** 2);
  assert.equal(IO_READ_BYTES, 256 * 1024);
  assert.equal(IO_WRITE_BYTES, 4 * IO_READ_BYTES);
  assert.equal(IO_FIXTURE_BYTES / IO_BATCH_BYTES * IO_BATCH_INTERVAL_MS, 8000);
  const bytes = newIoPatternBuffer(), reference = newIoPatternBuffer(), counts = new Set();
  const hash = bytes => createHash("sha256").update(bytes).digest("hex");
  assert.equal(hash(bytes), hash(reference));
  for (const offset of [0, IO_WRITE_BYTES, IO_FIXTURE_BYTES / 2, IO_FIXTURE_BYTES - IO_WRITE_BYTES]) {
    tagIoPatternBlock(bytes, offset); counts.add(hash(bytes));
    const view = new DataView(bytes.buffer);
    for (let at = 0; at < IO_WRITE_BYTES; at += IO_READ_BYTES) {
      const index = (offset + at) / IO_READ_BYTES;
      assert.equal(view.getUint32(at, true), index);
      assert.equal(view.getUint32(at + IO_READ_BYTES - 4, true), index ^ 0x574c4400);
      assert.equal(bytes[at + 4], reference[at + 4]);
    }
  }
  assert.equal(counts.size, 4);
  assert.throws(() => tagIoPatternBlock(bytes, -IO_WRITE_BYTES));
  assert.throws(() => tagIoPatternBlock(bytes, IO_READ_BYTES));
  assert.throws(() => tagIoPatternBlock(bytes, IO_FIXTURE_BYTES));
  assert.throws(() => tagIoPatternBlock(bytes.subarray(0, IO_READ_BYTES), 0));
});
