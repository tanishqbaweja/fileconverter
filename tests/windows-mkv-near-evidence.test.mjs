import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { verifiedFive } from "../scripts/lib/windows-mkv-five-proof.mjs";
import { checkWindow, checkSave, checkRetirement } from "../scripts/lib/windows-mkv-gates.mjs";
import { compareWindowsSizes, windowsWritingPhases } from "../scripts/lib/windows-mkv-scaling-summary.mjs";
import { linuxScalePlan } from "../scripts/lib/linux-mkv-scale.mjs";

const base = "2026-12-21T08-07-36Z-windows-mkv-near10gb";
const read = suffix => readFile(new URL("../evidence/" + base + suffix, import.meta.url));
const sha = b => createHash("sha256").update(b).digest("hex");

test("Windows 9.51 GB: four original-baseline peaks and byte-identical MP4s, including the 180-second mark", async () => {
  const [summary, raw, packed] = await Promise.all([".json", "-report.json", "-native.json.gz"].map(read));
  assert.equal(sha(summary), "43720a687187b1884f80ceff5bc31a3cbf65119ffb83f6994e44389c5f47381f");
  const report = JSON.parse(summary), r = JSON.parse(raw);
  const prior = await verifiedFive(), plan = await linuxScalePlan("near10gb");
  assert.deepEqual(r.prior, prior);
  assert.deepEqual(r.plan, plan);
  assert.equal(r.head, "9e3c19e6487ee92d08a0295c1f490a2269b0c138");
  assert.equal(r.run, "50757113410");
  assert.equal(sha(raw), report.archive.rawSha256);
  assert.equal(sha(packed), report.archive.packedSha256);
  assert.equal(sha(packed), r.nativeSha256);
  assert.ok(r.passed && !r.publicAcceptance && r.syntheticOnly && !r.nativeConversion &&
    !r.localFailureOverridden && r.headless && !r.browserServicesDisabled && r.scratchRemoved && r.serverClosed);
  assert.deepEqual(r.failures, []);
  for (const k of ["launcher","library"]) assert.equal(r.browser[k].sha256, prior.browser[k].sha256);
  assert.equal(r.page.sha256, prior.page);
  assert.deepEqual(r.workers, prior.workers);
  const journal = JSON.parse(gunzipSync(packed, { maxOutputLength: 96 * 1048576 }));
  assert.equal(journal.length, 2);
  assert.deepEqual(r.sessions.map(s => s.jobs.length), [3,1]);
  assert.notDeepEqual(r.sessions[0].identity, r.sessions[1].identity);
  assert.deepEqual(report.rows.map(j => j.valid), [1278,1270,1471,1300]);
  assert.deepEqual(report.rows.map(j => j.peakMiB), [152.4609375,161.609375,157.64453125,155.8359375]);
  for (const [i, session] of r.sessions.entries()) {
    assert.ok(session.closed && session.profileRemoved && session.birthCleanup.allObservedBirthsAbsent);
    assert.equal(session.denied, 0);
    assert.equal(session.census.generatedSha256, prior.monitor);
    assert.equal(session.census.intervalMs, 50);
    assert.equal(session.census.sequence, journal[i].length);
    for (const j of session.jobs) {
      const row = report.rows[3*i+j.index];
      assert.equal(j.pageStart, session.jobs[0].pageStart);
      assert.ok(j.completeByteMatch && j.outputRemoved && row.passed && !row.missing);
      checkSave(plan, j);
      checkRetirement(session.workers, j.index);
      const window = checkWindow(journal[i], j, session.blank);
      assert.deepEqual(window, j.memory);
      assert.equal(window.validSamples, row.valid);
      assert.equal(window.incrementalPrivateMiB, row.peakMiB);
      assert.equal(row.cleanupMiB, (j.after.privateBytes-session.loaded.privateBytes)/1048576);
      assert.ok(row.cleanupMiB <= 96);
    }
  }
  const first = r.sessions[0], secondSave = first.jobs[1];
  const start = Date.parse(first.identity.createdAt) + 180000;
  assert.ok(secondSave.start < start && secondSave.end > start + 1000);
  const slice = journal[0].filter(s => Date.parse(s.timestamp) >= start && Date.parse(s.timestamp) < start + 1000);
  assert.equal(slice.length, 20);
  assert.equal((Math.max(...slice.map(s => s.privateBytes))-first.blank.privateBytes)/1048576, 144.86328125);
  const small = JSON.parse(await readFile(new URL("../evidence/" + prior.base + ".json", import.meta.url)));
  assert.deepEqual(compareWindowsSizes(small,report), report.scaling);
  assert.deepEqual(windowsWritingPhases(r), report.writingPhases);
  assert.ok(report.writingPhases.every(p => p.storageCleanup === 0 && p.pageHeap > 0 && p.writerHeap > 0 && p.converterHeap > 0));
});
