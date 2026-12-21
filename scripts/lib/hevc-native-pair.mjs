import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { HEVC_MP4_BASE } from "../../lib/mkv-iso-clock-qualification.ts";
import { checkHevcIsoSeries } from "./check-hevc-mov-repeats.mjs";
import { mp4Original,verifyHevcMp4Original } from "./hevc-mp4-original-evidence.mjs";
import { checkHevcSlot } from "./check-hevc-mp4.mjs";
import { packedHevcQuery } from "./stage-hevc-mp4.mjs";
import { replayPackedMp4Series } from "./replay-hevc-mov-series.mjs";
import { bindProtectedMkvOutputValidationBacking } from "./opfs-output-validation-backing.mjs";
import { verifyStaticAsset } from "./mkv-static-package.mjs";
import { loadNativeBuild } from "./hevc-native-build.mjs";

export const nativeQuery="/?test=1&directory=1&mkv-direct=hevc-mp4-native";
const small={writer:"256k",query:packedHevcQuery}, large={writer:"1m",query:nativeQuery};
export const writerPair=[small,large,large,small];
const source={file:"evidence/2026-12-21T14-21-41-734Z-mkv-hevc-mp4-packed-repeats.json",
  pin:"87ecbf3fa571b7c25d7f4b376393d298bf058dc068fd2df29018ac285dfa87b8"};
const relative=HEVC_MP4_BASE.slice(1)+"-native.wasm";
export async function stageNative(report,runtime) {
  assert.ok(report.staged.privateOnly && report.staged.hevcMp4);
  const {wasm,proof}=await loadNativeBuild(runtime.env);
  await writeFile(path.join(runtime.directory,"site/client",relative),wasm,{flag:"wx"});
  report.nativeBuild=proof;
}
export function verifyNative(baseURL,report) {
  return verifyStaticAsset(baseURL,relative,report.nativeBuild.build.files["within-mkv-hevc-mp4.wasm"],/^application\/wasm/);
}

export async function writerPairBaseline(report) {
  const {report:r}=await replayPackedMp4Series(source.file,source.pin,false);
  assert.deepEqual(report.originalBefore,r.originalBefore);
  assert.deepEqual(report.staged.build,r.staged.build);
  assert.deepEqual(report.browser,r.browser);
  for (const name of ["workers/mkv-minimum-read.ts","workers/mkv-corrected-direct-output.ts",
    "workers/random-access-destination.ts","workers/mkv-input-reader-lifecycle.ts",
    "scripts/lib/windows-census-monitor.mjs","scripts/lib/opfs-output-validation-backing.mjs"]) {
    assert.match(r.sourcePins[name],/^[a-f0-9]{64}$/);
    assert.equal(report.sourcePins[name],r.sourcePins[name],name);
  }
  const m=r.jobs[0].metrics;
  return {...source,avioBytes:m.mediaReadBytes,avioCalls:m.mkvOutputTransfer.minimumReads.calls,
    outputWrites:m.mkvOutputTransfer.pipeline.completed,hash:r.jobs[0].sha256};
}

export function checkNativeJob(m,writer,control) {
  assert.ok(writer==="256k" || writer==="1m");
  checkHevcSlot(m,true);
  const {minimumReads:p,pipeline,packing,nativeCallbackPeak}=m.mkvOutputTransfer;
  assert.equal(m.mediaReadBytes,control.avioBytes);
  assert.deepEqual([p.short,p.calls,p.bytes,p.maxBytes],[0,control.avioCalls,control.avioBytes,262144]);
  assert.equal(m.audioInputTransport.explicitAllocatedBufferBytes,262144);
  assert.equal(packing.seeks,0);
  assert.equal(nativeCallbackPeak,writer==="256k"?262144:1048576);
  if(writer==="256k") {
    assert.equal(pipeline.completed,control.outputWrites);
    assert.equal(packing.callbacks,13431);
  }
}

export async function checkWriterPair(context) {
  const {file,pin}=mp4Original, {report:master}=await verifyHevcMp4Original(file,pin);
  assert.notEqual(master.browserBirth.createdAt,context.report.browserBirth.createdAt);
  assert.equal(context.report.writerControl.hash,master.fullJob.validation.sha256);
  await checkHevcIsoSeries(context,false,{
    file,pin,prior:master.fullJob,query:packedHevcQuery,name:"test.mp4",profileId:"mkv-to-mp4-hevc",
    bind:bindProtectedMkvOutputValidationBacking,writerPair,
    checkSlot:(m,writer)=>checkNativeJob(m,writer,context.report.writerControl),
  });
}
