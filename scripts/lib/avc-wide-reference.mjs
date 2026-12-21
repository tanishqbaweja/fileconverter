import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { scaleProof } from "../report-mkv-avc-scale.mjs";

const startup = {
  file:"evidence/2026-12-21T16-04-44-915Z-mkv-avc-mp4.json",
  pin:"e5a9184eba8b32bff21dd707287d9a5ca77ee0ca640160bdf14d821385ba24b2",
};
const large = {
  file:"evidence/2026-12-21T11-05-38-048Z-mkv-avc-mp4.json",
  pin:"22924ba7afdabc08584547524cc82fb46c72e3ac19261df231417d33c9a6f2cf",
};
const read = async ref => {
  const bytes = await readFile(new URL("../../"+ref.file,import.meta.url));
  assert.equal(createHash("sha256").update(bytes).digest("hex"),ref.pin);
  return JSON.parse(bytes);
};

// The failed repeat is deliberately NOT evidence of memory acceptance.
// Its first independently decoded output is an exact content reference.
export async function wideReference() {
  const proof = await scaleProof(large.file,large.pin);
  assert.equal(proof.passed,false);
  assert.deepEqual(proof.rows.map(r=>r.verified),[true,false]);
  assert.equal(proof.sha256,"91893be1bef895ec3e6023a2b0fcd1fa1a0d229e04d80481ab41b03f6baa790b");
  assert.equal(proof.outputSha256,"8f757484ba2467b5d0c539832ede351e859c504e0cfca925dbc99717edd8fb7e");
  const control = await read(startup), previous = await read(large);
  assert.equal(control.status,"passed-mkv-avc-probe-wide-control");
  assert.deepEqual(control.staged.build,previous.staged.build);
  assert.deepEqual(control.browser,previous.browser);
  const job = control.jobs[0];
  assert.equal(job.validation.sha256,"c148c721fc16a2945edd0f1f39914110544f472496c67fbe4d93c04c7583d312");
  assert.deepEqual(job.validation.errors,[]);
  assert.ok(job.memory.incrementalPrivateMiB<=250 && !job.memory.unavailableSamples &&
    job.outputRemoved && control.ownedRuntimeRemoved && control.birthCleanup.allObservedBirthsAbsent);
  assert.ok(!previous.jobs[0].metrics.mkvOutputTransfer && job.metrics.mkvOutputTransfer.avcSlot.released);
  return {control,previous,reference:{startup,large,source:proof.sha256,output:proof.outputSha256}};
}

export function checkWideSource(r,{control,previous,reference}) {
  assert.equal(r.probeTrial,r.wideRecovery ? "wide-recovery" : "wide-series");
  assert.equal(Number(r.inputs[0].facts.format.size),5388722601);
  assert.deepEqual(r.inputs,previous.inputs);
  assert.deepEqual(r.browser,control.browser);
  assert.deepEqual(r.staged,control.staged);
  for (const [key,pin] of Object.entries(control.sourcePins))
    if (!key.startsWith("scripts/") || ["scripts/lib/windows-census-monitor.mjs",
      "scripts/lib/mkv-avc-scale.mjs","scripts/lib/stage-avc-probe.mjs","scripts/lib/stage-mkv-iso-clock.mjs",
      "scripts/lib/opfs-output-validation-backing.mjs"].includes(key)) assert.equal(r.sourcePins[key],pin,key);
  return reference;
}

export async function requireWideSeries(r) {
  const ref={file:"evidence/2026-12-21T16-08-46-352Z-mkv-avc-mp4.json",pin:"4e08fdca58cd8852859306f5af8da6a2aeb4fb5f35b9ba7edef34f06948e34e0"};
  assert.deepEqual(r.wideRecovery,ref);
  const series=await read(ref);
  assert.equal(series.status,"passed-mkv-avc-probe-wide-series");
  for (const key of ["staged","wideReference","browser","inputs"]) assert.deepEqual(r[key],series[key],key);
  assert.notEqual(r.runtime,series.runtime);
  if (r.browserBirth) assert.notEqual(r.browserBirth.createdAt,series.browserBirth.createdAt);
  for (const [file,hash] of Object.entries(series.sourcePins)) {
    if (["scripts/check-mkv-publication-hold.mjs","scripts/lib/avc-wide-reference.mjs",
      "scripts/lib/check-mkv-iso-aac.mjs"].includes(file)) continue;
    assert.equal(r.sourcePins[file],hash,file);
  }
}
