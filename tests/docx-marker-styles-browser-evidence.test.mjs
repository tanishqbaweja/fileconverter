import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";

const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const file = "evidence/2026-12-08T00-34-11-104Z-docx-html-qualification.json";
const bytes = await readFile(file), r = JSON.parse(bytes);

test("marker-level formatting survives real private DOCX conversion and adverse recovery", async () => {
  assert.equal(sha(bytes), "02c454e756eb606e1750ddbfd750eb37494c1baca6b62643bef5c04abbdda83d");
  assert.equal(r.status, "passed-private-docx-marker-styles-and-recovery-not-scaling-or-promotion");
  assert.equal(r.headed, false); assert.equal(r.browserServicesDisabled, false); assert.equal(r.nativeConversionUsed, false);
  assert.equal(r.publicPromotion, false); assert.equal(r.nativePickerVerified, false); assert.equal(r.largeFileScalingVerified, false);
  assert.equal(r.tableFixture.semanticCases, 18); assert.equal(r.tableFixture.styledMarkerCases, 13);
  assert.deepEqual(r.cases.map(c => c.kind), ["complete", "complete", "complete", "payload-cancel", "write-error", "complete"]);
  for (const c of r.cases.filter(c => c.kind === "complete")) {
    assert.equal(c.outputBytes, 228164);
    assert.equal(c.validated.sha256, "6806ccf1aa23bfda14b9af94bb487db623ad551a924e3cad57b96fe67599379f");
    assert.equal(c.validated.styledMarkerCases, 13);
    assert.ok(c.validated.allMarkerStylesAndParagraphIsolationVerified && c.validated.allLabelsTextLevelsAndValuesVerified);
    assert.ok(c.validated.nestedHtmlListsAndTablesVerified && c.validated.csp && c.destinationObservation.actualFileHandle);
    assert.ok(c.metrics.maxReadChunkBytes <= 262144 && c.metrics.maxWriteChunkBytes <= 65536 && c.metrics.peakQueuedBytes <= 65536);
    assert.equal(c.metrics.peakPendingOperations, 1); assert.equal(c.metrics.pendingOperations, 0); assert.equal(c.metrics.queuedBytes, 0);
  }
  assert.equal(r.cases[3].armedMetrics.outputBytes, 1310720);
  assert.equal(r.cases[4].message, "The destination rejected a bounded write.");
  for (const c of r.cases.slice(3, 5)) assert.deepEqual(c.leftovers, []);
  assert.deepEqual(r.validatorControls.slice(-3).map(c => [c.name, c.exitCode]), [
    ["wrong-marker-theme", 1], ["lost-marker-strike", 1], ["marker-style-spilled-into-paragraph", 1],
  ]);
  // Historical executed identities; later production changes need fresh qualification.
  assert.equal(r.sourcePins["scripts/lib/docx-numbering-fixtures.py"], "98f2cb7b5ca8de3fc55d940baa72668af18d27386dad37f9ec299fa4e280c687");
  assert.equal(r.sourcePins["workers/docx-numbering.ts"], "0c010bc754c6c24a18e916c6cb6fa4e1d37bf16ec3d4367d3691d893d5b99a6b");
  assert.equal(r.sourcePins["workers/docx-html-conversion.ts"], "b36f23fa835df511c65ca4fce809d08fff87e28429ca9d791d21499a0033ebf1");
});

test("marker-style browser memory replays against the same blank and owned scratch was removed", async () => {
  const archive = await readFile(r.nativeArchive.file); assert.equal(sha(archive), r.nativeArchive.sha256);
  const raw = gunzipSync(archive, { maxOutputLength: 4194304 }); assert.equal(sha(raw), r.nativeArchive.decodedSha256);
  const samples = JSON.parse(raw), m = r.memory;
  assert.equal(samples.length, 823);
  for (const s of samples) if (s.privateBytes !== null) assert.equal(s.privateBytes, s.processes.reduce((n, p) => n + p.privateBytes, 0));
  const active = samples.filter(s => Date.parse(s.timestamp) >= Date.parse(m.windowStart) && Date.parse(s.timestamp) <= Date.parse(m.windowEnd));
  const valid = active.filter(s => s.privateBytes !== null);
  assert.equal(valid.length, 434); assert.equal(active.length, valid.length);
  assert.equal((Math.max(...valid.map(s => s.privateBytes)) - r.blankBaseline.privateBytes) / 1048576, 79.48046875);
  assert.deepEqual(r.forbiddenRequests, []);
  assert.ok(r.ownedRuntimeRemoved && r.serverCleanup.ownedRootAbsent);
  assert.equal(r.browserCleanup.status, "owned-observed-pids-absent");
  assert.deepEqual(r.protectedOriginalBefore, r.protectedOriginalAfter);
});
