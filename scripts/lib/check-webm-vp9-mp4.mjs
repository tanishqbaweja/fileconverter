import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { copyFile, lstat, open } from "node:fs/promises";
import { inspectSeekableMp4Timeline } from "./mkv-mp4-timeline-boxes.mjs";
import { setTimeout as wait } from "node:timers/promises";
import path from "node:path";
import { VP9_MP4_ID } from "../../lib/webm-vp9-mp4.ts";
import { selectOwnedLocalBrowserFile } from "./select-owned-local-browser-file.mjs";
import { bindOpfsOutputValidationBacking,assertOpfsOutputValidationBackingUnchanged } from "./opfs-output-validation-backing.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./cancel-browser-conversion-before-cleanup.mjs";
import { settleTree } from "./protected-mkv-mov.mjs";
import { hashLocalFile } from "./linux-mkv-scale.mjs";

const name="within-test-vp9", source=name+".webm", target=name+".mp4";
const sourcePin="c9fec8b3f22a15753d96bd4e5ede97131f3f85df2fbc9a97bc6d5af8e00edb35";
export const vp9Query="/?test=1&directory=1&mkv-direct=vp9-mp4";
export async function prepareVp9(root,runtime) {
  const file=path.join(runtime.directory,source);
  await copyFile(path.join(root,"fixtures/media/webm-source.webm"),file);
  assert.equal(await hashLocalFile(file),sourcePin);
  return {sha256:sourcePin,bytes:(await lstat(file)).size};
}
async function inspect(runtime,file) {
  const run=async (cmd,args)=>{
    const {stdout,stderr}=await promisify(execFile)(cmd,["-v","error",...args],{
      cwd:runtime.directory,env:runtime.env,windowsHide:true,timeout:60000,maxBuffer:262144});
    assert.equal(stderr.trim(),"");
    return stdout;
  };
  const {format,streams,packets}=JSON.parse(await run("ffprobe",["-show_entries",
    "format=format_name,duration,size:stream=codec_name,codec_tag_string,profile,width,height,channels,sample_rate,start_time,duration,time_base:stream_tags=language:packet=pts_time,dts_time,duration_time,data_hash,stream_index:packet_side_data=skip_samples,discard_padding",
    "-show_data_hash","sha256","-of","json",file]));
  const decoded=await run("ffmpeg",["-nostdin","-xerror","-i",file,"-map","0:v","-map","0:a","-fps_mode:v","passthrough",
    "-c:v","rawvideo","-pix_fmt","yuv420p","-c:a","pcm_s16le","-f","streamhash","-hash","sha256","-"]);
  const hashes=decoded.trim().split(/\r?\n/);
  assert.equal(hashes.length,2);
  const tracks=streams.map((s,i)=>packets.filter(p=>p.stream_index===i));
  return {tracks,summary:{format,streams,hashes,packets:tracks.map(t=>t.length),
    audioStart:tracks[1]?.[0],audioEnd:tracks[1]?.at(-1),sha256:await hashLocalFile(file)}};
}

export function checkContent(before,after) {
  assert.equal(before.summary.sha256,sourcePin);
  assert.notEqual(after.summary.sha256,sourcePin);
  assert.match(after.summary.format.format_name,/mp4/);
  assert.deepEqual(after.summary.streams.map(s=>s.codec_tag_string),["vp09","alac"]);
  assert.deepEqual(after.summary.streams.map(s=>s.codec_name),["vp9","alac"]);
  assert.deepEqual(before.summary.packets,[48,101]);
  assert.deepEqual(after.summary.packets,[48,24]);
  assert.deepEqual(after.tracks.map(t=>t.length),after.summary.packets);
  const [video,audio]=after.summary.streams;
  for(const k of ["profile","width","height"])
    assert.equal(video[k],before.summary.streams[0][k]);
  assert.equal(audio.channels,before.summary.streams[1].channels);
  assert.equal(audio.sample_rate,"48000");
  assert.equal(audio.tags?.language,before.summary.streams[1].tags?.language);
  // Audio is now encoded, so compare decoded samples and require contiguous
  // ALAC timestamps with the exact trimmed duration, not Opus packet splits.
  let next=0;
  for(const p of after.tracks[1]){
    assert.equal(Math.round(Number(p.pts_time)*48000),next);
    assert.equal(p.dts_time,p.pts_time);
    const samples=Math.round(Number(p.duration_time)*48000);
    assert.ok(samples>0 && samples<=4096);
    next+=samples;
  }
  assert.equal(next,96000);
  assert.equal(before.tracks[0].length,48);
  for(const [index,p] of before.tracks[0].entries()){
    const out=after.tracks[0][index];
    assert.match(p.data_hash,/^SHA256:[a-f0-9]{64}$/);
    assert.equal(p.data_hash,out.data_hash);
    for(const k of ["pts_time","dts_time","duration_time"])
      assert.ok(Math.abs(Number(p[k])-Number(out[k]))<=0.001001,k+" video:"+index);
  }
  assert.equal(after.summary.streams[1].duration,"2.000000");
  assert.deepEqual(after.summary.hashes,before.summary.hashes);
}

