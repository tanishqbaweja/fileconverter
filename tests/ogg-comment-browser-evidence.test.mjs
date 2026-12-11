import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { readArchivedGitSource } from "./helpers/archived-git-source.mjs";

test("production Ogg source panel shows bounded text/picture declarations without reading picture values", async () => {
  const bytes = await readFile(new URL("../evidence/2026-12-11T23-12-19-240Z-ogg-comment-declarations.json", import.meta.url));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), "abc983de4c456515eb0dd08f11eb000ca6eedde365bb86d3f21e6e135b468e11");
  const r = JSON.parse(bytes);
  assert.equal(r.executedHead, "5bc84326e270fcbbe378632f2753eed892ab5dad");
  for (const file of ["lib/media-source-inspection.ts", "lib/ogg-comment-inspection.ts", "workers/media-source-inspection.worker.ts",
    "app/converter/ConverterApp.tsx", "scripts/check-aiff-id3-disclosure.mjs"])
    readArchivedGitSource(r.executedHead, file, r.sourcePins[file]);
  assert.equal(r.status, "passed-ogg-comment-declarations-in-production-source-inspector");
  assert.equal(r.browser.version, "159.0.8154.58");
  assert.deepEqual(r.cases.map(c => [c.extension, c.codec, c.inspected.inspectedBytes, c.pictureValueExtent]),
    [["ogg", "vorbis", 9681, [455, 747]], ["opus", "opus", 67991, [428, 720]]]);
  for (const c of r.cases) {
    assert.equal(r.sourcePins[c.fixture], c.sha256);
    readArchivedGitSource(r.executedHead, c.fixture, c.sha256);
    assert.ok(c.independentlyVerifiedTitle && c.uiExactWorkerSignalsAndReadCount);
    assert.deepEqual(c.independentlyVerifiedAttachedPng, { width: 64, height: 64 });
    assert.deepEqual(c.inspected.metadataSignals.slice(1), ["Ogg text comments declared (values not shown)", "Ogg picture tag declared (not decoded)"]);
    assert.equal(c.inspected.maximumInspectionBytes, 72123);
    const [from, to] = c.pictureValueExtent;
    assert.ok(c.reads.every(([start, end]) => end <= from || start >= to));
    assert.ok(c.reads.every(([start, end]) => start > 0 || end < c.size));
    assert.equal(c.inspected.inspectedBytes, c.reads.reduce((total, [start, end]) => total + end - start, 0));
  }
  assert.deepEqual(r.failures, []);
  assert.deepEqual(r.network, { requests: 13, forbidden: [] });
  assert.equal(r.browserCleanup.status, "owned-identity-absent");
  assert.ok(r.browserCleanup.noProcessesKilled && r.serverCleanup.ownedRootAbsent && r.ownedRuntimeRemoved);
  for (const flag of ["headed", "conversionExecuted", "publicProfilePromoted", "productionMemoryAcceptance"]) assert.equal(r[flag], false);
});
