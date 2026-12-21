// Same Chrome, Wasm, file, output writer and validation policy. Two
// opposite orders to expose first-save/cache effects; no arbitrary retries.
import assert from "node:assert/strict";
import { checkHevcIsoSeries } from "./check-hevc-mov-repeats.mjs";
import { mp4Original, verifyHevcMp4Original } from "./hevc-mp4-original-evidence.mjs";
import { checkHevcSlot } from "./check-hevc-mp4.mjs";
import { packedHevcQuery } from "./stage-hevc-mp4.mjs";
import { replayPackedMp4Series } from "./replay-hevc-mov-series.mjs";
import { bindProtectedMkvOutputValidationBacking } from "./opfs-output-validation-backing.mjs";

export const blockQuery = "/?test=1&directory=1&mkv-direct=hevc-mp4-block";
const small = {reader:"256KiB",query:packedHevcQuery}, large = {reader:"1MiB",query:blockQuery};
export const inputPair = [small,large,large,small];
const priorSeries = { file:"evidence/2026-12-21T14-21-41-734Z-mkv-hevc-mp4-packed-repeats.json",
  pin:"87ecbf3fa571b7c25d7f4b376393d298bf058dc068fd2df29018ac285dfa87b8" };

export async function inputPairBaseline(report) {
  const {report:r} = await replayPackedMp4Series(priorSeries.file,priorSeries.pin,false);
  assert.deepEqual(report.originalBefore,r.originalBefore);
  assert.deepEqual(report.staged.build,r.staged.build);
  assert.deepEqual(report.browser,r.browser);
  for (const name of ["workers/mkv-output-pipeline.ts","workers/mkv-corrected-direct-output.ts","workers/mkv-minimum-read.ts",
    "workers/random-access-destination.ts","workers/mkv-input-reader-lifecycle.ts","scripts/lib/windows-census-monitor.mjs",
    "scripts/lib/opfs-output-validation-backing.mjs","lib/media-conversion-plan.ts"]) {
    assert.match(r.sourcePins[name],/^[a-f0-9]{64}$/);
    assert.equal(report.sourcePins[name],r.sourcePins[name],name);
  }
  const m = r.jobs[0].metrics;
  return {...priorSeries, avioBytes:m.mediaReadBytes, avioCalls:m.mkvOutputTransfer.minimumReads.calls,
    outputWrites:m.mkvOutputTransfer.pipeline.completed, hash:r.jobs[0].sha256};
}

export function checkInputPairJob(m,reader,control) {
  assert.ok(reader==="1MiB" || reader==="256KiB");
  const block = reader==="1MiB", capacity = block ? 1048576 : 262144;
  checkHevcSlot(m,true,block);
  const { minimumReads:p,inputBlock,pipeline } = m.mkvOutputTransfer;
  const t=m.audioInputTransport;
  assert.deepEqual([t.maximumBufferBytes,t.explicitAllocatedBufferBytes,t.maximumReadBytes,p.maxBytes],
    [capacity,capacity,capacity,capacity]);
  assert.equal(t.readCalls,p.calls);
  assert.equal(t.streamOpens,t.seekReopens+1);
  assert.equal(t.streamOpens,m.mkvInputLifecycle.opened);
  assert.equal(m.mediaReadBytes,control.avioBytes);
  assert.equal(pipeline.completed,control.outputWrites);
  assert.equal(p.short,0);
  assert.ok(p.bytes >= m.inputBytes && p.bytes <= m.mediaReadBytes + t.streamOpens*capacity);
  if (block) {
    assert.equal(inputBlock.callbacks,control.avioCalls);
    assert.ok(p.calls<=Math.ceil(control.avioCalls/4)+t.streamOpens);
  } else assert.equal(p.calls,control.avioCalls);
}

export async function checkInputPair(context) {
  const {file,pin} = mp4Original, {report:master}=await verifyHevcMp4Original(file,pin);
  assert.notEqual(master.browserBirth.createdAt,context.report.browserBirth.createdAt);
  assert.equal(context.report.readerControl.hash,master.fullJob.validation.sha256);
  await checkHevcIsoSeries(context,false,{
    file,pin,prior:master.fullJob,query:packedHevcQuery,name:"test.mp4",profileId:"mkv-to-mp4-hevc",
    bind:bindProtectedMkvOutputValidationBacking,inputPair,
    checkSlot:(m,reader)=>checkInputPairJob(m,reader,context.report.readerControl),
  });
}
