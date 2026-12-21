import test from "node:test";
import assert from "node:assert/strict";
import { createMkvBlockInput } from "../workers/mkv-block-input.ts";
import { requireIsoClock,HEVC_MP4_ID,AVC_MP4_ID } from "../lib/mkv-iso-clock-qualification.ts";

const chunk = 262144, block = 4*chunk;
function input(file) {
  const life = { opened:0, released:0, releaseFailures:0 };
  const transport = { streamOpens:0,seekReopens:0,inFlight:0,readCalls:0,explicitBufferAllocations:0 };
  const transfer = {localPackedSlot:{capacityBytes:block,allocations:0,released:false},
    minimumReads:{allocations:0,calls:0,maxBytes:0,bytes:0,short:0,waitMs:0}};
  let cancelled = false;
  const reader = createMkvBlockInput(file,()=>{
    if (cancelled) throw new DOMException("cancelled","AbortError");
  },life,transport,transfer);
  return {reader,life,transport,transfer,cancel:()=>{cancelled=true;}};
}

test("only local private HEVC MP4 direct output may use block reads",()=>{
  const args = ["hevc-mp4-block","127.0.0.1",HEVC_MP4_ID,"handle"];
  assert.equal(requireIsoClock(...args),"hevc-mp4-block");
  for (const [key,value] of [[1,"127.0.0.1.example"],[2,AVC_MP4_ID],[3,"staged-handle"],[3,"opfs"]])
    assert.throws(()=>requireIsoClock(...args.with(key,value)));
});

test("one block serves four AVIO calls and handles a final partial fill, seeks and exact EOF",async()=>{
  const bytes = Uint8Array.from({length:block+81},(_,i)=>i%239);
  const {reader,life,transport,transfer} = input(new Blob([bytes]));
  const dst = new Uint8Array(chunk);
  for(let i=0;i<4;i++){
    assert.equal(await reader.read(i*chunk,dst),chunk);
    assert.deepEqual(dst,bytes.subarray(i*chunk,(i+1)*chunk));
    assert.equal(transfer.minimumReads.calls,1);
  }
  assert.equal(transfer.inputBlock.cachedCallbacks,3);
  assert.equal(await reader.read(block-8,dst),89);
  assert.deepEqual(dst.subarray(0,89),bytes.subarray(block-8));
  assert.equal(await reader.read(bytes.length,dst),0);
  assert.equal(transfer.minimumReads.bytes,bytes.length);
  assert.equal(transport.streamOpens,1);
  assert.equal(await reader.read(3,dst),chunk);
  assert.deepEqual(dst,bytes.subarray(3,chunk+3));
  assert.equal(transport.seekReopens,1);
  assert.equal(transport.explicitBufferAllocations,1);
  assert.equal(transport.maximumReadBytes,block);
  assert.equal(transfer.minimumReads.calls,3);
  await reader.close();
  await reader.close();
  assert.deepEqual([life.opened,life.released,life.releaseFailures],[2,2,0]);
  assert.ok(transfer.inputBlock.released);
  await assert.rejects(reader.read(0,dst),/closed/);
});

test("block input never wraps high offsets, reads a short tail or overlaps another request", async()=>{
  const offset = 2**33 + 59;
  const seen = [];
  const file = {size:offset+14, slice(at){
    seen.push(at);
    return new Blob([new Uint8Array(14).fill(33)]);
  }};
  const {reader,transfer} = input(file);
  const d = new Uint8Array(16);
  for(const at of [-1,3.2,Number.MAX_SAFE_INTEGER+1])
    await assert.rejects(reader.read(at,d),RangeError);
  await assert.rejects(reader.read(offset,new Uint8Array(chunk+1)),RangeError);
  const first = reader.read(offset,d);
  await assert.rejects(reader.read(offset,d),/busy/);
  assert.equal(await first,14);
  assert.deepEqual(seen,[offset]);
  assert.ok(d.subarray(0,14).every(v=>v===33));
  assert.equal(transfer.minimumReads.bytes,14);
  await reader.close();
});

test("a source error, short fill or cancellation after transfer cannot expose stale bytes",async()=>{
  for (const mode of ["throw","short","cancel"]) {
    let released=0;
    const source={size:1024,slice:()=>({stream:()=>({getReader:()=>({
      async read(v,opts){
        assert.equal(opts.min,1024);
        if(mode==="throw") throw new Error("I/O failed");
        if(mode==="cancel") job.cancel();
        return {value:v.fill(9).subarray(0,mode==="short"?7:v.length),done:false};
      },
      async cancel(){},releaseLock(){released++;}
    })})})};
    const job = input(source);
    const dst = new Uint8Array(1024);
    await assert.rejects(job.reader.read(0,dst),mode==="cancel"?{name:"AbortError"}:mode==="throw"?/I\/O failed/:/Incomplete/);
    assert.ok(dst.every(b=>b===0));
    assert.equal(job.transport.inFlight,0);
    await job.reader.close();
    assert.equal(released,1);
    assert.ok(job.transfer.inputBlock.released);
  }
});
