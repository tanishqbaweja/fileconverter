import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { traceLateChildren } from "./late-chromium-child.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";
import { verifyScaleSession, verifyFirstScale, checkScaleSave } from "./hevc-mp4-scale-evidence.mjs";
import { scale5, sameScaleSession, verifyPackedInterruption } from "./check-hevc-mp4-scale-series.mjs";

export const rejectedScale = {
  file:"evidence/2026-12-21T14-46-03-363Z-mkv-hevc-mp4-packed-5gb-series.json",
  pin:"670508f6bd636b0c5e72c43d3330ac88abbe747dfb2997acda80a0f40c18d4eb",
};

export async function replayRejectedScale() {
  const {file,pin} = rejectedScale;
  const first = await verifyFirstScale(scale5.file,scale5.pin);
  const r = await verifyScaleSession(file,pin,true), prior = first.report.fullJob;
  sameScaleSession(first.report,r);
  assert.equal(r.packedHevc,"5gb-series");
  assert.equal(r.status,"failed-private-hevc-mp4-packed-5gb-series");
  assert.deepEqual(r.decodeReference,{...scale5,bytes:prior.metrics.outputBytes,sha256:prior.validation.sha256});
  assert.deepEqual(r.jobs.map(j=>j.action),["save","cancel","save"]);
  assert.equal(r.conversions,1);
  assert.equal(r.archive.file,file.replace(".json","-native.json.gz"));
  const bytes = await readFile(new URL("../../"+r.archive.file,import.meta.url));
  assert.equal(createHash("sha256").update(bytes).digest("hex"),r.archive.sha256);
  const samples = JSON.parse(gunzipSync(bytes,{maxOutputLength:192*1048576}));
  assert.ok(samples.length<=30000 && samples.length===r.observer.sequence);
  assert.equal(r.observer.processNameOrSandboxExclusions,false);
  assert.equal(r.observer.memoryFormulaChanged,false);
  assert.ok(r.blank.stable && r.loaded.stable);
  const diagnostics = traceLateChildren(r,samples);
  let end = 0;
  for (const j of r.jobs) {
    assert.ok(j.start>end);
    end = j.end;

    assert.ok(j.workerClosedAt>=j.start && j.outputRemoved && j.storageAfter.usage===0 && j.after.stable);
    assert.equal(j.cleanupAboveIdleMiB,(j.after.privateBytes-r.loaded.privateBytes)/1048576);
    assert.ok(j.cleanupAboveIdleMiB<=96);
    if (j===r.jobs[2]) break;
    const measurement = summarizeProtectedWindow(samples,{start:j.start,end:j.end},r.blank.privateBytes);
    assert.deepEqual(j.memory,measurement);
    assert.ok(!measurement.unavailableSamples && measurement.validSamples);
    if (j.action==="save") {
      checkScaleSave(j,r);
      assert.equal(j.metrics.outputBytes,prior.metrics.outputBytes);
      assert.equal(j.sha256,prior.validation.sha256);
      assert.deepEqual(j.timeline,prior.validation.timeline);
    } else verifyPackedInterruption(j,prior.metrics.outputBytes);
  }
  const job = r.jobs[2], proof = diagnostics.jobs[2];
  assert.equal(job.state,"running");
  assert.ok(job.cleanup.cancellationRequested && job.cleanup.terminalState==="cancelled");
  assert.ok(!job.binding && !job.sha256 && !job.validation && !job.memory);
  assert.match(job.interruption,/Full Chrome tree exceeded 250 MiB/);
  const active = samples.filter(s=>Date.parse(s.timestamp)>=job.start && Date.parse(s.timestamp)<=job.end);
  const delta = s=>(s.privateBytes-r.blank.privateBytes)/1048576;
  assert.equal(proof.unavailable,0);
  const over = active.filter(s=>delta(s)>250);
  assert.ok(over.length>0 && over.length===proof.overLimitSamples);
  assert.deepEqual(job.firstOverLimit,{sequence:over[0].sequence,timestamp:over[0].timestamp,incrementalMiB:delta(over[0])});
  const peak = active.find(s=>s.sequence===proof.peakSequence);
  const child = diagnostics.children.find(p=>p.role==="on_device_model.mojom.OnDeviceModelService");
  assert.equal(child.origin,"bracketed CDP");
  const model = peak.processes.find(p=>p.pid===child.pid && p.creationFileTime===child.creationFileTime);
  assert.ok(model && model.parentPid===r.browserBirth.pid && Date.parse(model.createdAt)>job.start);
  const priorRows = active.filter(s=>Date.parse(s.timestamp)<Date.parse(model.createdAt));
  const rejected = {over:over.length, first:delta(over[0]), peak:delta(peak),
    modelAtPeak:model.privateBytes/1048576, beforeBirth:Math.max(...priorRows.map(delta))};
  assert.equal(rejected.peak,proof.incrementalMiB);
  return {first,report:r,samples,diagnostics,rejected};
}
