import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { readArchivedGitSource } from "./helpers/archived-git-source.mjs";

const read = name => readFile(new URL(`../${name}`, import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

test("DOCX paragraph backgrounds preserve exact block and run scope in physical browser saves", async () => {
  const bytes = await read("evidence/2026-12-11T10-52-35-127Z-docx-html-qualification.json"), r = JSON.parse(bytes);
  assert.equal(sha(bytes), "745cd4e7f3a853a8bad98a49b97a6a596791f53aded443194e60e4ae6c8a9a95");
  assert.equal(r.executedHead, "54488a82ce991d57697fe69a5bd5430d23d0ee99");
  assert.equal(r.status, "passed-private-docx-paragraph-shading-and-recovery-not-scaling-or-promotion");
  for (const name of ["workers/docx-html-conversion.ts", "workers/docx-outline.ts", "workers/docx-colors.ts", "scripts/qualify-docx-html.mjs",
    "scripts/lib/docx-color-fixtures.py", "scripts/lib/docx-color-oracle-controls.mjs"])
    readArchivedGitSource(r.executedHead, name, r.sourcePins[name]);
  const aborted = await read("evidence/2026-12-11T10-50-42-120Z-docx-html-qualification.json");
  assert.equal(sha(aborted), "54cc920d456700b6a34a60d4aedd173cebb8040db4b8289a87ce4f79028b5e9b");
  const pilot = JSON.parse(aborted);
  assert.deepEqual(pilot.cases, []);
  assert.equal(pilot.status, "failed-not-acceptance");
  assert.equal(pilot.browserCleanup, undefined);
  assert.match(pilot.failures[0], /Missing independent validator mutation anchor/);
  const stoppedSamples = await read(pilot.nativeArchive.file);
  assert.equal(sha(stoppedSamples), pilot.nativeArchive.sha256);
  assert.deepEqual(JSON.parse(gunzipSync(stoppedSamples, { maxOutputLength: 128 })), []);
  assert.deepEqual(r.cases.map(c => c.kind), ["complete", "complete", "complete", "payload-cancel", "write-error", "complete"]);
  for (const c of r.cases.filter(c => c.kind === "complete")) {
    assert.equal(c.outputBytes, 295896);
    assert.equal(c.validated.sha256, "e8419b0ac20ebdd20f6b8035be97e77810c83d9e5c6d24517197b8ae2887bd71");
    assert.equal(c.validated.shadingSegments, 14);
    assert.equal(c.validated.paragraphShadingCases, 6);
    assert.ok(c.validated.paragraphAndRunShadingScopesVerified && c.validated.allParagraphAlignmentAndStructureVerified);
    assert.equal(c.warningDisclosure.length, 8);
    assert.ok(c.warningDisclosure.some(w => w.includes("Legacy horizontal merges")));
    assert.ok(c.warningDisclosure.some(w => w.includes("exact Word paragraph extents")));
    assert.ok(c.metrics.maxReadChunkBytes <= 262144 && c.metrics.maxWriteChunkBytes <= 65536);
    assert.equal(c.metrics.peakPendingOperations, 1);
  }
  assert.equal(r.cases[3].armedMetrics.outputBytes, 2031616);
  assert.deepEqual(r.cases[3].leftovers, []);
  assert.match(r.cases[4].message, /destination rejected a bounded write/);
  assert.deepEqual(r.cases[4].leftovers, []);
  assert.equal(r.validatorControls.length, 28);
  assert.ok(r.validatorControls.every(c => c.exitCode === (c.expectedAccepted ? 0 : 1)));
  assert.deepEqual(r.forbiddenRequests, []);
  assert.equal(r.browserCleanup.status, "owned-observed-pids-absent");
  assert.equal(r.browserCleanup.rootIdentityMatched, true);
  assert.ok(r.ownedRuntimeRemoved && r.serverCleanup.ownedRootAbsent);
  assert.deepEqual(r.protectedOriginalAfter, r.protectedOriginalBefore);
  assert.equal(r.publicPromotion, false);
  assert.equal(r.nativePickerVerified, false);
  const packed = await read(r.nativeArchive.file);
  assert.equal(sha(packed), r.nativeArchive.sha256);
  const raw = gunzipSync(packed, { maxOutputLength: 8 * 1048576 });
  assert.equal(sha(raw), r.nativeArchive.decodedSha256);
  const rows = JSON.parse(raw).filter(s => Date.parse(s.timestamp) >= Date.parse(r.memory.windowStart) &&
    Date.parse(s.timestamp) <= Date.parse(r.memory.windowEnd));
  assert.equal(rows.length, 424);
  for (const row of rows) assert.equal(row.processes.reduce((n, p) => n + p.privateBytes, 0), row.privateBytes);
  assert.equal((Math.max(...rows.map(row => row.privateBytes)) - r.blankBaseline.privateBytes) / 1048576, 86.9375);
  assert.equal(Math.max(...r.cases.flatMap(c => c.smallRunMemory ? [c.smallRunMemory.cleanupDeltaFromLoadedMiB] : [])), 38.8046875);
});
