import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { replay, sameSettings } from "../scripts/lib/mkv-mpeg4-aac-replay.mjs";
import { checkDecodeOrder, checkMpeg4RateAndQuality, compareDisplayedFrames } from "../scripts/lib/check-mkv-mpeg4-aac.mjs";

test("the recovery command accepts a real timestamp including seconds and a complete receipt pin", async () => {
  const cli = await readFile(new URL("../scripts/check-mkv-publication-hold.mjs", import.meta.url), "utf8");
  const match = /^const mpeg4Recovery = \/(.+)\/\.exec\(process\.argv/m.exec(cli);
  assert.ok(match);
  const parser = new RegExp(match[1]);
  const stamp = "2026-12-20T16-10-47-963Z", pin = "cf30726e5b4486848ffaffbff4e5cd3a24c1b7073358b3c191df7679829383c6";
  const good = "--mpeg4-aac-recovery-bframesrd=" + stamp + ":" + pin;
  assert.deepEqual(parser.exec(good)?.slice(1), ["bframesrd", stamp, pin]);
  for (const invalid of [good.replace("-47-", "-"), good.slice(0, -1), good.replace(stamp, "../" + stamp)])
    assert.equal(parser.test(invalid), false);
});

test("compare display order independently of encoder-selected prediction, fail on guessed or absent clocks", async () => {
  const frame = (type, pts, best = pts) =>
    "frame|pts_time=" + pts + "|best_effort_timestamp_time=" + best + "|pict_type=" + type;
  const source = [frame("I", "0.000000"), frame("P", "0.042000"), frame("P", "0.083000")];
  const reordered = [source[0], frame("B", "0.042000"), source[2]];
  const compared = await compareDisplayedFrames(source, reordered);
  assert.equal(compared.pictures.output.B, 1);
  assert.equal(compared.pictures.input.B, 0);
  assert.deepEqual(compared.pts, { count: 3, maxErrorSeconds: 0 });
  await assert.rejects(compareDisplayedFrames(source, reordered.slice(1)), /count changed/);
  await assert.rejects(compareDisplayedFrames(source, [frame("I", "0.000000", "0.042000")]), /guess/);
  await assert.rejects(compareDisplayedFrames(source, ["frame|pts_time=N\/A"]), /invalid/);
  await assert.rejects(compareDisplayedFrames(source, source, 2));
});

test("MPEG-4 decode order allows a leading negative DTS, not regressions or presentation before decode", async () => {
  const packet = (pts, dts) => "packet|pts_time=" + pts.toFixed(6) + "|dts_time=" + dts.toFixed(6);
  const packets = [packet(0, -0.042), packet(0.083, 0), packet(0.042, 0.042)];
  assert.deepEqual(await checkDecodeOrder(packets, 3), { count: 3, reordered: 1 });
  await assert.rejects(checkDecodeOrder([...packets, packet(0.2, 0)], 4));
  await assert.rejects(checkDecodeOrder([packet(0, 0.042)], 1));
  await assert.rejects(checkDecodeOrder(packets, 4));
});

const baseline = () => replay("evidence/2026-12-20T15-32-21-017Z-mkv-mpeg4-aac.json",
  "0d98a82298482f300791d528101ba08619662f5f89744c378462bf30f874ff93");
const corrected = () => replay("evidence/2026-12-20T15-39-37-795Z-mkv-mpeg4-aac.json",
  "bf8f54cc3c08a50a94e786560b20e1c9cf410c810fcfa1d5f4d55492691bcdae");


test("rate fix corrects both bitrates but the 720p re-encode still misses the picture gate", async () => {
  const [before, after] = await Promise.all([baseline(), corrected()]);
  sameSettings(before, after);
  assert.equal(before.staged.build.wrapper, after.staged.build.wrapper);
  assert.equal(after.status, "failed-private-mkv-mpeg4-aac");
  assert.deepEqual(after.jobs.map(j => j.validation.quality.actual), [2217007, 2048276]);
  assert.deepEqual(after.jobs.map(j => j.validation.ssim), [0.992943, 0.978161]);
  for (const { validation: v } of after.jobs) {
    assert.deepEqual(v.quality, checkMpeg4RateAndQuality(v.structure.streams[0], v.ssim));
    assert.equal(v.quality.rateWithin15Percent, true);
    assert.equal(v.passed, v.quality.ssimAtLeast098);
  }
});

test("the unbound first HEVC output has no fidelity proof; later high-quality pilot failed rate control", async () => {
  const failed = await replay("evidence/2026-12-20T15-30-31-400Z-mkv-mpeg4-aac.json",
    "e77b0336ca88a094a26d7b26e1f8611094cff0527776fee561affb9696e8764a");
  assert.match(failed.failures[0], /expectedBytes/);
  assert.equal(failed.jobs[1].validation, undefined);
  const r = await baseline();
  assert.deepEqual(r.inputs, failed.inputs);
  assert.deepEqual(r.staged.build, failed.staged.build);
  assert.deepEqual(r.jobs.map(j => j.validation.structure.streams[0].bit_rate), ["2964907", "9516515"]);
  for (const j of r.jobs) {
    const q = checkMpeg4RateAndQuality(j.validation.structure.streams[0], j.validation.ssim);
    assert.ok(q.ssimAtLeast098 && !q.rateWithin15Percent);
  }
});

test("rate accuracy and picture quality are independent gates", () => {
  assert.equal(checkMpeg4RateAndQuality({ bit_rate: "2000000" }, 0.9799).ssimAtLeast098, false);
  assert.equal(checkMpeg4RateAndQuality({ bit_rate: "2300001" }, 1).rateWithin15Percent, false);
  assert.throws(() => checkMpeg4RateAndQuality({ bit_rate: "N/A" }, 1));
  assert.throws(() => checkMpeg4RateAndQuality({ bit_rate: "2000000" }, NaN));
});

test("the four-vector comparison measured real packet reordering, not just a configured flag", async () => {
  const [control, motion, bidir] = await Promise.all([
    corrected(),
    replay("evidence/2026-12-20T16-00-35-749Z-mkv-mpeg4-aac-motion.json",
      "ba4567c13442955e16c1593d5f8f4216c3acf26f7cededed67a0c91779908cb5"),
    replay("evidence/2026-12-20T16-02-06-993Z-mkv-mpeg4-aac-bidir.json",
      "83a209527182c9fe4db0493f63384cbe2817eed99b3f5768646408fcc395c501"),
  ]);
  for (const r of [motion, bidir]) {
    sameSettings(control, r);
    assert.equal(r.status, "failed-private-mkv-mpeg4-aac");
    assert.deepEqual(r.jobs.map(j => j.validation.quality.ssimAtLeast098), [true, false]);
    assert.deepEqual(r.jobs.map(j => j.validation.quality.rateWithin15Percent), [true, true]);
    assert.deepEqual(r.jobs[1].validation.pictures.input, { I: 6, P: 67, B: 215, longestBRun: 3 });
  }
  assert.deepEqual(motion.jobs.map(j => j.validation.decodeOrder.reordered), [0, 0]);
  assert.deepEqual(bidir.jobs.map(j => j.validation.decodeOrder.reordered), [32, 96]);
  assert.deepEqual(bidir.jobs.map(j => j.validation.pictures.output.longestBRun), [2, 2]);
  assert.deepEqual(bidir.jobs.map(j => j.validation.pictures.output.B), [63, 191]);
  assert.deepEqual([motion, bidir].map(r => r.jobs[1].validation.ssim), [0.977668, 0.979427]);
});

test("neither higher-cost decision mode clears the same HEVC quality bar", async () => {
  const [control, rd, trellis] = await Promise.all([
    corrected(),
    replay("evidence/2026-12-20T15-46-59-709Z-mkv-mpeg4-aac-rd.json",
      "c5b5090a0ac64f756bebeee6b1f4e973e9577f6b4d8588aa26eca70eacb8791b"),
    replay("evidence/2026-12-20T15-48-32-081Z-mkv-mpeg4-aac-trellis.json",
      "ba249d014c956dee6f4496c612be001858408bf07e8ef83ea7811cbe6fcaf3c0"),
  ]);
  assert.deepEqual([rd, trellis].map(r => r.staged.build.decisions), ["rd", "trellis"]);
  assert.deepEqual([rd, trellis].map(r => r.jobs[1].validation.ssim), [0.979066, 0.978743]);
  for (const candidate of [rd, trellis]) {
    sameSettings(control, candidate);
    assert.deepEqual(control.staged.build.rateControl, candidate.staged.build.rateControl);
    assert.equal(candidate.status, "failed-private-mkv-mpeg4-aac");
    assert.match(candidate.failures[0], /hevc: bitrate or decoded picture quality failed/);
    for (const [i, { metrics, validation: v }] of candidate.jobs.entries()) {
      assert.deepEqual(v.quality, checkMpeg4RateAndQuality(v.structure.streams[0], v.ssim));
      assert.ok(v.quality.rateWithin15Percent);
      assert.equal(v.quality.ssimAtLeast098, i === 0);
      assert.equal(v.passed, i === 0);
      assert.ok(metrics.elapsedMs > control.jobs[i].metrics.elapsedMs);
    }
  }
});
