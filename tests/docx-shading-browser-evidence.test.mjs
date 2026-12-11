import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { readArchivedGitSource } from "./helpers/archived-git-source.mjs";

const read = name => readFile(new URL(`../${name}`, import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

test("solid DOCX shading passes real browser repeats, physical byte validation, warnings and adverse recovery", async () => {
  const bytes = await read("evidence/2026-12-11T10-43-14-425Z-docx-html-qualification.json"), r = JSON.parse(bytes);
  assert.equal(sha(bytes), "c224a510bf2a1bbaaec4a3e2f03cd20f5c5d31c979e7918c87da1300ca636f63");
  assert.equal(r.executedHead, "30f2a14c427da0ca85d8d473f2a6177d746dd984");
  assert.equal(r.status, "passed-private-docx-shading-and-recovery-not-scaling-or-promotion");
  for (const name of ["workers/docx-html-conversion.ts", "workers/docx-outline.ts", "workers/docx-colors.ts",
    "scripts/qualify-docx-html.mjs", "scripts/lib/docx-color-fixtures.py", "lib/capability-registry.ts"])
    readArchivedGitSource(r.executedHead, name, r.sourcePins[name]);
  const pilotBytes = await read("evidence/2026-12-11T10-39-31-374Z-docx-html-qualification.json");
  const pilot = JSON.parse(pilotBytes);
  assert.equal(sha(pilotBytes), "0e540417540099135065556df739bf9ff994a794c971d70e21278203e53b15fc");
  assert.equal(pilot.status, "failed-not-acceptance");
  assert.match(pilot.failures[0], /Legacy horizontal merges/);
  assert.deepEqual(r.fixture, pilot.fixture);
  assert.deepEqual(r.cases.map(c => c.kind), ["complete", "complete", "complete", "payload-cancel", "write-error", "complete"]);
  for (const c of r.cases.filter(c => c.kind === "complete")) {
    assert.equal(c.outputBytes, 295617);
    assert.deepEqual(c.validated, pilot.cases[0].validated);
    assert.equal(c.validated.shadingSegments, 14);
    assert.equal(c.validated.allRunShadingAndHighlightPrecedenceVerified, true);
    assert.equal(c.metrics.peakPendingOperations, 1);
    assert.ok(c.metrics.maxReadChunkBytes <= 262144 && c.metrics.maxWriteChunkBytes <= 65536 && c.metrics.peakQueuedBytes <= 65536);
    assert.ok(c.warningDisclosure.length <= 8);
    assert.ok(c.warningDisclosure.some(w => w.includes("Legacy horizontal merges")));
    assert.ok(c.warningDisclosure.some(w => w.includes("Highlighting takes precedence") && w.includes("Exact Word font metrics")));
    assert.ok(c.warningDisclosure.some(w => w.includes("run shading was omitted")));
  }
  assert.equal(r.cases[3].armedMetrics.outputBytes, 2424832);
  assert.deepEqual(r.cases[3].leftovers, []);
  assert.match(r.cases[4].message, /destination rejected a bounded write/);
  assert.deepEqual(r.cases[4].leftovers, []);
  assert.equal(r.validatorControls.length, 18);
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
  assert.equal(rows.length, 427);
  for (const row of rows) assert.equal(row.processes.reduce((n, p) => n + p.privateBytes, 0), row.privateBytes);
  assert.equal((Math.max(...rows.map(row => row.privateBytes)) - r.blankBaseline.privateBytes) / 1048576, 89.02734375);
  assert.equal(Math.max(...r.cases.flatMap(c => c.smallRunMemory ? [c.smallRunMemory.cleanupDeltaFromLoadedMiB] : [])), 32.65625);
});
