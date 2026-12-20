import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { summarizeProtectedWindow } from "../scripts/lib/mkv-protected-repeat-contract.mjs";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { withAvcFragmentClock } from "../lib/avc-fragment-clock.ts";
import { avcCopyClock } from "../lib/elementary-video-inspection.ts";

const sps = Buffer.from("42c01eda0280bfe5c044000003000400000300c03c58ba80", "hex");
test("replay both pinned Chrome clocks, all active samples and the rejected physical binding", () => {
  const result = JSON.parse(execFileSync(process.execPath, ["scripts/report-avc-clock.mjs", "--check"], {
    windowsHide: true, timeout: 30000, maxBuffer: 65536,
  }));
  assert.deepEqual([result.runs, result.peak, result.packets], [3, 212.44140625, 1560]);
});
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const u64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; };
function box(name, ...parts) {
  const payload = Buffer.concat(parts);
  return Buffer.concat([u32(payload.length + 8), Buffer.from(name), payload]);
}

function example({ jump = 0, flags = 0x305, size = 3, scale = 1200000 } = {}) {
  const config = box("avcC", Buffer.from([1, 66, 192, 30, 255, 225, 0, sps.length + 1, 103]), sps);
  const stsd = box("stsd", u32(0), u32(1), box("avc1", Buffer.alloc(78), config));
  const media = box("mdia", box("hdlr", Buffer.alloc(8), Buffer.from("vide")),
    box("mdhd", Buffer.alloc(12), u32(scale), Buffer.alloc(8)), box("minf", box("stbl", stsd)));
  const prefix = Buffer.concat([box("ftyp", Buffer.from("iso6")), box("moov", box("trak", media))]);
  const data = box("mdat", Buffer.from("abcxyz"));
  const fragment = (at, offset) => box("moof", box("traf",
    box("tfhd", u32(0x020038), u32(1), u32(48000), u32(3), u32(0)),
    box("tfdt", u32(0x01000000), u64(at)),
    box("trun", u32(flags), u32(2), u32(offset), u32(0), u32(48000), u32(size), u32(50000), u32(3))));
  const part = n => Buffer.concat([fragment(n, fragment(n, 0).length + 8), data]);
  const first = part(0), second = part(96000);
  const entry = (time, offset) => Buffer.concat([u64(time), u64(offset), Buffer.from([1, 1, 1])]);
  const index = box("mfra", box("tfra", u32(0x01000000), u32(1), u32(0), u32(2),
    entry(0, prefix.length), entry(96000, prefix.length + first.length + jump)), box("mfro", u32(0), u32(86)));
  return Buffer.concat([prefix, first, second, index]);
}

test("nominal timing is distinct from a declared fixed rate and truncated clocks are not accepted", () => {
  assert.deepEqual(avcCopyClock(sps), { scale: 48, ticks: 2, fixed: false });
  assert.throws(() => avcCopyClock(sps.subarray(0, -1)));
});

test("single-byte and large writes retime every duration, fragment start and seek entry without changing pictures", async () => {
  for (const scale of [1200000, 1000]) for (const slice of [1, 35, 4096]) for (const sync of [true, false]) {
    const input = example({ scale }), original = Buffer.from(input), output = Buffer.alloc(input.length);
    let written = 0, truncated;
    const add = (at, bytes) => {
      assert.equal(at, written);
      output.set(bytes, at);
      written += bytes.length;
      return bytes.length;
    };
    const b = withAvcFragmentClock({
      writeSync: sync ? add : undefined, async write(at, bytes) { return add(at, bytes); },
      truncateSync(n) { truncated = n; }, async truncate(n) { truncated = n; },
    });
    for (let i = 0; i < input.length; i += slice) {
      const bytes = input.subarray(i, i + slice);
      if (sync) b.writeSync(i, bytes); else await b.write(i, bytes);
    }
    if (sync) b.truncateSync(input.length); else await b.truncate(input.length);
    assert.equal(truncated, written);
    assert.equal(written, original.length);
    const ticks = scale === 1000 ? 2 : 50000;
    // Construct expected bytes independently. No other field may move.
    original.writeUInt32BE(ticks * 24, original.indexOf("mdhd") + 16);
    for (const off of [original.indexOf("tfhd"), original.lastIndexOf("tfhd")]) {
      original.writeUInt32BE(ticks, off + 12);
    }
    for (const off of [original.indexOf("trun"), original.lastIndexOf("trun")]) {
      original.writeUInt32BE(ticks, off + 20);
      original.writeUInt32BE(ticks, off + 28);
    }
    original.writeBigUInt64BE(BigInt(2 * ticks), original.lastIndexOf("tfdt") + 8);
    original.writeBigUInt64BE(BigInt(2 * ticks), original.indexOf("tfra") + 39);
    assert.deepEqual(output, original);
  }
});

