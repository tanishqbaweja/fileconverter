import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createHash } from "node:crypto";
import { compareMovTags } from "../scripts/lib/check-original-hevc-mov.mjs";
import { replayOriginalVideoJournal } from "../scripts/lib/replay-original-video-journal.mjs";
import { verifyOriginalMov, verifiedMovNames, checkMovFidelity } from "../scripts/lib/hevc-mov-original-evidence.mjs";

test("check both MOV roles and titles without copying private tag values into reports", () => {
  const source = { format: { tags: { TITLE: "input-only", creation_time: "2026-01-01T10:00:00.990Z" } },
    streams: [0, 1].map(i => ({ tags: { title: "input-only" + i }, disposition: { default: 1, forced: 1 } })) };
  const mov = structuredClone(source);
  mov.format.tags = { title: "input-only", creation_time: "2026-01-01T10:00:00Z" };
  mov.streams[1].disposition.forced = 0;
  delete mov.streams[0].tags.title;
  const proof = compareMovTags(source, mov);
  assert.ok(proof.title && proof.creationTimeToSecond);
  assert.deepEqual(proof.streamTitles, [false, true]);
  assert.deepEqual(proof.roles[1], { original: [1, 1], written: [1, 0] });
  assert.doesNotMatch(JSON.stringify(proof), /input-only|2026/);
});

test("the first 24 MiB MOV specialist fixes both clocks but fails the forced disposition gate", async () => {
  const file = "evidence/2026-12-20T19-41-05-706Z-mkv-hevc-mov.json";
  const bytes = await readFile(new URL("../" + file, import.meta.url));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), "4c651c4fbb4c4d7a77d1fce0774c81b78782fad6198251bfbb14a36665da918b");
  const r = JSON.parse(bytes), { fullJob: j } = r;
  assert.equal(r.status, "failed-private-hevc-mov");
  assert.equal(r.staged.build.run, "50670220650");
  assert.ok(j.outputRemoved && r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  assert.deepEqual(r.forbiddenRequests, []);
  assert.deepEqual(r.originalBefore, r.originalAfter);
  assert.equal(j.metrics.outputBytes, 2962295924);
  assert.equal(j.metrics.peakWasmMemoryBytes, 24 * 1048576);
  assert.deepEqual(j.validation.failures, ["structure: Stream 0 disposition forced changed"]);
  const { video, audio } = j.validation;
  assert.ok(video.packetBytesIdentical && audio.packetBytesIdentical);
  assert.equal(j.validation.passed, undefined);
  assert.equal(j.validation.completeVideo, undefined);
  assert.deepEqual([video.packets, video.comparableDts, video.maximumPtsDeltaUs, video.maximumDtsDeltaUs],
    [296160, 296158, 0, 0]);
  assert.deepEqual([audio.packets, audio.initialSkipSamples], [289221, 5058]);
  const { count, missing, exceeded, peak, delta } = await replayOriginalVideoJournal(r,
    new URL("../" + r.archive.file, import.meta.url));
  assert.deepEqual([count, missing, exceeded, delta(peak.privateBytes)], [280, 0, 0, 175.5859375]);
});

test("fixed MOV preserves source clocks and full content with matching titles in the actual QuickTime name fields", async () => {
  const { report, replay, names } = await verifyOriginalMov("evidence/2026-12-20T19-48-53-248Z-mkv-hevc-mov.json",
    "83160b21e6567ae1f2a810d63545347dca94b6d860a4c300996a2eabc2800bd5");
  const job = report.fullJob, v = job.validation;
  assert.equal(job.metrics.outputBytes, 2962296028);
  assert.equal(names.metadataBytesRead, 172);
  assert.deepEqual(v.tags.streamTitles, [false, false]);
  assert.deepEqual(names.tracks.map(t => t.namePayloadMatches), [true, true]);
  assert.equal(v.tags.website, false);
  assert.ok(replay.delta(replay.peak.privateBytes) <= 250);
  assert.equal(job.storageAfter.usage, 0);
  for (const mutate of [
    p => { p.video.maximumPtsDeltaUs = 83000; }, p => { p.audio.initialSkipSamples = 0; },
    p => { p.audio.packetBytesIdentical = false; }, p => { p.video.packets--; },
    p => { p.timeline.tracks[1].edits[0].mediaTimeTicks = "0"; },
    p => { p.tags.roles[1].written[1] = 0; }, p => { p.tags.roles[0].written[1] = 0; },
    p => { p.completeVideo.decodedFrames--; }, p => { p.completeVideo.duplicateFrames++; },
    p => { p.structure.subtitleDisclosed = false; }, p => { p.pcm = "changed"; },
  ]) {
    const changed = structuredClone(v);
    mutate(changed);
    assert.throws(() => checkMovFidelity(changed));
  }
  const changed = structuredClone(report);
  changed.fullJob.binding.physicalIdentity.ino = "0";
  await assert.rejects(verifiedMovNames(changed));
  const other = structuredClone(report);
  other.fullJob.validation.sha256 = "0".repeat(64);
  await assert.rejects(verifiedMovNames(other));
});
