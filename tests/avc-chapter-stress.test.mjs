import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { chapterResults, sessions } from "../scripts/report-avc-chapters.mjs";
import { wideFiles } from "../scripts/report-avc-wide.mjs";
import {checkChapterList,checkChapterPacket,checkChapterStop,chapterThreshold} from "../scripts/lib/avc-chapter-stress.mjs";

test("chapter samples require the complete UTF-8 payload, byte length and physical clock",()=>{
  const title=Buffer.from("界".repeat(85));
  const data=Buffer.concat([Buffer.from([0,255]),title,Buffer.from("0000000c656e636400000100","hex")]);
  const packet={stream_index:2,pts:71717,dts:71717,duration:283};
  checkChapterPacket(254,packet,data);
  for(const key of Object.keys(packet))
    assert.throws(()=>checkChapterPacket(254,{...packet,[key]:packet[key]+1},data));
  for(const i of [1,2,256,268]){
    const corrupt=Buffer.from(data);
    corrupt[i]^=1;
    assert.throws(()=>checkChapterPacket(254,packet,corrupt));
  }
  assert.throws(()=>checkChapterList(Array(254).fill({})));
  assert.throws(()=>checkChapterPacket(254,packet,data.subarray(0,268)));
});

test("an early cancellation or rejection does not qualify as a late chapter recovery",()=>{
  const job={action:"cancel",state:"cancelled",emptyOrAbsent:true,acknowledged:chapterThreshold,
    metrics:{outputBytes:chapterThreshold,peakQueuedBytes:262144,peakPendingOperations:1,pendingOperations:0,
      queuedBytes:0,peakWasmMemoryBytes:33554432,activeWorkerCount:1,sharedArrayBufferBytes:4,
      mkvOutputTransfer:{pipeline:{completedBytes:chapterThreshold,completed:384,submitted:384},
        avcSlot:{capacityBytes:262144,allocations:1,released:true}}}};
  checkChapterStop(job,160000000);
  for(const patch of [{acknowledged:chapterThreshold-1},{emptyOrAbsent:false},{state:"complete"}])
    assert.throws(()=>checkChapterStop({...job,...patch},160000000));
  const failed={...job,action:"reject",state:"error",rejectAt:chapterThreshold,
    error:"The destination rejected a bounded write at byte "+chapterThreshold+"."};
  assert.throws(()=>checkChapterStop(failed,160000000));
  job.metrics.mkvOutputTransfer.pipeline.submitted++;
  checkChapterStop(failed,160000000);
  assert.throws(()=>checkChapterStop({...failed,error:"unrelated"},160000000));
});

test("pinned chapter stress and recovery: six identical MP4s and two discarded partials",async()=>{
  let prior=null,active=0,saves=0;
  for(const ref of sessions){
    const data=await chapterResults(ref,prior);
    assert.equal(data.inputBytes,163340725);
    assert.equal(data.outputSha256,"59ff858eba54b6e5e37dd4dc1c035346453a3ad5a8925df011250dec9d049393");
    assert.equal(data.chapters.sampleSha256,"3fabdb1e9d26264f82fdf079e9aadd67ac93f6c3892c8db87ab44895806a299c");
    assert.equal(data.publicAcceptance,false);
    assert.equal(data.session.missing,0);
    for(const row of data.rows){
      active+=row.valid;
      if(row.verified){
        assert.equal(row.outputBytes,163357218);
        saves++;
      }else assert.ok(row.discarded && !row.inputMiBps);
    }
    const stem=data.receipt.replace(".json","-summary");
    for(const [ext,expected] of Object.entries(wideFiles(data,stem,data.kind,true)))
      assert.equal(await readFile(new URL("../"+stem+"."+ext,import.meta.url),"utf8"),expected);
    prior=data;
  }
  assert.deepEqual([active,saves],[513,6]);
});
