import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { recoverySession, replay, sameSettings } from "../scripts/lib/mkv-mpeg4-aac-replay.mjs";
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
const bframesRd = () => replay("evidence/2026-12-20T16-10-47-963Z-mkv-mpeg4-aac-bframesrd.json",
  "cf30726e5b4486848ffaffbff4e5cd3a24c1b7073358b3c191df7679829383c6");

test("B pictures plus RD reach quality at target rate, identical across two clean sessions", async () => {
  const [control, simple, rd, cold] = await Promise.all([
    corrected(), replay("evidence/2026-12-20T16-09-24-952Z-mkv-mpeg4-aac-bframes.json", "a3aafb0679c49d0c8afa37d774bfc59599f33d646e7a182ff7f3eae4b451da99"),
    bframesRd(), replay("evidence/2026-12-20T16-13-18-662Z-mkv-mpeg4-aac-bframesrd.json", "d7fed07d5dac974e2af7bc614b7986f06fc642ce9be7efcadffbb134257871c1"),
  ]);
  sameSettings(control, simple);
  sameSettings(simple, rd);
  assert.equal(simple.jobs[1].validation.quality.ssimAtLeast098, false);
  assert.equal(simple.status, "failed-private-mkv-mpeg4-aac");
  assert.deepEqual(rd.staged.build, cold.staged.build);
  assert.notEqual(rd.browserBirth.pid, cold.browserBirth.pid);
  assert.equal(rd.status, "passed-private-mkv-mpeg4-aac-fixtures");
  assert.equal(cold.status, rd.status);
  for (const [i, { validation: v }] of rd.jobs.entries()) {
    assert.deepEqual(v, cold.jobs[i].validation);
    assert.deepEqual(v.quality, checkMpeg4RateAndQuality(v.structure.streams[0], v.ssim));
    assert.ok(v.quality.rateWithin15Percent && v.quality.ssimAtLeast098);
    assert.equal(v.pictures.output.longestBRun, 2);
  }
});

test("interrupted-original reports retain the failed setup and later excessive memory even after correct saves", async () => {
  const first = await recoverySession("evidence/2026-12-20T16-14-53-363Z-mkv-mpeg4-aac-recovery-bframesrd.json",
    "f57253688e6af2546e37a5db8292e313994efbe999920c49ad9e3822d70fd878");
  assert.match(first.report.failures[0], /getState/);
  assert.equal(first.report.conversions, 1);
  const { report: r, samples } = await recoverySession("evidence/2026-12-20T16-17-59-207Z-mkv-mpeg4-aac-recovery-bframesrd.json",
    "3e8718d8d7f350f0f2255cd2804ff9d46c83c9e066a3e76916ffea440d5d1e6c");
  assert.equal(r.conversions, 2);
  assert.match(r.failures[0], /cleanupAboveIdleMiB/);
  assert.equal(r.jobs[3].cleanupAboveIdleMiB, 119.125);
  assert.equal(Math.max(...r.jobs.map(j => j.memory.incrementalPrivateMiB)), 207.828125);
  const median = window => samples.find(s => s.timestamp >= window.firstTimestamp &&
    s.timestamp <= window.lastTimestamp && s.privateBytes === window.privateBytes);
  const before = median(r.loaded).processes.find(p => p.pid === 39908);
  const after = median(r.jobs[3].after).processes.find(p => p.pid === before.pid && p.creationFileTime === before.creationFileTime);
  assert.equal((after.privateBytes - before.privateBytes) / 1048576, 153.34375);
});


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

test("the 64 MiB direct writer closes all four workers and repeats the same verified encode after interruptions", async () => {
  const [parent, twoWorkers, single, recovered] = await Promise.all([
    bframesRd(),
    replay("evidence/2026-12-20T16-25-42-049Z-mkv-mpeg4-aac-bframesrd.json", "9b49d2ef557bfeaa0761469b9b6e682198a99ec54aaf4664a97c747d2febd28b"),
    replay("evidence/2026-12-20T16-30-39-731Z-mkv-mpeg4-aac-bframesrd.json", "1eed9139cc2adbc2f2e1033550ec8c27e3c6a639dc8ffaff86fcf36567995680"),
    recoverySession("evidence/2026-12-20T16-32-09-268Z-mkv-mpeg4-aac-recovery-bframesrd.json", "4afe8f030718a7a30cb2af82f60a1a0911f9f4bbf2f278546b3ee9eaf9da09d4"),
  ]);
  assert.deepEqual(twoWorkers.staged.build, single.staged.build);
  assert.equal(parent.staged.build.wrapper, single.staged.build.wrapper);
  for (const [i, j] of single.jobs.entries()) {
    assert.deepEqual(j.validation, parent.jobs[i].validation);
    assert.deepEqual(j.validation, twoWorkers.jobs[i].validation);
    assert.equal(twoWorkers.jobs[i].metrics.activeWorkerCount, 2);
  }
  const { report: r, samples } = recovered;
  assert.equal(r.status, "passed-private-mkv-mpeg4-aac-recovery");
  assert.deepEqual(r.sourcePins, single.sourcePins);
  assert.equal(samples.length, 829);
  assert.equal(r.jobs.reduce((n, j) => n + j.memory.validSamples, 0), 236);
  assert.equal(Math.max(...r.jobs.map(j => j.cleanupAboveIdleMiB)), 12.078125);
  assert.equal(Math.max(...r.jobs.map(j => j.memory.incrementalPrivateMiB)), 174.5703125);
  for (const j of [...r.jobs, ...single.jobs]) {
    const m = j.metrics;
    assert.deepEqual([m.activeWorkerCount, m.sharedArrayBufferBytes, m.peakWasmMemoryBytes], [1, 4, 67108864]);
    assert.ok(m.peakQueuedBytes <= 262144 && m.peakPendingOperations === 1);
    assert.ok(j.workerClosedAt >= m.mkvInputLifecycle.inputFinalizedAt);
  }
  await assert.rejects(recoverySession("evidence/2026-12-20T16-27-20-470Z-mkv-mpeg4-aac-recovery-bframesrd.json",
    "335726cc94fe0cdb07ba333059e506d70348f001f73a9833fb384e0e08fcc4af"), /workerClosedAt/);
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
