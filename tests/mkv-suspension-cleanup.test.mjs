import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { captureMkvCleanupPhases, readMkvSuspensionCleanupReference, suspensionCleanupReference } from "../scripts/lib/mkv-suspension-cleanup.mjs";

test("reads the real exact input/output oracle without inheriting a cleanup pass", () => {
  const bytes = readFileSync(new URL("../" + suspensionCleanupReference.file, import.meta.url));
  const prior = JSON.parse(bytes);
  const { job, candidate: artifacts } = prior.experimentalSuspensionCandidate.actualBuild;
  const pins = { fixture: prior.fixture, job, artifacts };
  const oracle = readMkvSuspensionCleanupReference(bytes, pins);
  assert.equal(oracle.output.outputBytes, 142687663);
  assert.equal(oracle.output.outputSha256, prior.arms[0].cases[0].validation.outputSha256);
  assert.equal(oracle.pageSha256, prior.arms[2].productionPageBinding.sha256);
  assert.throws(() => readMkvSuspensionCleanupReference(bytes, { ...pins, fixture: { ...pins.fixture, bytes: 1 } }));
  assert.throws(() => readMkvSuspensionCleanupReference(bytes, { ...pins, artifacts: {
    ...artifacts, "within-direct.wasm": { ...artifacts["within-direct.wasm"], bytes: 1 },
  } }));
});

test("runs post-gate interventions in order and keeps the original cleanup failure", async () => {
  const mib = 1048576, events = [];
  let time = 25000;
  const row = (m, t = time) => ({ stable: true, privateBytes: m * mib, lastTimestamp: new Date(t).toISOString() });
  const initial = row(400, 24000), loaded = row(280, 15000);
  const later = [400, 380, 230];
  const result = await captureMkvCleanupPhases({ initial, loaded, cutoff: 25000,
    now: () => time,
    async measure() { time += 3000; events.push("measure"); return row(later.shift()); },
    async clearInput() { events.push("clear"); },
    async navigateAway() { events.push("navigate"); },
  });
  assert.deepEqual(events, ["measure", "clear", "measure", "navigate", "measure"]);
  assert.equal(result.initialAboveLoadedIdleMiB, 120);
  assert.equal(result.nativeAcceptanceCutoffUnchanged, 25000);
  assert.deepEqual(result.entries.map(a => a.aboveLoadedIdleMiB), [120, 100, -50]);
  await assert.rejects(captureMkvCleanupPhases({ initial, loaded, cutoff: 23000 }));
});
