import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { verifiedFive } from "../scripts/lib/windows-mkv-five-proof.mjs";
import { compareWindowsSizes, renderWindowsSizes, windowsWritingPhases } from "../scripts/lib/windows-mkv-scaling-summary.mjs";

const prior = await verifiedFive();
const five = JSON.parse(await readFile(new URL("../evidence/" + prior.base + ".json", import.meta.url)));

test("Windows phases bind storage to verified outputs and keep unavailable heaps null", async () => {
  const data = JSON.parse(await readFile(new URL("../evidence/" + prior.base + "-report.json", import.meta.url)));
  const rows = windowsWritingPhases(data);
  assert.equal(rows.length, 4);
  for (const p of rows) {
    assert.ok(p.progressBytes > 0 && p.storageWriting > 0 && p.storageTerminal >= data.plan.outputBytes);
    assert.ok(p.pageHeap > 0 && p.converterHeap > 0 && p.writerHeap > 0);
    assert.equal(p.storageCleanup, 0);
  }
  const first = data.sessions[0].workers.phases;
  first.find(p => p.phase === "1-writing").realms.find(x => x.role === "conversion").available = false;
  assert.equal(windowsWritingPhases(data)[0].converterHeap, null);
  first.find(p => p.phase === "1-cleanup").storage.usage = 200;
  assert.throws(() => windowsWritingPhases(data));
});

test("verified Windows measurements are distinct from the failed local deployment", () => {
  assert.equal(five.publicAcceptance, false);
  assert.equal(five.originalLocalFailureStillApplies, true);
  assert.equal(five.version, "159.0.8154.59");
  assert.deepEqual(five.rows.map(r => r.peakMiB), [157.84375,188.2109375,166.96484375,176.17578125]);
  assert.equal(five.rows.reduce((sum,row) => sum+row.valid, 0), 2438);
  assert.ok(five.launchWindows.every(s => s.lastSampleMs < 180572));
});

test("incomplete larger files have no speed result and retain every observed overage", () => {
  const partial = { version: five.version, passed: false, originalLocalFailureStillApplies: true, rows: [
    { inputBytes: 9507509956, verifiedOutputBytes: null, workerMs: null, valid: 14, missing: 1,
      peakMiB: 281, cleanupMiB: null, passed: false, session: 1, save: 1 },
  ] };
  const result = compareWindowsSizes(five, partial);
  const [a,b] = result.sizes;
  assert.equal(a.medianMs, five.rows[0].workerMs);
  assert.equal(a.freshMs, five.rows[3].workerMs);
  assert.equal(a.highestCleanupMiB, 66.9296875);
  assert.equal(b.peakMiB, 281);
  assert.equal(b.missing, 1);
  for (const key of ["output","medianMs","medianMiBps","highestCleanupMiB","maxRead","maxQueue"])
    assert.equal(b[key], null);
  const html = renderWindowsSizes(result);
  assert.ok(html.includes("281.000") && html.includes("0/1 matched · held"));
  assert.doesNotMatch(html, /undefined|NaN|Infinity/);
  assert.throws(() => compareWindowsSizes(five, { ...partial, passed: true }));
  assert.throws(() => compareWindowsSizes(five, { ...partial, version: "other" }));
});

test("5.35 GB host comparison uses identical payloads, read counts and writer, not identical whole applications", async () => {
  const read = name => readFile(new URL("../evidence/" + name + ".json", import.meta.url));
  const hosted = JSON.parse(await read(prior.base + "-report"));
  const local = JSON.parse(await read("2026-12-21T07-09-48-251Z-mkv-hevc-header-core-production-static-scale-5gb-repeats"));
  const recovery = JSON.parse(await read("2026-12-21T07-27-47-265Z-mkv-transfer-small"));
  const pins = Object.keys(recovery.sourcePins).filter(p => /^(workers|lib|app)\//.test(p));
  assert.equal(pins.length, 16);
  for (const pin of pins) assert.equal(recovery.sourcePins[pin], local.sourcePins[pin]);
  const [a] = local.arms;
  assert.equal(hosted.workers[1].sha256, a.fileWorker.sha256);
  assert.notEqual(hosted.page.sha256, a.productionPageBinding.sha256);
  assert.notEqual(hosted.workers[0].sha256, a.releaseWorker.sha256);
  assert.notEqual(hosted.browser.version, a.browser.version);
  assert.equal(local.fixture.sha256, hosted.plan.sourceSha256);
  const [first] = a.cases;
  assert.equal(first.validation.outputSha256, hosted.plan.outputSha256);
  const saves = [first, ...hosted.sessions.flatMap(s => s.jobs)];
  const counts = saves.map(j => {
    const { packing, pipeline, minimumReads } = j.metrics.mkvOutputTransfer;
    assert.equal(packing.split, 0);
    assert.equal(pipeline.completed, 5401);
    assert.equal(minimumReads.calls, 20401);
    return [pipeline.blockedHandoffs, Number((minimumReads.waitMs/1000).toFixed(3))];
  });
  assert.deepEqual(counts, [[100,74.687],[5400,0.862],[5400,0.836],[5400,0.810],[5400,0.860]]);
});
