import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { cases, highProfile, replayAvc, verifyAvcRun } from "../scripts/lib/avc-encoder-evidence.mjs";
import { conversionProfiles, isPublishedProfile } from "../lib/capability-registry.ts";

const read = name => readFile(new URL("../" + name, import.meta.url));

test("High Profile at 4 Mb/s: exact SPS and packet clock do not waive SSIM or standalone timing", async () => {
  const [before, after] = await Promise.all([replayAvc(cases[2]), replayAvc(highProfile)]);
  assert.equal(before.target, after.target);
  assert.equal(before.mode, after.mode);
  assert.equal(after.ssim, 0.971144);
  assert.ok(after.within && !after.quality && !after.aggregateClock);
  assert.equal(after.packetClock, 24);
  assert.equal(after.status, "failed-software-avc");
  const r = JSON.parse(await read(highProfile[0]));
  const rows = JSON.parse(gunzipSync(await read(r.archive.file), { maxOutputLength: 16 * 1048576 }));
  r.avc.validation.streams[0].profile = "Constrained Baseline";
  assert.throws(() => verifyAvcRun(r, rows));
});

test("all three raw encoder trials stay rejected even with acceptable rates, queues and memory", async () => {
  const rows = await Promise.all(cases.map(replayAvc));
  assert.deepEqual(rows.map(r => r.target), [2000000, 2000000, 4000000]);
  assert.deepEqual(rows.map(r => r.peakMiB), [181.22265625, 115.53125, 98.03125]);
  assert.deepEqual(rows.map(r => r.valid), [23, 16, 16]);
  assert.deepEqual(rows.map(r => r.ssim), [0.960971, 0.960935, 0.971118]);
  assert.deepEqual(rows.map(r => r.packetClock), [null, null, 24]);
  assert.ok(rows.every(r => r.status === "failed-software-avc" && r.within && !r.quality && !r.aggregateClock));
  assert.ok(!conversionProfiles.some(p => isPublishedProfile(p) && p.output === "h264" && p.route === "re-encode"));
});

test("missing or inconsistent AVC packet and process evidence cannot become a pass", async () => {
  const report = JSON.parse(await read(cases[2][0]));
  const samples = JSON.parse(gunzipSync(await read(report.archive.file), { maxOutputLength: 16 * 1048576 }));
  const peak = report.avc.memory.peak.sequence;
  assert.ok(samples.some(s => s.sequence === peak));
  for (const edit of [
    j => j.validation.packetClock.durations.push(49999),
    j => { j.validation.sps.time_scale = 50; },
    j => { j.validation.streams[0].width = 1918; },
    j => { j.result.encoder.closedFrames--; },
    j => { j.result.peakPending++; },
    j => { j.validation.quality.ssimAtLeast098 = true; },
    j => { j.removed = false; },
    j => { j.memory.incrementalPrivateMiB = 1; },
  ]) {
    const r = structuredClone(report);
    edit(r.avc);
    assert.throws(() => verifyAvcRun(r, samples));
  }
  assert.throws(() => verifyAvcRun(report, samples.filter(s => s.sequence !== peak)));
});
