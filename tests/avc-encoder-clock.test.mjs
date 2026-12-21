import assert from "node:assert/strict";
import test from "node:test";
import { inspectAvcSps } from "../lib/elementary-video-inspection.ts";
import { timedAnnexB, timedSps } from "../workers/avc-encoder-clock.ts";

function baseline(flags = "0000", high = false) {
  // 16x16, frame_mbs_only, POC 2, one reference. VUI but no timing.
  // High: 4:2:0, 8-bit luma/chroma, no transform bypass or scaling list.
  const syntax = ["1", high ? "0101100" : "", "1", "011", "010", "0", "11", "11", "0", "1", "00000", flags, "1"].join("");
  return Buffer.from([high ? 100 : 66, high ? 0 : 192, 40, ...syntax.padEnd(Math.ceil(syntax.length / 8) * 8, "0")
    .match(/.{8}/g).map(s => parseInt(s, 2))]);
}

test("High Profile timing requires the actual matching SPS and preserves its profile", () => {
  const high = baseline("0000", true);
  assert.throws(() => timedSps(high, 16, 16, 24), /profile mismatch/);
  assert.throws(() => timedSps(baseline(), 16, 16, 24, 100), /profile mismatch/);
  const result = inspectAvcSps(timedSps(high, 16, 16, 24, 100));
  assert.equal(result.profile, 100);
  assert.equal(result.header.frameRate, 24);
});

test("only add absent progressive timing; multiple start codes and picture data are preserved", () => {
  const sps = baseline();
  assert.deepEqual(inspectAvcSps(sps).header, { width: 16, height: 16, frameRate: null });
  const before = Buffer.from("0000000109f000000167", "hex");
  const after = Buffer.from("0000000168e000000165fd0000030101", "hex");
  const [prefix, timed, suffix] = timedAnnexB(Buffer.concat([before, sps, after]), 16, 16, 24);
  assert.deepEqual(prefix, before);
  assert.deepEqual(suffix, after);
  assert.equal(inspectAvcSps(timed).header.frameRate, 24);
  assert.equal(timedSps(timed, 16, 16, 24), timed);
  assert.throws(() => timedSps(timed, 16, 16, 25), /Conflicting/);
  assert.equal(timedAnnexB(after, 16, 16, 24), null);
});

test("reject ambiguous or inconsistent SPS instead of changing picture data or inventing timing", () => {
  const sps = baseline();
  const unit = Buffer.concat([Buffer.from([0, 0, 1, 103]), sps]);
  assert.throws(() => timedAnnexB(Buffer.concat([unit, unit]), 16, 16, 24));
  for (const invalid of [sps.subarray(0, -1), Buffer.concat([sps, Buffer.of(1)]), baseline("1000"), baseline("0010"), new Uint8Array(4097)])
    assert.throws(() => timedSps(invalid, 16, 16, 24));
  assert.throws(() => timedSps(sps, 32, 16, 24));
  assert.throws(() => timedSps(sps, 16, 16, 23.976));
  assert.throws(() => timedAnnexB(new Uint8Array(1048577), 16, 16, 24));
});
