import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { samplePhase, requireMpeg4Recovery, assertMpeg4Memory } from "../scripts/lib/check-mkv-mpeg4-original.mjs";

test("replay includes the late peak during cancellation and never guesses the new child role", async () => {
  const { stdout } = await promisify(execFile)(process.execPath, ["scripts/report-mkv-mpeg4-original.mjs", "--check"],
    { windowsHide: true, timeout: 30000 });
  const r = JSON.parse(stdout);
  assert.equal(r.completedSaves, 0);
  assert.deepEqual([r.validSamples, r.missingSamples, r.incrementalMiB], [1452, 0, 365.922]);
  assert.equal(r.processesAtPeak[0].role, "unknown");
  assert.equal(r.processesAtPeak[0].privateMiB, 236.758);
});

test("full video requires the previously authenticated 64 MiB recovery worker, engine and browser", async () => {
  const r = JSON.parse(await readFile(new URL("../evidence/2026-12-20T16-32-09-268Z-mkv-mpeg4-aac-recovery-bframesrd.json", import.meta.url)));
  await requireMpeg4Recovery(r);
  const worker = "workers/conversion.worker.ts";
  await assert.rejects(requireMpeg4Recovery({ ...r, sourcePins: { ...r.sourcePins, [worker]: "mismatch" } }), /conversion.worker.ts/);
  await assert.rejects(requireMpeg4Recovery({ ...r, browser: {} }));
});

test("delayed batches use acquisition time, including both active endpoints", () => {
  const job = { start: 10, end: 30, validationStart: 32, validationEnd: 45 };
  assert.deepEqual([9, 10, 30, 31, 32, 45, 46].map(t => samplePhase(job, t)),
    ["baseline", "conversion", "conversion", "cleanup", "validation", "validation", "cleanup"]);
  assert.equal(samplePhase({ start: 10 }, 31), "conversion");
});

test("no blank, missing or over-limit sample can yield a passing full job", () => {
  const m = { validSamples: 5, unavailableSamples: 0, incrementalPrivateMiB: 250 };
  assertMpeg4Memory(m, true);
  for (const edit of [{ validSamples: 0 }, { unavailableSamples: 1 }, { incrementalPrivateMiB: 250 + 1 / 1048576 }, { incrementalPrivateMiB: null }])
    assert.throws(() => assertMpeg4Memory({ ...m, ...edit }, true));
});
