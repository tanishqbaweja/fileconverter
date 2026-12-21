// Same Chrome, Wasm, file, input reader and validation policy. Two
// opposite orders to expose first-save/cache effects; no arbitrary retries.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { checkHevcIsoSeries } from "./check-hevc-mov-repeats.mjs";
import { mp4Original, verifyHevcMp4Original } from "./hevc-mp4-original-evidence.mjs";
import { checkHevcSlot } from "./check-hevc-mp4.mjs";
import { packedHevcQuery } from "./stage-hevc-mp4.mjs";
import { replayPackedMp4Series } from "./replay-hevc-mov-series.mjs";
import { bindProtectedMkvOutputValidationBacking } from "./opfs-output-validation-backing.mjs";

export const bankQuery = "/?test=1&directory=1&mkv-direct=hevc-mp4-banked";
const serial = {writer:"serial",query:packedHevcQuery}, banked = {writer:"banked",query:bankQuery};
export const writerPair = [serial,banked,banked,serial];
const priorSeries = { file:"evidence/2026-12-21T14-21-41-734Z-mkv-hevc-mp4-packed-repeats.json",
  pin:"87ecbf3fa571b7c25d7f4b376393d298bf058dc068fd2df29018ac285dfa87b8" };

export async function writerPairBaseline(report) {
  const {report:r} = await replayPackedMp4Series(priorSeries.file,priorSeries.pin,false);
  assert.deepEqual(report.originalBefore,r.originalBefore);
  assert.deepEqual(report.staged.build,r.staged.build);
  assert.deepEqual(report.browser,r.browser);
  const dest = "workers/random-access-destination.ts";
  const source = await readFile(dest,"utf8");
  const sha = s=>createHash("sha256").update(s).digest("hex");
  assert.equal(sha(source),report.sourcePins[dest]);
  assert.equal(sha(source
    .replace("Private MKV: one slot. A banked writer exposes only the half not being written.",
      "Private MKV only: one local or transferable slot; unavailable until the write settles.")
    .replace("mkvSlot?(bank?: 0 | 1)","mkvSlot?()")),r.sourcePins[dest]);
  for (const name of ["workers/mkv-minimum-read.ts",
    "workers/mkv-input-reader-lifecycle.ts","scripts/lib/windows-census-monitor.mjs",
    "scripts/lib/opfs-output-validation-backing.mjs"]) {
    assert.match(r.sourcePins[name],/^[a-f0-9]{64}$/);
    assert.equal(report.sourcePins[name],r.sourcePins[name],name);
  }
  const m = r.jobs[0].metrics;
  return {...priorSeries, avioBytes:m.mediaReadBytes, avioCalls:m.mkvOutputTransfer.minimumReads.calls,
    outputWrites:m.mkvOutputTransfer.pipeline.completed, hash:r.jobs[0].sha256};
}

export function checkWriterPairJob(m,writer,control) {
  assert.ok(writer==="serial" || writer==="banked");
  checkHevcSlot(m,true);
  const { minimumReads:p,banks,pipeline,packing } = m.mkvOutputTransfer;
  assert.equal(m.mediaReadBytes,control.avioBytes);
  assert.deepEqual([p.short,p.calls,p.bytes,p.maxBytes],[0,control.avioCalls,control.avioBytes,262144]);
  assert.equal(m.audioInputTransport.explicitAllocatedBufferBytes,262144);
  assert.equal(packing.seeks,0);
  if (writer==="banked") {
    assert.equal(m.maxWriteChunkBytes,524288);
    assert.equal(pipeline.completed,Math.ceil(m.outputBytes/524288));
    assert.ok(banks.bytesDuringWrite>0 && banks.bytesDuringWrite<=m.outputBytes);
    assert.equal(banks.waits,pipeline.blockedHandoffs);
  } else {
    assert.equal(banks,undefined);
    assert.equal(pipeline.completed,control.outputWrites);
  }
}

export async function checkWriterPair(context) {
  const {file,pin} = mp4Original, {report:master}=await verifyHevcMp4Original(file,pin);
  assert.notEqual(master.browserBirth.createdAt,context.report.browserBirth.createdAt);
  assert.equal(context.report.writerControl.hash,master.fullJob.validation.sha256);
  await checkHevcIsoSeries(context,false,{
    file,pin,prior:master.fullJob,query:packedHevcQuery,name:"test.mp4",profileId:"mkv-to-mp4-hevc",
    bind:bindProtectedMkvOutputValidationBacking,writerPair,
    checkSlot:(m,writer)=>checkWriterPairJob(m,writer,context.report.writerControl),
  });
}
