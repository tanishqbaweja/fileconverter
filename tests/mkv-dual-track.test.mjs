import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { compareClocks } from "../scripts/lib/mkv-dual-track.mjs";
import { summarizeProtectedWindow } from "../scripts/lib/mkv-protected-repeat-contract.mjs";

const read = path => readFile(new URL("../" + path, import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

test("dual AAC validation catches timing loss even when packet counts match", () => {
  const input = [0, -21000, -23000].map(pts => [
    { pts, dts: pts, skip: pts ? 1024 : 0 }, { pts: 41000, dts: 41000, skip: 0 },
  ]);
  const small = structuredClone(input);
  small[2][0].pts -= 220;
  assert.deepEqual(compareClocks(input, small).map(row => row.ptsErrorUs), [0, 0, 220]);
  const delayed = structuredClone(input);
  delayed[2][1].pts += 21000;
  assert.equal(compareClocks(input, delayed)[2].ptsErrorUs, 21000);
  for (const change of [
    a => { a[2][0].skip = 0; }, a => { a[1].pop(); }, a => { a[0][1].dts = 0; },
    a => { a[2][1].dts = null; },
  ]) {
    const broken = structuredClone(input);
    change(broken);
    assert.throws(() => compareClocks(input, broken));
  }
});

async function replay(file, pin) {
  const raw = await read(file + ".json");
  assert.equal(sha(raw), pin);
  const report = JSON.parse(raw);
  assert.equal(report.status, "passed-private-mp4-picker-dual");
  assert.equal(report.originalBefore, undefined);
  assert.ok(report.syntheticOnly && report.controlled && report.headless);
  assert.ok(!report.publicEngineReplacement && report.ownedRuntimeRemoved && report.birthCleanup.allObservedBirthsAbsent);
  assert.deepEqual([report.failures, report.pageErrors, report.forbiddenRequests], [[], [], []]);
  assert.deepEqual([report.pageTraffic.unexpected, report.pageTraffic.controlledEngineResponses, report.cache.invalid], [0, 2, 0]);
  assert.equal(report.jobs.length, 1);
  const [job] = report.jobs;
  assert.ok(job.outputRemoved && job.dismissalLeftNoFile && job.verified);
  assert.deepEqual(job.saved.tracks, report.dual.tracks);
  assert.equal(job.saved.bytes, job.outputBytes);
  assert.ok(Math.abs(job.saved.duration - report.dual.duration) < 0.05);
  assert.deepEqual(job.saved.tracks.map(s => s.codec), ["hevc", "aac", "aac"]);
  assert.deepEqual(job.saved.tracks.slice(1).map(s => [s.language, s.sampleRate, s.default]),
    [["spa", 48000, 1], ["fra", 44100, 0]]);
  assert.notEqual(job.saved.tracks[1].decodedHash, job.saved.tracks[2].decodedHash);
  assert.deepEqual(job.clock.map(t => [t.packets, t.comparableDts, t.ptsErrorUs, t.dtsErrorUs, t.skip]),
    [[288, 286, 0, 0, 0], [564, 564, 333, 333, 1024], [518, 518, 236, 236, 1024]]);
  assert.deepEqual(job.timeline.tracks.slice(1).map(t => [t.kind, t.timeScale, t.edits.map(e => e.mediaTimeTicks)]),
    [["soun", 48000, ["1024"]], ["soun", 44100, ["1024"]]]);
  const packed = await read(report.archive.file);
  assert.equal(sha(packed), report.archive.sha256);
  const samples = JSON.parse(gunzipSync(packed, { maxOutputLength: 32 * 1048576 }));
  assert.equal(report.observer.intervalMs, 50);
  assert.deepEqual(summarizeProtectedWindow(samples, { start: job.start, end: job.end }, report.blank.privateBytes), job.memory);
  assert.equal(job.memory.unavailableSamples, 0);
  assert.equal(job.cleanupMiB, (job.after.privateBytes - report.loaded.privateBytes) / 1048576);
  assert.ok(job.cleanupMiB <= 96);
  const roles = ["conversion", "media-source-inspection", "mkv-transfer"];
  // Selecting the second H.264 fixture for MOV/3GP preview starts exactly
  // one more inspection worker. It must not open a second output writer.
  if (report.previewSelection) {
    assert.equal(report.previewSelection.selectedFileBytes, report.previewInput.bytes);
    assert.equal(report.previewSelection.contentPayloadsSent, 0);
    roles.push("media-source-inspection");
  }
  for (const workers of [report.lifetimes.targets, report.lifetimes.playwright]) {
    assert.deepEqual(workers.map(w => w.role), roles);
    assert.ok(workers.every(w => w.closed >= w.born));
  }
  return report;
}

test("dual AAC preview identifies both tracks without changing the three-track browser save", async () => {
  const before = await replay("evidence/2026-12-21T10-07-07-774Z-mp4-picker-dual",
    "aef2f11379f2ae13390788623bd9b32d665009a01238f928f3d14cf9457d5354");
  const after = await replay("evidence/2026-12-21T10-11-26-415Z-mp4-picker-dual",
    "fe3abf600048bb0f052945f74591b1f4d377bde32d1926449e4c339e83cd63dc");
  assert.deepEqual(after.dual, before.dual);
  assert.equal(after.references[0].inputSha256, before.references[0].inputSha256);
  assert.equal(after.jobs[0].outputSha256, before.jobs[0].outputSha256);
  assert.notEqual(after.pickerPage.sha256, before.pickerPage.sha256);
  assert.doesNotMatch(before.jobs[0].plan, /AAC startup skip/);
  assert.equal(after.previewInput.tracks[0].codec, "h264");
  for (const rows of [after.jobs[0].audioPlans, after.previewPlans.mov, after.previewPlans["3gp"]]) {
    assert.match(rows[0], /21\.333 ms AAC startup skip.*edit list.*spa.*48,000 Hz/);
    assert.match(rows[1], /23\.220 ms AAC startup skip.*edit list.*fra.*44,100 Hz/);
  }
});
