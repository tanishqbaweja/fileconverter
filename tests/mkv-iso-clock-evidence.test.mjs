import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { replay } from "../scripts/lib/mkv-iso-clock-replay.mjs";
import { requireIsoClock } from "../lib/mkv-iso-clock-qualification.ts";

const read = file => readFile(new URL("../" + file, import.meta.url));
const sha = data => createHash("sha256").update(data).digest("hex");

test("public selector avoids automatic copies and gives a measured warning for each manual format", async () => {
  const data = await read("evidence/2026-12-20T19-09-54-042Z-mkv-publication-ui.json");
  assert.equal(sha(data), "8c43ebfbab711b6763119091a14694f9a31e73f946815efbf4fc2e0329e8aa48");
  const ui = JSON.parse(data);
  assert.equal(ui.status, "passed-headless-selector-only-not-conversion-acceptance");
  assert.deepEqual([ui.compatibleDefault, ui.fullDefault, ui.conversions], ["", "", 0]);
  for (const ext of ["mov", "3gp"]) assert.match(ui.isoTimingWarnings[ext], /21\.333 ms.*first video frame.*out of sync/);
  assert.ok(ui.ownedRuntimeRemoved && ui.birthCleanup.allObservedBirthsAbsent);
  assert.deepEqual(ui.forbiddenRequests, []);
});

const before = () => replay("evidence/2026-12-20T18-53-19-022Z-mkv-iso-aac.json",
  "9bc7d278f12c1ce5a35ab12bea52181e0004951f4a639430d74fa227dd1be85f");

test("MPEG clocks cannot be injected on public, unselected or different-profile jobs", () => {
  for (const id of ["mkv-to-mov", "mkv-to-3gp"]) {
    assert.equal(requireIsoClock(undefined, "localhost", id, "handle"), false);
    assert.throws(() => requireIsoClock(true, "localhost", id, "handle"));
    assert.throws(() => requireIsoClock(true, "example.org", id, "handle"));
    assert.throws(() => requireIsoClock(true, "localhost", id, "opfs-test"));
  }
  assert.throws(() => requireIsoClock(true, "localhost", "mp4-to-mov", "handle"));
});

test("all six public baseline saves lose every AAC edit despite identical compressed payloads", async () => {
  const r = await before();
  assert.equal(r.status, "failed-mkv-iso-aac");
  assert.equal(r.conversions, 6);
  let tracks = 0;
  for (const job of r.jobs) {
    const source = r.inputs.find(i => i.fixture === job.fixture);
    assert.match(job.validation.errors[0], /Video packet duration/);
    for (const track of source.facts.streams.slice(1)) {
      tracks++;
      const saved = job.validation.streams[track.index];
      assert.equal(track.startup.skip, 1024);
      assert.equal(saved.startup.skip, 0);
      assert.equal(track.aac, saved.aac);
      assert.notEqual(track.decoded, saved.decoded);
    }
  }
  assert.equal(tracks, 10);
});

const candidate = () => replay("evidence/2026-12-20T19-03-16-581Z-mkv-iso-aac.json",
  "689a4eebd4824923df6c240c90e742ba119fca502a01c400dae55b6f2efd06fe");

const repeated = () => replay("evidence/2026-12-20T19-11-45-653Z-mkv-iso-aac.json",
  "b96622dfc5109b05b6419ea2ce64e95a1c541ea8b940a2b7dc8b520982bfb094");

