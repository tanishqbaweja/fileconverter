import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { readArchivedGitSource } from "./helpers/archived-git-source.mjs";

const read = name => readFile(new URL(`../evidence/${name}`, import.meta.url));
const sha = value => createHash("sha256").update(value).digest("hex");

test("MP3 and ADTS source panels match independently checked ID3 boundaries and skip every tag payload", async () => {
  const stopped = await read("2026-12-11T19-00-49-880Z-leading-audio-id3-declarations.json");
  assert.equal(sha(stopped), "08781a6b92fdb5fbe839a344823b35073eb5238f7fee59201f9c5481f4d7617b");
  const early = JSON.parse(stopped);
  assert.equal(early.status, "failed-not-acceptance");
  assert.deepEqual(early.cases, []);
  assert.deepEqual(early.network, { requests: 0, forbidden: [] });
  assert.ok(early.ownedRuntimeRemoved && early.browserCleanup === undefined);
  assert.match(early.failures[0], /at inspectMp3/);
  const completed = await read("2026-12-11T19-01-42-041Z-leading-audio-id3-declarations.json");
  assert.equal(sha(completed), "6fc9caa3869723db703057a672e90a496086add8ffb7a2deb0dd63cbad84049f");
  const r = JSON.parse(completed);
  assert.equal(r.executedHead, "c41789c186df2fc283156bdceed65cd8130793fc");
  assert.equal(r.status, "passed-leading-audio-id3-declarations-in-production-source-inspector");
  assert.equal(early.sourcePins["lib/media-source-inspection.ts"], r.sourcePins["lib/media-source-inspection.ts"]);
  for (const name of ["lib/media-source-inspection.ts", "workers/media-source-inspection.worker.ts", "app/converter/ConverterApp.tsx", "scripts/check-aiff-id3-disclosure.mjs"])
    readArchivedGitSource(r.executedHead, name, r.sourcePins[name]);
  assert.deepEqual(r.cases.map(c => [c.extension, c.version, c.inspected.inspectedBytes, c.inspected.maximumInspectionBytes]),
    [["mp3", 3, 4284, 4874], ["mp3", 4, 4284, 4874], ["aac", 4, 274, 874]]);
  for (const c of r.cases) {
    assert.ok(c.independentlyVerifiedTitle && c.uiExactWorkerSignalsAndReadCount);
    const art = c.extension === "mp3";
    assert.equal(c.attachedPngPresent, art);
    assert.equal(c.id3.frames.some(f => f.id === "APIC" && f.length === 84047), art);
    assert.deepEqual(c.inspected.metadataSignals, [`ID3v2.${c.version} tag`, "ID3 text frames (values not read)",
      ...(art ? ["ID3 artwork frame (not decoded)", "Info frame index"] : [])]);
    assert.ok(c.reads.some(([start]) => start === c.id3.audioAt));
    assert.ok(c.reads.filter(([start]) => start < c.id3.audioAt).every(([start, end]) => end - start === 10));
    assert.ok(c.reads.every(([start, end]) => c.id3.frames.every(f => end <= f.start || start >= f.start + f.length)));
    assert.equal(c.inspected.inspectedBytes, c.reads.reduce((n, [start, end]) => n + end - start, 0));
  }
  assert.deepEqual(r.network, { requests: 14, forbidden: [] });
  assert.equal(r.browserCleanup.status, "owned-identity-absent");
  assert.ok(r.serverCleanup.ownedRootAbsent && r.ownedRuntimeRemoved);
  for (const flag of ["headed", "conversionExecuted", "publicProfilePromoted", "productionMemoryAcceptance"]) assert.equal(r[flag], false);
});
