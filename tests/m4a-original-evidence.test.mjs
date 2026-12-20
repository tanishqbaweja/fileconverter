import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { promisify } from "node:util";
import { gunzipSync } from "node:zlib";
import { summarizeProtectedWindow } from "../scripts/lib/mkv-protected-repeat-contract.mjs";

const read = file => readFile(new URL("../" + file, import.meta.url));
const sha = data => createHash("sha256").update(data).digest("hex");
async function replay(file, pin) {
  const data = await read(file);
  assert.equal(sha(data), pin);
  const r = JSON.parse(data);
  const archive = await read(r.archive.file);
  assert.equal(sha(archive), r.archive.sha256);
  const samples = JSON.parse(gunzipSync(archive, { maxOutputLength: 16 * 1048576 }));
  assert.deepEqual(r.forbiddenRequests, []);
  assert.ok(r.headless && r.blank.stable && r.loaded.stable);
  return { r, samples };
}

test("two identical MKV sources: stream copy alone loses priming; M4A edits restore both PCM hashes", async () => {
  const old = await replay("evidence/2026-12-20T14-50-35-961Z-m4a-batch.json",
    "db4060fbdb5282c1fdc5911a5a3506c704b39279317c77f63dc308cb40bd5622");
  const fixed = await replay("evidence/2026-12-20T14-55-36-863Z-m4a-batch.json",
    "543a148da77096326e0a0db9ba0678b64f58274ed7b4632c36b3db0f93d3618d");
  assert.match(old.r.failures[0], /lost AAC trim/);
  assert.deepEqual(fixed.r.failures, []);
  assert.deepEqual(old.r.inputs, fixed.r.inputs);
  for (const { r, samples } of [old, fixed]) {
    assert.ok(r.outputsRemoved && r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
    assert.equal(r.outputs.length, 2);
    assert.deepEqual(r.memory, summarizeProtectedWindow(samples, { start: r.start, end: r.end }, r.blank.privateBytes));
    for (const [i, { facts: out }] of r.outputs.entries()) {
      const input = r.inputs[i].facts;
      assert.equal(input.accessUnits, out.accessUnits);
      assert.equal(input.skipSamples, 1024);
      assert.equal(out.skipSamples, r === old.r ? 0 : input.skipSamples);
      assert.equal(input.decoded[1] === "1,a,SHA256=" + out.pcm, r === fixed.r);
    }
  }
  assert.deepEqual(fixed.r.outputs.map(o => o.facts.indexedFragments), [1, 3]);
});

test("slice memory failure and observer overflow remain rejected even after cleanup", async () => {
  const { r, samples } = await replay("evidence/2026-12-20T14-59-06-096Z-m4a-original.json",
    "d34b61ce951ea830152c12e0c5534d317ff6c65a000f932e904638488d3cb5b6");
  assert.match(r.failures[0], /250 MiB/);
  const peak = samples.filter(s => s.privateBytes !== null && Date.parse(s.timestamp) >= r.jobs[0].start)
    .reduce((a, b) => a.privateBytes > b.privateBytes ? a : b);
  assert.equal(peak.privateBytes, peak.processes.reduce((n, p) => n + p.privateBytes, 0));
  assert.equal((peak.privateBytes - r.blank.privateBytes) / 1048576, 269.12109375);
  assert.equal(r.jobs[0].cleanup.terminalState, "cancelled");
  assert.ok(r.ownedRuntimeRemoved && r.jobs[0].outputRemoved);
  const receipt = await read("evidence/2026-12-20-m4a-observer-recovery.json");
  assert.equal(sha(receipt), "7e19dfe616b8d3f9b0511840b6c991b54c3a90148a4c2b5599e045fb0747356d");
  const cleanup = JSON.parse(receipt);
  const overflow = await replay(cleanup.source, cleanup.sha256);
  assert.match(overflow.r.failures[0], /observer queue overflow/);
  assert.ok(overflow.r.jobs[0].validation.passed && overflow.r.jobs[0].outputRemoved);
  assert.ok(cleanup.ownedScratchRemoved && cleanup.census.allObservedBirthsAbsent);
  assert.equal(cleanup.memoryAccepted, false);
  for (const report of [r, overflow.r]) {
    assert.equal(report.status, "failed-m4a-original");
    assert.deepEqual(report.originalBefore, report.originalAfter);
  }
});

test("recompute all eight job windows and check the retained JSON, CSV and HTML offline", async () => {
  const { stdout } = await promisify(execFile)(process.execPath, ["scripts/report-m4a-original.mjs", "--check"],
    { cwd: new URL("../", import.meta.url), windowsHide: true });
  const replayed = JSON.parse(stdout);
  assert.deepEqual([replayed.jobs, replayed.samples], [8, 223]);
});
