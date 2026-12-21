import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { replayAac } from "../scripts/lib/mkv-aac-replay.mjs";
import { needsMkvAacSpecialist } from "../lib/mkv-aac-timing.ts";

test("both exports survive reload and server shutdown; no media enters the cache", async () => {
  const r = await replayAac("offline"), d = r.offline;
  assert.equal(r.status, "passed-mkv-aac-offline");
  assert.ok(d.offline && d.serverStopped && d.serverClosure.ownedRootAbsent && d.pickerDetached);
  assert.equal(r.requests, d.onlineRequests);
  assert.deepEqual(d.warm, d.after);
  assert.equal(d.checkpoints.length, 6);
  for (const c of d.checkpoints) assert.ok(!c.online && !c.events.includes("online"));
  assert.deepEqual(d.cacheBodies.map(x => x.sha256), r.served.map(x => x.sha256));
  assert.deepEqual(r.jobs.map(j => j.action), ["online", "online", "offline", "offline"]);
  for (const i of [0, 1]) {
    assert.match(r.jobs[i].sha256, /^[0-9a-f]{64}$/);
    assert.equal(r.jobs[i].sha256, r.jobs[i+2].sha256);
    assert.deepEqual(r.jobs[i].output, r.jobs[i+2].output);
  }
});

test("raw AAC keeps one payload without edits; M4A preserves both languages, packets and decoded tracks", async () => {
  let source;
  for (const id of ["general", "cache", "specialist", "grouped"]) {
    const r = await replayAac(id);
    source ??= r.input;
    assert.deepEqual(r.input, source);
    const [raw, m4a] = r.jobs;
    const p = r.publicSelection;
    assert.ok(p.mixedBlockedAcrossReview && p.noOutput && p.original.completeOriginalSelected);
    assert.match(p.originalWarning, /cannot carry.*105\.375 ms/);
    assert.match(p.originalAlternative, /Preserve.*105\.375 ms/);
    assert.match(p.before, /2 with audio trim changes/);
    assert.doesNotMatch(p.after, /trim changes/);
    assert.deepEqual([raw.ext, m4a.ext], ["aac", "m4a"]);
    assert.ok(raw.sourceTrimExplainsDifference && raw.output.tracks.length === 1);
    const [track] = raw.output.tracks;
    assert.equal(track.skip, 0);
    assert.notEqual(track.pcm, source.tracks[0].pcm);
    assert.equal(track.payload, source.tracks[0].payload);
    assert.deepEqual(m4a.output.tracks, source.tracks);
    assert.deepEqual(m4a.timeline.tracks.map(t => [t.timeScale, t.edits[0].mediaTimeTicks]),
      [[48000, "1024"], [44100, "1024"]]);
    if (id === "cache") assert.equal(r.codeRequests, 1);
    if (id === "grouped") {
      assert.equal(r.codeRequests, 0);
      assert.ok(r.staged.deliveredFromBuild);
      assert.deepEqual(raw.metrics.transportWrites, { capacityBytes: 262144, nativeWrites: 377,
        destinationWrites: 1, acknowledgedBytes: 99153 });
    }
  }
});

test("the general M4A path wins the contemporaneous large-file comparison; all candidates match independent PCM proof", async () => {
  const a = await replayAac("fullSpecialist"), b = await replayAac("fullGeneral");
  const original = await readFile(new URL("../" + b.contentReference.file, import.meta.url));
  assert.equal(createHash("sha256").update(original).digest("hex"), b.contentReference.sha256);
  const v = JSON.parse(original).jobs[0].validation;
  assert.ok(v.passed && v.packets.packetBytesIdentical && v.packets.packets === 289221 && v.decodedPcm);
  const median = r => r.jobs.map(j => j.metrics.elapsedMs).sort((x,y) => x-y)[1];
  assert.ok(median(b) < median(a));
  assert.equal(needsMkvAacSpecialist("mkv-to-aac", b.originalBefore.bytes), true);
  assert.equal(needsMkvAacSpecialist("mkv-to-m4a", 128 * 1048576), true);
  assert.equal(needsMkvAacSpecialist("mkv-to-m4a", 128 * 1048576 + 1), false);
  assert.equal(needsMkvAacSpecialist("mp4-to-aac", 1024), false);
  const recovery = await replayAac("fullRecovery"), clean = await replayAac("fullClean");
  assert.deepEqual(recovery.jobs.map(j => j.state), ["cancelled", "complete", "error", "complete"]);
  assert.ok(recovery.jobs[0].acknowledgedBeforeCancel >= 1048576);
  assert.match(recovery.jobs[2].error, /destination rejected a bounded write/i);
  for (const r of [a, b, recovery, clean]) {
    assert.deepEqual(r.contentReference, b.contentReference);
    if (r === recovery || r === clean) assert.equal(r.sameSessionReference.sha256, b.hash);
    for (const j of r.jobs.filter(j => j.state === "complete")) {
      assert.equal(j.validation.sha256, v.sha256);
      assert.equal(j.validation.timeline.tracks[0].edits[0].mediaTimeTicks, "5058");
      assert.deepEqual(j.validation.index, v.index);
    }
  }
});
