import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { summarizeProtectedWindow } from "../scripts/lib/mkv-protected-repeat-contract.mjs";

const sha = data => createHash("sha256").update(data).digest("hex");
const read = file => readFile(new URL("../" + file, import.meta.url));
async function replay(file, pin) {
  const data = await read(file);
  assert.equal(sha(data), pin);
  const report = JSON.parse(data);
  const archive = await read(report.archive.file);
  assert.equal(sha(archive), report.archive.sha256);
  const samples = JSON.parse(gunzipSync(archive, { maxOutputLength: 16 * 1048576 }));
  assert.ok(report.headless && report.blank.stable && report.loaded.stable);
  assert.deepEqual(report.forbiddenRequests, []);
  assert.ok(report.ownedRuntimeRemoved && report.birthCleanup.allObservedBirthsAbsent);
  for (const job of report.jobs) {
    if (job.start === undefined) {
      assert.ok(report.failures.length && !job.state && !job.metrics && !job.end);
      continue;
    }
    assert.ok(job.outputRemoved && job.after.stable);
    const active = summarizeProtectedWindow(samples, { start: job.start, end: job.end }, report.blank.privateBytes);
    assert.deepEqual(active, job.memory);
    assert.equal(active.unavailableSamples, 0);
    assert.equal((job.after.privateBytes - report.loaded.privateBytes) / 1048576, job.cleanupAboveIdleMiB);
    assert.ok(job.cleanupAboveIdleMiB <= 96);
  }
  return report;
}

test("both rejected video FLAC paths clean up without claiming a save", async () => {
  const gate = await replay("evidence/2026-12-20T18-06-48-502Z-video-flac.json",
    "a1887e58f42f7868f45e64c7c4b0cd0bd94229ee4dd04f8c5f39e85bc967d8a6");
  const parser = await replay("evidence/2026-12-20T18-08-12-780Z-video-flac.json",
    "5e38954a5850d803467467f7175d508145415558ecd391c18a76c94c56059065");
  for (const r of [gate, parser]) {
    assert.equal(r.conversions, 0);
    assert.equal(r.jobs[0].state, "error");
  }
  assert.match(gate.jobs[0].error, /native media arguments/);
  assert.match(parser.jobs[0].error, /video startup order/);
  assert.equal(parser.jobs[0].metrics.outputBytes, 629);
});

function verifySave(job, codec, packets, channels, rate) {
  const v = job.validation, m = job.metrics;
  assert.equal(job.state, "complete");
  assert.deepEqual(v.before.streams.map(s => s.codec_name), [codec, "aac"]);
  assert.deepEqual(v.after.streams.map(s => s.codec_name), [codec, "flac"]);
  assert.equal(v.after.format.format_name, "matroska,webm");
  assert.equal(Number(v.after.format.size), m.outputBytes);
  assert.equal(v.after.streams[1].channels, channels);
  assert.equal(Number(v.after.streams[1].sample_rate), rate);
  assert.ok(v.video.identicalVideoPayloads && v.fullVideoDecode);
  assert.equal(v.video.packets, packets);
  assert.equal(v.video.comparableDts + v.video.leadingMissing, packets);
  assert.ok(Math.max(v.video.maxPtsUs, v.video.maxDtsUs, v.video.maxDurationUs) <= 1000);
  assert.ok(v.pcm.exact && v.pcm.losslessRequired && !v.pcm.maximumAbsoluteError);
  assert.equal(v.pcm.sourceSha256, v.pcm.outputSha256);
  assert.equal(v.pcm.outputSha256, v.hostOutputS16.slice(7));
  assert.equal(v.hostExact, v.hostSourceS16 === v.hostOutputS16);
  assert.equal(v.sourceClock.samples, v.flacClock.samples);
  assert.equal(v.pcm.samples, channels * v.flacClock.samples);
  assert.ok(Math.abs(v.sourceClock.firstUs - v.flacClock.firstUs) <= 1000);
  assert.ok(Math.max(v.sourceClock.maxDriftUs, v.flacClock.maxDriftUs) <= 1000);
  assert.equal(m.peakWasmMemoryBytes, 32 * 1048576);
  assert.deepEqual([m.peakPendingOperations, m.pendingOperations, m.queuedBytes, m.audioInputTransport.peakInFlight], [1, 0, 0, 1]);
  for (const k of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"])
    assert.ok(m[k] > 0 && m[k] <= 262144);
  const life = m.mkvInputLifecycle;
  assert.ok(life.opened && life.opened === life.released && life.releaseFailures === 0);
}

test("two MKV saves preserve all video packets and 16-bit reference samples before the MP4 routing failure", async () => {
  const report = await replay("evidence/2026-12-20T18-15-14-615Z-video-flac.json",
    "ee57ceba901a63836a46c3795f833e264dbcf3d4fd37ebf82069f29557a1e5ea");
  assert.equal(report.conversions, 2);
  assert.match(report.failures[0], /media-plan-stream-1/);
  const [avc, hevc, selection] = report.jobs;
  assert.equal(selection.id, "mp4-to-mkv-flac");
  assert.equal(selection.start, undefined);
  verifySave(avc, "h264", 96, 1, 48000);
  verifySave(hevc, "hevc", 288, 1, 48000);
});

test("the MP4-only recovery changed AAC to stereo FLAC and kept H.264", async () => {
  const report = await replay("evidence/2026-12-20T18-17-42-367Z-video-flac.json",
    "5362ad0399677f9bb07241723984e9b0b7aaa00d6771bd76aaad76f3075ca909");
  assert.deepEqual(report.failures, []);
  assert.equal(report.conversions, 1);
  assert.equal(report.jobs[0].selected, "mp4-to-mkv-flac");
  verifySave(report.jobs[0], "h264", 150, 2, 44100);
});

test("interrupted full input: no file remains, both next HEVC saves verify independently", async () => {
  const report = await replay("evidence/2026-12-20T18-20-17-022Z-video-flac.json",
    "b5eaa2329e49304c0fdc4622dc3645a728314980a4dd1d0113e596b1e62b1bed");
  assert.deepEqual(report.failures, []);
  assert.deepEqual(report.originalBefore, report.originalAfter);
  assert.equal(report.originalBefore.sha256, "31f36695b5b44c62125a9e4264e84dc085accd21c02cc3487aae597f54b9db34");
  assert.equal(report.conversions, 2);
  const [cancel, first, reject, second] = report.jobs;
  assert.equal(cancel.state, "cancelled");
  assert.ok(cancel.acknowledged >= 1048576);
  assert.equal(reject.state, "error");
  assert.match(reject.error, /destination rejected a bounded write/i);
  for (const j of [cancel, reject]) {
    const m = j.metrics;
    assert.ok(j.protectedOriginal && j.emptyOrAbsent);
    assert.deepEqual([m.pendingOperations, m.queuedBytes], [0, 0]);
    assert.equal(m.mkvInputLifecycle.opened, m.mkvInputLifecycle.released);
    assert.equal(m.mkvInputLifecycle.releaseFailures, 0);
  }
  for (const j of [first, second]) verifySave(j, "hevc", 288, 1, 48000);
  assert.deepEqual(first.validation, second.validation);
});
