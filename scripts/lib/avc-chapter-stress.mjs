// Only deterministic, repository-owned stress inputs. Validate the actual
// referenced QuickTime samples as well as the demuxer's chapter table.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { open, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { workerRole } from "./mkv-worker-lifetimes.mjs";
import { verifyAvcChapterSource } from "../../lib/mkv-avc-chapters.ts";

// Node 24.7.0's openAsBlob returns an unsigned 32-bit length. This adapter
// is for independent synthetic fixture preflight only. Chrome uses File.
export function chapterSliceReader(handle,size) {
  assert.ok(Number.isSafeInteger(size) && size>0);
  return {size,slice(start,end){
    assert.ok(Number.isSafeInteger(start) && Number.isSafeInteger(end) && start>=0 &&
      start<end && end<=size && end-start<=131072);
    return {async arrayBuffer(){
      const bytes=new Uint8Array(end-start);
      let pos=0;
      while(pos<bytes.length){
        const {bytesRead}=await handle.read(bytes,pos,bytes.length-pos,start+pos);
        assert.ok(bytesRead>0 && bytesRead<=bytes.length-pos,"Incomplete chapter read");
        pos+=bytesRead;
      }
      return bytes.buffer;
    }};
  }};
}

export async function checkRawChapterFile(file,expectedSize) {
  const handle=await open(file,"r");
  try {
    const before=await handle.stat();
    assert.ok(before.isFile() && before.size===expectedSize);
    const facts=await verifyAvcChapterSource(chapterSliceReader(handle,before.size),true,()=>{});
    const after=await handle.stat();
    assert.equal(after.size,before.size);
    assert.equal(after.mtimeMs,before.mtimeMs);
    return facts;
  } finally { await handle.close(); }
}

export const chapterThreshold = 96 * 1048576;
function ranges(seconds) {
  assert.ok(seconds===72 || seconds===1103);
  return Array.from({length:255},(_,i)=>({
  start:Math.floor(i*seconds*1000/255), end:Math.floor((i+1)*seconds*1000/255),
  title:i===254 ? "界".repeat(85) : "Scene "+(i+1)+" · Δ 🎥",
  }));
}
const digest = data => createHash("sha256").update(data).digest("hex");

export async function chapterInput(runtime,seconds=72) {
  const expected=ranges(seconds);
  const name="within-test-255-chapters.ffmeta";
  const metadata=";FFMETADATA1\n"+expected.map(c=>
    "[CHAPTER]\nTIMEBASE=1/1000\nSTART="+c.start+"\nEND="+c.end+"\ntitle="+c.title+"\n").join("");
  assert.ok(Buffer.byteLength(metadata)<32768);
  await writeFile(path.join(runtime.directory,name),metadata,{flag:"wx"});
  return ["-f","ffmetadata","-i",name,"-map","0:v:0","-map","1:a:0","-map_chapters","2"];
}

export function checkChapterList(chapters,expected=ranges(72)) {
  assert.equal(chapters.length,expected.length);
  let maxTitleBytes=0;
  for(const [i,entry] of chapters.entries()){
    const row=expected[i];
    assert.equal(entry.start_time,(row.start/1000).toFixed(6));
    assert.equal(entry.end_time,(row.end/1000).toFixed(6));
    assert.equal(entry.tags.title,row.title);
    maxTitleBytes=Math.max(maxTitleBytes,Buffer.byteLength(entry.tags.title));
  }
  return {count:expected.length,firstMs:expected[0].start,endMs:expected.at(-1).end,maxTitleBytes,
    sha256:digest(JSON.stringify(expected))};
}

export function checkChapterPacket(index,pkt,data,expected=ranges(72)){
  const row=expected[index], title=Buffer.from(row.title);
  assert.equal(pkt.stream_index,2);
  assert.deepEqual([pkt.pts,pkt.dts,pkt.duration],[row.start,row.start,row.end-row.start]);
  assert.equal(data.length,title.length+14);
  assert.equal(data.readUInt16BE(),title.length);
  assert.ok(data.subarray(2,2+title.length).equals(title));
  assert.equal(data.subarray(-12).toString("hex"),"0000000c656e636400000100");
}

