import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { inspectIvf } from "../scripts/lib/check-mp4-ivf.mjs";
import { sha } from "../scripts/lib/public-stress-measurements.mjs";
import { reportForIvf, renderIvf, stems, verifyVideo } from "../scripts/report-mp4-ivf.mjs";
import { MP4_IVF_LIMITS } from "../lib/mp4-ivf.ts";

test("both codec limits have reproducible stress reports, native memory samples and graphs", async () => {
  const reports = await reportForIvf();
  assert.deepEqual(reports.map(r => r.source.codec), ["vp9","av1"]);
  for (const report of reports) {
    const codec = report.source.codec;
    assert.equal(report.source.bytes, MP4_IVF_LIMITS[codec.toUpperCase()]);
    assert.equal([...report.runs,...report.additional].filter(r=>r.state==="complete").length, 6);
    for (const [suffix, body] of Object.entries(renderIvf(report)))
      assert.equal(await readFile("evidence/"+stems[codec]+"."+suffix,"utf8"), body);
  }
});

test("public picker limits the route to AV1 and VP9, saves match the pre-release control", async () => {
  const raw = await readFile("evidence/2026-12-21T15-39-09-241Z-mp4-ivf-picker.json");
  assert.equal(sha(raw), "b8847fae498766ed661611237e91892c4daa3701cda4caafb507ea62c7f35d5c");
  const r = JSON.parse(raw);
  const control = JSON.parse(await readFile("evidence/2026-12-21T15-15-21-287Z-mp4-ivf-control.json"));
  assert.equal(r.status,"passed-mp4-ivf-picker");
  assert.deepEqual([r.failures,r.forbiddenRequests,r.pageErrors],[[],[],[]]);
  assert.ok(r.headless && r.windowsHide && r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  assert.equal(sha(await readFile(r.archive.file)), r.archive.sha256);
  assert.deepEqual(r.publicPicker.map(p=>[p.codec,p.offered]), [["vp9",true],["av1",true],["h264",false]]);
  assert.ok(r.blockedH264);
  assert.equal(r.jobs.length,2);
  for (const [i, job] of r.jobs.entries()) {
    assert.equal(r.sources[i].sha256,control.sources[i].sha256);
    verifyVideo(r.sources[i],job);
    assert.equal(job.validation.sha256,control.jobs[i].validation.sha256);
    assert.ok(job.outputRemoved && job.memory.incrementalPrivateMiB<=250 && job.cleanupAboveIdleMiB<=96);
    for (const field of ["packets","frames"]) {
      const copy=structuredClone(job);
      copy.validation[field]="0".repeat(64);
      assert.throws(()=>verifyVideo(r.sources[i],copy));
    }
  }
});

test("IVF validation rejects invalid clocks, frame boundaries, timestamps and trailing data", async () => {
  const source={codec:"vp9", seconds:1/24, probe:{streams:[{width:640,height:360}]}};
  const input=Buffer.alloc(45);
  input.write("DKIF",0); input.writeUInt16LE(32,6); input.write("VP90",8);
  input.writeUInt16LE(640,12); input.writeUInt16LE(360,14);
  input.writeUInt32LE(24,16); input.writeUInt32LE(1,20);
  input.writeUInt32LE(1,24); input.writeUInt32LE(1,32);
  const validate = bytes => inspectIvf({read(buffer,offset,n,pos) {
    return {bytesRead:bytes.copy(buffer,offset,pos,pos+n)};
  }},source,bytes.length);
  assert.equal((await validate(input)).payloadBytes,1);
  for (const [pos,value] of [[0,0],[8,0],[16,25],[20,0],[24,2],[32,0],[32,0xffffffff],[36,1]]) {
    const bad=Buffer.from(input); bad.writeUInt32LE(value,pos);
    await assert.rejects(validate(bad));
  }
  await assert.rejects(validate(input.subarray(0,44)));
  await assert.rejects(validate(Buffer.concat([input,Buffer.alloc(1)])));
});
