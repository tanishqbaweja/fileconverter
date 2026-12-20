import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import test from "node:test";
import { releaseSeries, checkDeliveredEngine, checkedReleaseSave } from "../scripts/lib/mkv-iso-release-evidence.mjs";
import { replay } from "../scripts/lib/mkv-iso-clock-replay.mjs";
import { publicProfilesFor } from "../lib/capability-registry.ts";

const read = file => readFile(new URL("../" + file, import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

test("ordinary selector suggests MOV for compatible trimmed AAC but not the protected HEVC", async () => {
  const raw = await read("evidence/2026-12-20T20-47-34-590Z-mkv-publication-ui.json");
  assert.equal(sha(raw), "316cb31c0cad6464665bc1cf41533e2f399eb3caa50678ea61652da37b4e3130");
  const ui = JSON.parse(raw);
  assert.equal(ui.compatibleDefault, "mkv-to-mov");
  assert.equal(ui.fullDefault, "");
  assert.ok(ui.originalMovBlocked && ui.ownedRuntimeRemoved && ui.birthCleanup.allObservedBirthsAbsent);
  assert.deepEqual(ui.forbiddenRequests, []);
  assert.deepEqual(ui.originalAfter, ui.originalBefore);
  for (const ext of ["mov", "3gp"])
    assert.match(ui.isoTimingWarnings[ext], /Preserve the 21\.333 ms.*edit list/);
});
const refs = [
  ["repeat", "evidence/2026-12-20T20-36-46-944Z-mkv-iso-aac.json",
    "fd9473071c529003b866fe1fab66411e9ecfa6bd4baea4d509056cb0b0e02d08"],
  ["recovery", "evidence/2026-12-20T20-40-08-440Z-mkv-iso-aac.json",
    "8cb3926c8d2c1f81c0a1fda899919f61cb29b0ef42826d0e1f8d7ea1ffcc52f1"],
];

test("both released MKV ISO profiles bind public registry limits to the new stress and recovery records", async () => {
  const rows = await releaseSeries(refs);
  const manifest = JSON.parse(await read("evidence/public-profile-evidence.json"));
  for (const row of rows) {
    const profile = publicProfilesFor("mkv").find(p => p.id === row.profileId);
    assert.equal(profile.maxTestedBytes, 163327853);
    assert.equal(profile.maxTestedBytes, row.source.bytes);
    assert.equal(profile.route, "stream-copy");
    const e = manifest.profiles.find(p => p.profileId === row.profileId);
    assert.deepEqual(e.repeatableEvidence, e.maximumSizeEvidence);
    const record = await read("evidence/" + e.repeatableEvidence.report);
    assert.equal(sha(record), e.repeatableEvidence.reportSha256);
    assert.deepEqual(JSON.parse(record), row);
    assert.equal(row.incrementalPrivateMiB, e.repeatableEvidence.incrementalPrivateMiB);
    assert.ok(row.incrementalPrivateMiB <= 250);
    assert.equal(row.runs.length, 3);
    assert.equal(row.additional.length, 3);
  }
  const { stdout } = await promisify(execFile)(process.execPath,
    ["scripts/report-mkv-iso-clock.mjs", "--release", "--check"], { windowsHide: true, timeout: 30000 });
  assert.equal(JSON.parse(stdout).jobs, 16);
});

test("release evidence rejects payload, trim, input reader, queue and delivery changes", async () => {
  const r = await replay(refs[0][1], refs[0][2]);
  const original = r.jobs[0];
  const check = job => checkedReleaseSave(r.inputs[0], job, original);
  check(original);
  for (const alter of [
    j => { j.validation.streams[1].packetProof.initialSkipSamples = 0; },
    j => { j.validation.streams[0].packetProof.maximumPtsDeltaUs = 83000; },
    j => { j.validation.streams[1].decoded = "wrong"; },
    j => { j.metrics.audioInputTransport.peakInFlight = 2; },
    j => { j.metrics.peakQueuedBytes = 262145; },
    j => { j.metrics.mkvInputLifecycle.released = 0; },
    j => { j.metrics.outputBytes--; },
  ]) {
    const changed = structuredClone(original);
    alter(changed);
    assert.throws(() => check(changed));
  }
  await assert.rejects(checkDeliveredEngine({ ...r, engineRequests: [] }));
  await assert.rejects(checkDeliveredEngine({ ...r, staged: { ...r.staged, hevc: true } }));
});

test("final H.264 asset URLs retain variable decode order, presentation, dual audio and the 5-second start", async () => {
  const r = await replay("evidence/2026-12-20T20-45-24-796Z-mkv-iso-aac.json",
    "05994bdc304dcf4279c0cf15cf5019a343742e0755f6be97ec1573f320063568");
  await checkDeliveredEngine(r);
  assert.equal(r.status, "passed-release-mkv-iso-vfr-timelines");
  assert.equal(r.jobs.length, 6);
  for (const [i, job] of r.jobs.entries()) {
    const { intervals: v, presentation: p, streams, errors } = job.validation;
    assert.deepEqual(errors, []);
    assert.deepEqual([v.packets, v.comparableDts, v.maximumPtsDeltaUs, v.maximumDtsDeltaUs,
      v.maximumIntervalErrorUs], [72, i < 2 ? 72 : 70, 0, 0, 0]);
    assert.ok(p.completeDecodedContentEqual && p.serializedUnknownDurationsAndEditsChecked);
    assert.equal(p.source.start, i >= 4 ? 5 : 0);
    assert.equal(p.source.start, p.output.start);
    assert.ok(Math.abs(p.source.end - p.output.end) <= 0.001);
    assert.deepEqual(streams.slice(1).map(s => s.packetProof.initialSkipSamples), [1024, 1024]);
  }
});
