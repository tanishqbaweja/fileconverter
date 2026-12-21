import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import test from "node:test";
import { linuxScalePlan } from "../scripts/lib/linux-mkv-scale.mjs";
import { checkWindow, checkSave, checkRetirement } from "../scripts/lib/windows-mkv-gates.mjs";

const read = name => readFile(new URL("../" + name, import.meta.url));
const local = JSON.parse(await read("evidence/2026-12-21T07-09-48-251Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.json"));
const [arm] = local.arms;

test("Windows: accept the independently verified first save, reject a truncated or queued write", async () => {
  const p = await linuxScalePlan("5gb");
  const [c] = arm.cases;
  const job = { ...c, outputSha256: c.validation.outputSha256, sourceSha256: local.fixture.sha256 };
  checkSave(p, job);
  for (const mutate of [x => x.outputSha256 = "", x => x.metrics.mkvOutputTransfer.pipeline.completed--,
    x => x.metrics.peakPendingOperations++, x => x.metrics.mkvOutputTransfer.minimumReads.short++]) {
    const copy = structuredClone(job);
    mutate(copy);
    assert.throws(() => checkSave(p, copy));
  }
});

test("Windows: reject the second 368.57 MiB save and a missing native row on the good save", async () => {
  const samples = JSON.parse(gunzipSync(await read(arm.archive.file)));
  const [a, b] = arm.cases.map(j => j.conversionWindow);
  const good = checkWindow(samples, a, arm.blank);
  assert.equal(good.incrementalPrivateMiB, arm.cases[0].memory.incrementalPrivateMiB);
  assert.throws(() => checkWindow(samples, b, arm.blank), /250 MiB/);
  assert.throws(() => checkWindow(samples.filter(row => row !== good.peak), a, arm.blank), /gap/);
  const changed = samples.map(row => row === good.peak ? { ...row, privateBytes: null, processes: null } : row);
  assert.throws(() => checkWindow(changed, a, arm.blank));
});

test("worker retirement requires both independent records in every job", async () => {
  const { workerLifetimes: record } = JSON.parse(await read("evidence/2026-12-21T07-31-46Z-mkv-minimum-series-transfer.json"));
  for (let i = 0; i < 3; i++) checkRetirement(record, i);
  record.targets[7].closed = null;
  assert.throws(() => checkRetirement(record, 2));
});