export async function checkVp9({page,profile,runtime,report,samples,drain}) {
  const file=path.join(runtime.directory,source);
  const before=await inspect(runtime,file);
  report.source=before.summary;
  report.loaded=await settleTree(drain,samples);
  const job={selection:await selectOwnedLocalBrowserFile(page,file,runtime.directory)};
  report.jobs=[job];
  await page.getByTestId("media-inspection-status").getByText(/bounded local header reads/).waitFor({state:"attached"});
  await page.getByTestId("format-select").selectOption(VP9_MP4_ID,{timeout:8000});
  job.plan=await page.getByTestId("media-conversion-plan").innerText();
  assert.match(job.plan,/copy.*VP9.*Opus.*16-bit PCM.*ALAC/is);
  const button=page.getByTestId("convert-button");
  assert.ok(await button.isEnabled());
  await drain();
  job.start=Date.now();
  try {
    await button.click();
    do{
      await wait(100);
      const s=await page.evaluate(()=>window.__WITHIN_TEST__.getState());
      job.state=s.jobState;
      job.metrics=s.metrics;
      job.error=s.error;
      if(["complete","cancelled","error"].includes(job.state))job.end=Date.now();
      await drain();
      assert.deepEqual(report.forbiddenRequests,[]);
      assert.ok(Date.now()-job.start<60000);
    }while(!job.end);
    assert.equal(job.state,"complete",job.error??"incomplete");
    report.conversions++;
    const m=job.metrics;
    assert.deepEqual([m.peakPendingOperations,m.pendingOperations,m.queuedBytes],[1,0,0]);
    assert.deepEqual([m.activeWorkerCount,m.peakWasmMemoryBytes,m.sharedArrayBufferBytes],[1,33554432,4]);
    for(const k of ["maxReadChunkBytes","maxWriteChunkBytes","peakQueuedBytes"])assert.ok(m[k]>0&&m[k]<=262144);
    const binding=await bindOpfsOutputValidationBacking(page,profile,target,m.outputBytes);
    job.binding=binding.proof;
    try {
      const after=await inspect(runtime,binding.file);
      job.validation=after.summary;
      const fd=await open(binding.file,"r");
      try {
        job.timeline=await inspectSeekableMp4Timeline(async (offset,size)=>{
          const b=Buffer.alloc(size);
          assert.equal((await fd.read(b,0,size,offset)).bytesRead,size);
          return b;
        },m.outputBytes);
      } finally {await fd.close();}
      checkContent(before,after);
      assert.equal(job.timeline.movie.timeScale,48000);
      assert.deepEqual(job.timeline.tracks.map(t=>t.kind),["vide","soun"]);
      const audio=job.timeline.tracks[1];
      assert.equal(audio.timeScale,48000);
      assert.deepEqual(audio.edits,[{segmentDurationTicks:"96000",mediaTimeTicks:"0",mediaRateInteger:1,mediaRateFraction:0}]);
      job.verified=true;
    }finally{await assertOpfsOutputValidationBackingUnchanged(binding);}
  }finally{
    job.cleanup=await cancelBrowserConversionBeforeCleanup(page);
    job.end??=Date.now();
    job.outputRemoved=await page.evaluate(async name=>{
      const dir=await navigator.storage.getDirectory();
      for await(const [key,handle] of dir.entries()){
        if(key!==name||handle.kind!=="file") throw new Error("Unexpected entry");
        await dir.removeEntry(key);
      }
      return (await dir.entries().next()).done;
    },target);
    assert.ok(job.outputRemoved);
    job.after=await settleTree(drain,samples);
    job.cleanupAboveIdleMiB=(job.after.privateBytes-report.loaded.privateBytes)/1048576;
    assert.ok(job.cleanupAboveIdleMiB<=96);
    job.memory=summarizeProtectedWindow(samples,{start:job.start,end:job.end},report.blank.privateBytes);
    assert.equal(job.memory.unavailableSamples,0);
  }
}