test("no commit for conflicting composition offsets, incorrect media size, missing trailer or invalid seek target", () => {
  for (const bytes of [example({ flags: 0xb05 }), example({ size: 4 }), example().subarray(0, -1), example({ jump: 1 })]) {
    let committed = false;
    const bridge = withAvcFragmentClock({ writeSync: (_, data) => data.length, truncateSync: () => { committed = true; } });
    assert.throws(() => { bridge.writeSync(0, bytes); bridge.truncateSync(bytes.length); });
    assert.equal(committed, false);
  }
});

test("fresh and post-interruption saves replay against the verified MP4, with the failed navigation kept separate", async () => {
  const read = async (file, hash) => {
    const bytes = await readFile(new URL("../" + file, import.meta.url));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), hash);
    return bytes;
  };
  const sources = [
    ["evidence/2026-12-20T22-20-55-314Z-elementary-video.json",
      "393676816d9d999528c241c79962a9892e58a0623e4811077cc5a5ed7e7f8113"],
    ["evidence/2026-12-20T22-23-28-661Z-elementary-video.json",
      "37fa69bccee9c7aa4d179f24c621b794c015655e58d6be4de367c80d63f606e2"],
  ];
  const reference = JSON.parse(await read("evidence/2026-12-20T22-15-41-962Z-elementary-video.json",
    "d1169c81f27b232851717fecf8234d110cce1d5641982dce6552139247ab35b5"));
  for (const [i, [file, hash]] of sources.entries()) {
    const r = JSON.parse(await read(file, hash));
    assert.deepEqual(r.forbiddenRequests, []);
    assert.ok(r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent && r.blank.stable && r.loaded.stable);
    assert.deepEqual(r.inputs, reference.inputs);
    assert.notEqual(r.browserBirth.createdAt, reference.browserBirth.createdAt);
    if (!i) {
      assert.equal(r.status, "failed-elementary-video");
      assert.match(r.failures[0], /waitForFunction.*getState/);
      assert.equal(r.jobs[3].action, "reject");
      assert.equal(r.jobs[3].start, undefined);
      assert.equal(r.jobs.length, 4);
    } else {
      assert.equal(r.status, "passed-h264-clock-write-recovery");
      assert.deepEqual([r.pageErrors, r.failures], [[], []]);
    }
    const jobs = r.jobs.filter(j => j.start !== undefined);
    assert.deepEqual(jobs.map(j => j.state), i ? ["error", "complete"] : ["complete", "cancelled", "complete"]);
    const native = JSON.parse(gunzipSync(await read(r.archive.file, r.archive.sha256), { maxOutputLength: 32 * 1048576 }));
    for (const job of jobs) {
      assert.deepEqual([job.metrics.pendingOperations, job.metrics.queuedBytes], [0, 0]);
      const m = summarizeProtectedWindow(native, { start: job.start, end: job.end }, r.blank.privateBytes);
      assert.deepEqual(m, job.memory);
      assert.equal(m.unavailableSamples, 0);
      assert.equal(job.cleanupAboveIdleMiB, (job.after.privateBytes - r.loaded.privateBytes) / 1048576);
      assert.ok(job.outputRemoved && job.after.stable && job.cleanupAboveIdleMiB <= 96);
      if (job.state === "complete") {
        assert.deepEqual(job.validation, reference.jobs[0].validation);
        assert.ok(job.binding.uniquePhysicalMatch && !job.binding.convertedCopyCreated);
      } else {
        assert.ok(job.emptyOrAbsent && !job.validation);
        if (job.state === "cancelled") assert.ok(job.acknowledged >= 1048576);
        else assert.match(job.error, /destination rejected a bounded write/i);
      }
    }
  }
});
