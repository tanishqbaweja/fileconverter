import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { sha } from "../scripts/lib/public-stress-measurements.mjs";
import { receipts, render, reportFor, stem } from "../scripts/report-mobile-m4v.mjs";

test("release receipts reproduce the stress summary and graph from full-tree samples", async () => {
  const report = await reportFor(receipts);
  for (const [extension, text] of Object.entries(render(report)))
    assert.equal(await readFile(new URL("../evidence/" + stem + "." + extension, import.meta.url), "utf8"), text);
  assert.equal(report.runs.length, 3);
  assert.equal(report.additional.filter(row => row.state === "complete").length, 3);
});

async function receipt(stem, hash) {
  const data = await readFile(new URL("../evidence/" + stem + ".json", import.meta.url));
  assert.equal(sha(data), hash);
  const report = JSON.parse(data);
  assert.ok(report.ownedRuntimeRemoved && report.birthCleanup.allObservedBirthsAbsent);
  assert.ok(report.jobs.every(j => j.outputRemoved));
  assert.deepEqual(report.forbiddenRequests, []);
  return report;
}

test("the direct 3GP control caught missing configuration; raw video then matches across three ISO inputs", async () => {
  const before = await receipt("2026-12-21T09-26-18-412Z-3gp-m4v-control",
    "5cb61e6618290ea6549ff25d7b24a8d8e9fd869cf26b62eeae2151290c7e9773");
  const after = await receipt("2026-12-21T09-30-25-412Z-3gp-m4v-control",
    "25f61594e14cbfd4bd0738f6b22c1b0cbf47362d2389d1f8e6c6a9c18bf32464");
  assert.match(before.failures[0], /decoder configuration/);
  assert.equal(before.jobs[0].validation.sha256, before.source.packets);
  assert.equal(before.source.sha256, after.sources[0].sha256);
  assert.deepEqual(after.failures, []);
  assert.deepEqual(after.jobs.map(j => j.profileId), ["3gp-to-m4v", "mp4-to-m4v", "mov-to-m4v"]);
  for (const [i, job] of after.jobs.entries()) {
    assert.equal(job.metrics.outputBytes, before.jobs[0].metrics.outputBytes + 30);
    assert.equal(job.validation.frames, after.sources[i].frames);
    assert.equal(job.validation.packets, after.sources[i].packets);
    assert.equal(job.validation.header, after.sources[i].header);
    assert.equal(job.validation.sha256, after.jobs[0].validation.sha256);
    assert.match(job.plan, /EXCLUDE[\s\S]*AAC/);
  }
});

test("matched input, output and validators: reusable read and grouped write recover memory and improve both paired saves", async () => {
  const before = await receipt("2026-12-21T09-32-31-828Z-3gp-m4v-repeat",
    "707eee7dffe4a9a9e84ba79e921151f6453154185681039c8122eb8485e3266b");
  const after = await receipt("2026-12-21T09-37-03-496Z-3gp-m4v-repeat",
    "9920908277fa68ba3089e766a03d96dca38d3ab69517e62f90647d46812b23fb");
  assert.deepEqual(after.sources, before.sources);
  assert.equal(after.browser.version, before.browser.version);
  assert.match(before.failures[0], /cleanupAboveIdleMiB/);
  assert.ok(before.jobs[1].cleanupAboveIdleMiB > 96);
  assert.deepEqual(after.failures, []);
  assert.equal(after.jobs.length, 3);
  for (const [index, job] of before.jobs.entries()) {
    const now = after.jobs[index];
    assert.deepEqual(now.validation, job.validation);
    assert.ok(now.metrics.elapsedMs < job.metrics.elapsedMs);
    assert.ok(now.end - now.start < job.end - job.start);
    assert.ok(now.memory.incrementalPrivateMiB < job.memory.incrementalPrivateMiB);
  }
});
