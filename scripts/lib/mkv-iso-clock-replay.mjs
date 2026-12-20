import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";

const read = file => readFile(new URL("../../" + file, import.meta.url));
const sha = data => createHash("sha256").update(data).digest("hex");

export async function replay(file, pin, inspect = null) {
  const bytes = await read(file);
  assert.equal(sha(bytes), pin);
  const report = JSON.parse(bytes);
  const raw = await read(report.archive.file);
  assert.equal(sha(raw), report.archive.sha256);
  const samples = JSON.parse(gunzipSync(raw, { maxOutputLength: 16 * 1048576 }));
  assert.ok(report.blank.stable && report.loaded.stable && report.headless && report.windowsHide);
  assert.ok(report.birthCleanup.allObservedBirthsAbsent && report.ownedRuntimeRemoved);
  assert.deepEqual(report.forbiddenRequests, []);
  for (const j of report.jobs) {
    assert.ok(j.outputRemoved);
    assert.deepEqual(summarizeProtectedWindow(samples, { start: j.start, end: j.end }, report.blank.privateBytes), j.memory);
    assert.equal(j.memory.unavailableSamples, 0);
    assert.equal(j.cleanupAboveIdleMiB, (j.after.privateBytes - report.loaded.privateBytes) / 1048576);
    assert.ok(j.cleanupAboveIdleMiB <= 96);
  }
  if (inspect) inspect(report, samples);
  return report;
}
