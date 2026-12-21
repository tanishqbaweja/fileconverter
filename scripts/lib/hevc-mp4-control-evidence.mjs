import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { checkHevcSlot } from "./check-hevc-mp4.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";

const file = "evidence/2026-12-21T13-48-17-097Z-mkv-hevc-mp4-dual.json";
const pin = "6c3f96db34a5b8cb666670a3e9d53f0969ab5868150de5341db849fb85fc29bf";

async function verified(name, digest) {
  const data = await readFile(new URL("../../" + name, import.meta.url));
  assert.equal(createHash("sha256").update(data).digest("hex"), digest);
  return data;
}

export async function requireHevcControl({ staged, browser, sourcePins }) {
  const r = JSON.parse(await verified(file, pin));
  assert.equal(r.status, "passed-private-hevc-mp4-dual");
  assert.deepEqual(r.staged.build, staged.build);
  assert.equal(r.browser.version, browser.version);
  assert.equal(r.browser.launcher.sha256, browser.launcher.sha256);
  for (const [key, value] of Object.entries(r.sourcePins))
    if (/^(app|workers|lib)\//.test(key)) assert.equal(sourcePins[key], value, key);
  assert.ok(r.headless && r.windowsHide && r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  assert.deepEqual([...r.failures, ...r.forbiddenRequests, ...r.pageErrors], []);
  assert.equal(r.jobs.length, 1);
  const [{ memory, ...j }] = r.jobs;
  assert.ok(j.verified && j.outputRemoved && j.state === "complete");
  checkHevcSlot(j.metrics);
  assert.deepEqual(j.saved.tracks, r.dual.tracks);
  assert.deepEqual(j.clock.map(t => [t.packets, t.skip]), [[288,0],[564,1024],[518,1024]]);
  for (const t of j.clock) assert.ok(t.comparableDts && t.ptsErrorUs <= 1000 && t.dtsErrorUs <= 1000);
  assert.deepEqual(j.timeline.tracks.slice(1).map(t => [t.timeScale, t.edits.map(e => e.mediaTimeTicks)]),
    [[48000, ["1024"]], [44100, ["1024"]]]);
  const samples = JSON.parse(gunzipSync(await verified(r.archive.file, r.archive.sha256), { maxOutputLength: 16*1048576 }));
  assert.ok(r.blank.stable && r.loaded.stable && j.after.stable);
  assert.deepEqual(summarizeProtectedWindow(samples, j, r.blank.privateBytes), memory);
  assert.equal(memory.unavailableSamples, 0);
  assert.ok(j.after.privateBytes - r.loaded.privateBytes <= 96 * 1048576);
  return { file, sha256: pin, outputSha256: j.outputSha256, incrementalPrivateMiB: memory.incrementalPrivateMiB };
}
