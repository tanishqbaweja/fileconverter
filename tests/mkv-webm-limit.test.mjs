import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { MKV_WEBM_COPY_ID, MKV_WEBM_COPY_LIMIT, mkvWebmCopyProblem } from "../lib/mkv-webm-limit.ts";
import { publicProfilesFor } from "../lib/capability-registry.ts";
import { replayScale } from "../scripts/lib/webm-scale-evidence.mjs";

test("the public WebM copy limit blocks the original in the picker and worker before any I/O", async () => {
  const bytes = await readFile("evidence/2026-12-20T21-15-48-499Z-mkv-publication-ui.json");
  assert.equal(createHash("sha256").update(bytes).digest("hex"), "1d3256f26915ae3b066f74d967cddefaf636e8b06a0c805a2fbe7a6f609fa2fe");
  const r = JSON.parse(bytes);
  assert.ok(r.publicWorkerReady && r.publicOptionIds.includes(MKV_WEBM_COPY_ID));
  assert.ok(!r.originalOptions.includes(MKV_WEBM_COPY_ID) && r.originalOptions.includes("mkv-to-webm"));
  assert.match(r.webmCatalogue, /input limit 213 MiB/);
  assert.equal(r.webmWorkerRefusal.message, mkvWebmCopyProblem([{ size: r.originalBefore.bytes }]));
  assert.equal(r.webmRestriction, r.webmWorkerRefusal.message);
  for (const key of ["inputBytes", "outputBytes", "peakWasmMemoryBytes", "peakPendingOperations"])
    assert.equal(r.webmWorkerRefusal.metrics[key], 0);
  assert.deepEqual(r.originalAfter, r.originalBefore);
  assert.deepEqual([...r.failures, ...r.forbiddenRequests, ...r.pageErrors], []);
  assert.ok(r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
});

test("MKV to WebM copy enforces its existing maximum per input, never the batch sum or MP4 limit", async () => {
  const ledger = JSON.parse(await readFile("evidence/public-profile-evidence.json", "utf8"));
  const entry = ledger.profiles.find(p => p.profileId === MKV_WEBM_COPY_ID);
  assert.equal(entry.maxTestedBytes, MKV_WEBM_COPY_LIMIT);
  assert.equal(MKV_WEBM_COPY_LIMIT, 222942211);
  const edge = { size: entry.maxTestedBytes }, over = { size: entry.maxTestedBytes + 1 };
  assert.equal(mkvWebmCopyProblem([edge, edge]), null);
  assert.match(mkvWebmCopyProblem([edge, over, edge]), /^File 2: WebM stream copy.*222,942,211 bytes.*250 MiB/);
  for (const size of [2958573265, 5376999627, NaN, 0, -1, 2.5]) assert.ok(mkvWebmCopyProblem([{ size }]));
  const copy = publicProfilesFor("mkv").find(p => p.id === MKV_WEBM_COPY_ID);
  assert.match(copy.fidelityLimitations.join(" "), /5\.38 GB.*250 MiB/);
  const mp4 = publicProfilesFor("mp4").find(p => p.id === "mp4-to-webm-av1");
  assert.equal(mp4.maxTestedBytes, 170433726);
  assert.deepEqual(mp4.fidelityLimitations, []);
});

test("the VP8/Opus 5.38 GB cutoff includes the creation-matched model process and is not counted as a save", async () => {
  const row = await replayScale(["evidence/2026-12-20T21-02-46-104Z-webm-scale-5gb.json","0770fdb9ab034022528943dbd23dfe2adfe679279bff4ee107711fecbc50b4c2"]);
  assert.equal(row.complete, false);
  assert.deepEqual([row.sourceBytes, row.outputBytes, row.completedMBps], [5376999627, null, null]);
  assert.deepEqual([row.serviceAtCutoffMiB, row.peakPrivateMiB, row.servicePeakMiB],
    [135.09765625, 265.31640625, 271.96875]);
  assert.deepEqual([row.valid, row.missing, row.sessionMissing], [1303, 0, 1]);
});