export async function inspectChapterList(file,options,output=false,seconds=72) {
  const expected=ranges(seconds);
  const probe = async args=>{
    const {stdout,stderr}=await promisify(execFile)("ffprobe",["-v","error",...args,"-of","json",file],
      {...options,windowsHide:true,maxBuffer:262144});
    assert.equal(stderr.trim(),"");
    return JSON.parse(stdout);
  };
  const result=checkChapterList((await probe(["-show_chapters","-show_entries",
    "chapter=start_time,end_time:chapter_tags=title"])).chapters,expected);
  if (!output) return result;

  const {packets,streams}=await probe(["-ignore_chapters","1","-select_streams","2",
    "-show_entries","stream=index,time_base,codec_tag_string:packet=stream_index,pts,dts,duration,size,pos"]);
  assert.deepEqual(streams.map(s=>[s.index,s.time_base,s.codec_tag_string]),[[2,"1/1000","text"]]);
  assert.equal(packets.length,expected.length);
  const reader=await open(file,"r"), hash=createHash("sha256");
  let previous=0,total=0;
  try {
    const block=Buffer.alloc(269), limit=(await reader.stat()).size;
    for(const [i,p] of packets.entries()){
      const at=Number(p.pos), n=Number(p.size);
      assert.ok(Number.isSafeInteger(at) && at>=previous && Number.isSafeInteger(n) && n>14 && n<=block.length && at+n<=limit);
      assert.equal((await reader.read(block,0,n,at)).bytesRead,n);
      const data=block.subarray(0,n);
      checkChapterPacket(i,p,data,expected);
      hash.update(data);
      previous=at+n;
      total+=n;
    }
  } finally { await reader.close(); }
  return {...result,packets:packets.length,totalBytes:total,sampleSha256:hash.digest("hex")};
}

// One deliberate failure at the real destination, after earlier promises
// have resolved. No packet contents or handles leave the worker.
export async function armChapterRejection(page,baseURL,scaled=false) {
  const origin=new URL(baseURL).origin;
  assert.equal(page.url(),origin+"/?test=1&directory=1&mkv-direct=avc-chapters");
  const workers=page.workers().filter(w=>workerRole(w.url(),origin)==="conversion");
  assert.equal(workers.length,1);
  return workers[0].evaluate(({origin,threshold})=>{
    if(globalThis.location.origin!==origin || !/^http:\/\/127\.0\.0\.1:\d+$/.test(origin) ||
      ![96*1048576,2**32].includes(threshold))
      throw new Error("Not a local chapter stress test");
    const proto=globalThis.FileSystemWritableFileStream.prototype,write=proto.write;
    let position=0;
    proto.write=async function(op) {
      const view=op instanceof Uint8Array ? op : op.data;
      const at=op instanceof Uint8Array ? position : op.position ?? position;
      const size=view.byteLength;
      if(at!==position || !(size>0 && size<=262144))throw new Error("Unexpected MP4 write");
      if(at>=threshold){
        proto.write=write;
        throw new Error("The destination rejected a bounded write at byte "+at+".");
      }
      await write.call(this,op);
      position+=size;
    };
    return threshold;
  },{origin,threshold:scaled ? 2**32 : chapterThreshold});
}

export function checkChapterStop(job,expectedBytes,scaled=false) {
  const threshold=scaled ? 2**32 : chapterThreshold;
  const m=job.metrics,t=m.mkvOutputTransfer;
  assert.ok(job.emptyOrAbsent && m.outputBytes>=threshold && m.outputBytes<expectedBytes);
  assert.equal(t.pipeline.completedBytes,m.outputBytes);
  assert.deepEqual(t.avcSlot,{capacityBytes:262144,allocations:1,released:true});
  assert.deepEqual([m.peakWasmMemoryBytes,m.activeWorkerCount,m.sharedArrayBufferBytes],[33554432,1,4]);
  assert.deepEqual([m.peakPendingOperations,m.pendingOperations,m.queuedBytes],[1,0,0]);
  assert.ok(m.peakQueuedBytes>0 && m.peakQueuedBytes<=262144);
  if(job.action==="cancel"){
    assert.ok(job.acknowledged>=threshold && job.acknowledged<=m.outputBytes);
    assert.equal(job.state,"cancelled");
  } else {
    assert.equal(job.action,"reject");
    assert.equal(job.state,"error");
    assert.equal(job.rejectAt,threshold);
    assert.ok(m.outputBytes<threshold+262144);
    assert.equal(job.error,"The destination rejected a bounded write at byte "+m.outputBytes+".");
    assert.equal(t.pipeline.submitted,t.pipeline.completed+1);
  }
}
