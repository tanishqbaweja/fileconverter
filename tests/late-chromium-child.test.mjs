import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import test from "node:test";
import { promisify } from "node:util";
import { traceLateChildren, replayLateChildren } from "../scripts/lib/late-chromium-child.mjs";

const MiB = 1048576, stamp = t => new Date(1797796800000 + t).toISOString().replace("Z", "0000Z");
const p = (pid, parentPid, t, bytes) => ({ pid, parentPid, createdAt: stamp(t),
  creationFileTime: String(134433000000000000n + BigInt(t) * 10000n), privateBytes: bytes * MiB });
const root = p(1, 10, 0, 250), sample = (seq, time, ...processes) => ({
  sequence: seq, timestamp: stamp(time), privateBytes: processes.reduce((sum, s) => sum + s.privateBytes, 0), processes,
});
const blank = sample(1, 100, root), at = t => Date.parse(stamp(t));
const session = { identity: root, blank: { stable: true, privateBytes: 250 * MiB, lastTimestamp: blank.timestamp },
  jobs: [{ start: at(200), end: at(400) }] };

test("whole-tree job peak is independent of post-job peaks; gaps are unavailable, never zero", () => {
  const samples = [blank, sample(2, 225, root, p(7, 1, 210, 72)),
    { sequence: 3, timestamp: stamp(300), processes: null, privateBytes: null },
    sample(4, 350, root, p(7, 1, 210, 154), p(98, 7, 220, 100)),
    sample(5, 500, root, p(7, 1, 490, 266))];
  const before = structuredClone(samples);
  const r = traceLateChildren(session, samples);
  assert.deepEqual(samples, before);
  assert.equal(r.peakAfterBlankMiB, 266);
  assert.equal(r.jobs[0].incrementalMiB, 254);
  assert.equal(r.jobs[0].overLimitSamples, 1);
  assert.equal(r.jobs[0].unavailable, 1);
  assert.deepEqual(r.children.map(c => [c.pid, c.role, c.peak.job]), [[7, null, 1], [7, null, null]]);
  assert.throws(() => traceLateChildren(session, [blank, { ...samples[1], privateBytes: 1 }]));
  assert.throws(() => traceLateChildren(session, [blank, samples[2]]));
});

test("same Chrome 159 library: between-job service ≠ active service ≠ unclassified MOV child", async () => {
  const [first, fresh] = await replayLateChildren("evidence/2026-12-20T13-58-53-240Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.json",
    "0c5b0a9fcb9e8c3655202926aa7b64edf63d3aa70cb3d6eb93e106218ca09f1e");
  const [long] = await replayLateChildren("evidence/2026-12-20T14-09-16-945Z-mkv-pipeline-scale-near10gb-repeats.json",
    "798c685d4080dcbe2f36164d1dc49372f756f4dec87d0163d9a78a9178fd5d26");
  const [mov] = await replayLateChildren("evidence/2026-12-20T20-02-25-088Z-mkv-hevc-mov-repeats.json",
    "75a371f986e7550c36596d62b0cadd76c6ed3972b63fcc460e8185b5ee354767");
  assert.equal(new Set([first, fresh, long, mov].map(s => s.librarySha256)).size, 1);
  assert.ok(first.jobs.every(j => j.incrementalMiB <= 250));
  assert.equal(first.peakAfterBlankMiB, 347.00390625);
  assert.equal(first.children[0].peak.job, null);
  assert.equal(first.children[0].activePeak, null);
  assert.equal(first.children[0].role, "on_device_model.mojom.OnDeviceModelService");
  assert.equal(long.children[0].role, first.children[0].role);
  assert.equal(long.children[0].origin, "bracketed CDP");
  assert.equal(long.children[0].peak.processMiB, 265.18359375);
  assert.equal(long.children[0].peak.job, 2);
  assert.equal(long.children[0].peak.treeAboveBlankMiB, 382.53515625);
  assert.deepEqual(fresh.children, []);
  assert.equal(mov.children[0].role, null);
  assert.equal(mov.children[0].activePeak.processMiB, 132.08203125);
  assert.equal(mov.jobs[2].overLimitSamples, 9);
});

test("the installed Chrome 159 blank control crossed the budget with no converter or media", async () => {
  const file = "evidence/2026-12-20T20-14-52-961Z-normal-blank-large-child.json";
  const raw = JSON.parse(await readFile(new URL("../" + file, import.meta.url)));
  const [s] = await replayLateChildren(file, "16b8aac2fe108b7e193c3015eb54b91a4fb3371f11814b753004125d52fccc9b");
  assert.deepEqual([raw.converterLoaded, raw.inputsSelected, raw.conversionsPerformed, raw.featuresDisabled,
    raw.baselineReplaced, raw.publicAcceptance], [false, 0, 0, false, false, false]);
  assert.ok(raw.actualObservationMs >= 240000 && raw.runtimeRemoved && raw.birthCleanup.allObservedBirthsAbsent);
  assert.ok(raw.detached && raw.launch.includes("about:blank"));
  assert.ok(raw.launch.every(flag => !flag.startsWith("--disable-")));
  assert.deepEqual(raw.failures, []);
  assert.equal(raw.burstRoleWitness.limits.minimumBytes, 64 * MiB);
  assert.equal(s.peakAfterBlankMiB, 258.30078125);
  assert.equal(s.peakAfterBlankMiB, raw.memory.incrementalOverEarlyBlankMiB);
  assert.deepEqual([s.valid, s.missing, s.jobs.length], [2191, 6, 0]);
  const [c] = s.children;
  assert.equal(c.origin, "bracketed CDP");
  assert.equal(c.role, "on_device_model.mojom.OnDeviceModelService");
  assert.deepEqual([c.ageAtBirthMs, c.peak.processMiB, c.peak.sequence], [180469, 283.015625, raw.memory.peak.sequence]);
  assert.equal(c.activePeak, null);
  const { stdout } = await promisify(execFile)(process.execPath, ["scripts/report-late-chromium-child.mjs", "--check"],
    { timeout: 30000, windowsHide: true });
  assert.equal(JSON.parse(stdout).sessions, 9);
});