function decodedSave(input, job) {
  const { validation: v, metrics: m } = job;
  assert.equal(job.state, "complete");
  assert.ok(job.binding.uniquePhysicalMatch && !job.binding.convertedCopyCreated);
  assert.deepEqual(v.errors, []);
  assert.deepEqual(v.streams.map(s => s.decoded), input.facts.streams.map(s => s.decoded));
  const [video, audio] = v.streams.map(s => s.packetProof);
  assert.ok(video.packetBytesIdentical && audio.packetBytesIdentical);
  assert.deepEqual([video.packets, video.comparableDts, audio.packets, audio.initialSkipSamples], [1800, 1800, 3376, 1024]);
  assert.deepEqual([video.maximumPtsDeltaUs, video.maximumDtsDeltaUs, video.maximumDurationDeltaUs], [0, 0, 0]);
  assert.ok(audio.maximumPtsErrorSeconds <= 0.001 && audio.maximumDtsErrorSeconds <= 0.001);
  assert.equal(v.timeline.tracks[1].edits.at(-1).mediaTimeTicks, "1024");
  assert.deepEqual(v.index.tracks.map(t => t.id), v.timeline.tracks.map(t => t.id));
  assert.deepEqual([m.peakWasmMemoryBytes, m.activeWorkerCount, m.sharedArrayBufferBytes], [33554432, 1, 4]);
  assert.deepEqual([m.peakPendingOperations, m.pendingOperations, m.queuedBytes], [1, 0, 0]);
  assert.deepEqual([m.audioInputTransport.peakInFlight, m.audioInputTransport.inFlight], [1, 0]);
  for (const k of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"]) assert.ok(m[k] > 0 && m[k] <= 262144);
}

test("three saves per format in one Chrome session preserve all packets, clocks and decoded content", async () => {
  const r = await repeated();
  assert.equal(r.status, "passed-private-mkv-iso-stress");
  assert.equal(r.conversions, 6);
  assert.equal(r.inputs[0].sha256, "a18cf065ec6f5cefd81d1fc45a049f4908760edb8b47668854e5ff0d98a89a5e");
  assert.deepEqual(r.staged.build, (await candidate()).staged.build);
  for (const ext of ["mov", "3gp"]) {
    const saves = r.jobs.filter(j => j.extension === ext);
    assert.deepEqual(saves.map(s => s.round), [1, 2, 3]);
    for (const job of saves) {
      decodedSave(r.inputs[0], job);
      assert.equal(job.metrics.inputBytes, 163327853);
      assert.equal(job.metrics.outputBytes, ext === "mov" ? 163338231 : 163338095);
      assert.equal(job.validation.sha256, saves[0].validation.sha256);
    }
  }
});

test("fresh Chrome session saves identical files after cancellation and rejected writes", async () => {
  const prior = await repeated();
  const r = await replay("evidence/2026-12-20T19-22-33-126Z-mkv-iso-aac.json",
    "008e9a6b427f49ee2a80378440b754145f7b24aaa0fc492b0ab5951d97cac01c");
  assert.equal(r.status, "passed-private-mkv-iso-recovery");
  assert.equal(r.conversions, 6);
  assert.deepEqual(r.inputs, prior.inputs);
  assert.deepEqual(r.browser, prior.browser);
  assert.notEqual(r.browserBirth.createdAt, prior.browserBirth.createdAt);
  assert.deepEqual(r.staged.build, prior.staged.build);
  for (const ext of ["mov", "3gp"]) {
    const control = prior.jobs.find(j => j.extension === ext);
    const jobs = r.jobs.filter(j => j.extension === ext);
    assert.deepEqual(jobs.map(j => j.action), ["fresh", "cancel", "save", "reject", "save"]);
    assert.deepEqual(jobs.map(j => j.state), ["complete", "cancelled", "complete", "error", "complete"]);
    decodedSave(r.inputs[0], jobs[0]);
    assert.ok(jobs[1].acknowledged >= 1048576);
    assert.match(jobs[3].error, /destination rejected a bounded write/);
    for (const j of jobs) {
      const m = j.metrics;
      const reader = m.mkvInputLifecycle;
      assert.ok(reader.opened && reader.opened === reader.released && !reader.releaseFailures);
      assert.deepEqual([m.pendingOperations, m.queuedBytes], [0, 0]);
      if (j.state !== "complete") assert.ok(j.emptyOrAbsent);
      else {
        assert.equal(j.validation.sha256, control.validation.sha256);
        assert.equal(m.outputBytes, control.metrics.outputBytes);
        if (j.action === "save") assert.ok(j.validation.timelineAndIndexVerified && j.validation.identicalToDecodedControl);
      }
    }
  }
});

test("both private writers preserve variable cadence, reordered decode and the 5s start without accepting nominal durations as intervals", async () => {
  const r = await replay("evidence/2026-12-20T19-07-20-921Z-mkv-iso-aac.json",
    "5b7409694995d452d9523b4b4376bd92df2d3465105909736bf2861572001b9a");
  assert.deepEqual(r.staged.build, (await candidate()).staged.build);
  assert.equal(r.conversions, 6);
  assert.equal(r.status, "passed-private-mkv-iso-vfr-timelines");
  assert.deepEqual(r.failures, []);
  for (const [i, j] of r.jobs.entries()) {
    const { presentation: p, intervals: v, errors } = j.validation;
    assert.deepEqual(errors, []);
    assert.equal(v.packets, 72);
    assert.equal(v.comparableDts, i < 2 ? 72 : 70);
    assert.deepEqual([v.maximumPtsDeltaUs, v.maximumDtsDeltaUs, v.maximumIntervalErrorUs], [0, 0, 0]);
    assert.equal(v.maximumDefaultDurationDifferenceUs, 43000);
    assert.ok(v.everyOutputIntervalCheckedAgainstAdjacentDts && v.packetBytesIdentical);
    assert.ok(p.completeDecodedContentEqual && p.serializedUnknownDurationsAndEditsChecked);
    assert.equal(p.source.start, i >= 4 ? 5 : 0);
    assert.equal(p.output.start, p.source.start);
    assert.ok(Math.abs(p.output.end - p.source.end) <= 0.001);
  }
});

test("same six inputs: exact audio restored; original nominal-duration failure retained for both variable fixtures", async () => {
  const [original, r] = await Promise.all([before(), candidate()]);
  assert.equal(r.status, "failed-mkv-iso-aac");
  assert.deepEqual(r.inputs, original.inputs);
  assert.deepEqual(r.browser, original.browser);
  assert.equal(r.conversions, 6);
  assert.equal(r.staged.build.run, "50666509528");
  for (const asset of r.served) assert.ok(r.engineRequests.includes("/" + asset.relative));
  for (const [i, job] of r.jobs.entries()) {
    const source = r.inputs.find(input => input.fixture === job.fixture);
    assert.equal(job.id, original.jobs[i].id);
    for (const s of source.facts.streams.slice(1)) {
      const target = job.validation.streams[s.index];
      assert.equal(target.packetProof.initialSkipSamples, 1024);
      assert.equal(target.decoded, s.decoded);
      assert.equal(target.aac, s.aac);
      assert.ok(target.packetProof.maximumPtsErrorSeconds <= 0.001);
    }
    if (i < 2) assert.deepEqual(job.validation.errors, []);
    else assert.deepEqual(job.validation.errors, ["Stream 0: Video packet duration exceeds one source tick at packet 1"]);
  }
});
