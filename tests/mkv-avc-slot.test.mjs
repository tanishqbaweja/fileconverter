import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { AVC_SLOT_BYTES, AVC_MP4_ID, requireIsoClock } from "../lib/mkv-iso-clock-qualification.ts";

const built = await build({ stdin:{contents:`
  export {createMkvOutputPipeline} from "./workers/mkv-output-pipeline";
  export {reuseCorrectedDirectMkvOutput} from "./workers/mkv-corrected-direct-output";`,
  resolveDir:process.cwd()}, format:"esm", platform:"browser", bundle:true, write:false });
const {createMkvOutputPipeline,reuseCorrectedDirectMkvOutput} = await import("data:text/javascript;base64," +
  Buffer.from(built.outputFiles[0].contents).toString("base64"));

test("H.264 write comparison admits only local selected-handle trials", () => {
  assert.equal(AVC_SLOT_BYTES, 262144);
  for (const hostname of ["127.0.0.1","localhost","[::1]"])
    assert.equal(requireIsoClock("avc-slot", hostname, AVC_MP4_ID, "handle"),"avc-slot");
  for (const args of [["remote.invalid",AVC_MP4_ID,"handle"],["localhost","mkv-to-mp4","handle"],
    ["localhost","mkv-to-mov","handle"],["localhost",AVC_MP4_ID,"staged-handle"]])
    assert.throws(()=>requireIsoClock("avc-slot",...args));
});

function trial() {
  const pipeline = {submitted:0,completed:0,completedBytes:0,readsDuringWrite:0,blockedHandoffs:0};
  const avcSlot = {capacityBytes:262144,allocations:0,released:false};
  const transfer = {strategy:"copy",borrowedBytes:0,copiedBytes:0,pipeline,avcSlot};
  const metrics = {mkvOutputTransfer:transfer,outputBytes:0,maxWriteChunkBytes:0,peakQueuedBytes:0};
  const writes = [];
  let cancelled = false;
  const dest = {requiresOwnedWriteBuffer:true, maximumWriteBytes:262144,
    write(op){ const task = Promise.withResolvers(); writes.push({...op,task}); return task.promise; },
    async abort(){}, async close(){} };
  const writer = reuseCorrectedDirectMkvOutput(dest,transfer);
  const queue = createMkvOutputPipeline(writer,metrics,()=>{if(cancelled)throw new DOMException("Cancelled","AbortError");});
  return {transfer,metrics,writes,dest,writer,queue,cancel:()=>{cancelled=true;}};
}

test("a single 256 KiB slot snapshots bytes and keeps 64-bit offsets through backpressure",async () => {
  const {metrics,transfer,writes,writer,queue} = trial();
  const native = new Uint8Array(262144).fill(7);
  const offset = 2 ** 32 + 55;
  await queue.write(offset,native);
  native.fill(2);
  const second = queue.write(6,native.subarray(2,6));
  assert.equal(writes.length,1);
  assert.equal(writes[0].data[0],7);
  assert.equal(metrics.outputBytes,0);
  assert.equal(metrics.queuedBytes,262144);
  writes[0].task.resolve();
  await second;
  assert.equal(metrics.outputBytes,offset+262144);
  assert.equal(writes[1].data.buffer,writes[0].data.buffer);
  assert.deepEqual([...writes[1].data],[2,2,2,2]);
  writes[1].task.resolve();
  await queue.drain();
  await writer.close();
  assert.ok(transfer.avcSlot.released);
  assert.equal(transfer.avcSlot.allocations,1);
  assert.equal(transfer.copiedBytes,262148);
  assert.equal(metrics.pendingOperations,0);
});

test("the AVC slot rejects oversize, invalid addresses, borrowed buffers, extra workers and stale state",async () => {
  const {transfer,dest,queue} = trial();
  await assert.rejects(queue.write(0,new Uint8Array(262145)),RangeError);
  await assert.rejects(queue.write(Number.MAX_SAFE_INTEGER,new Uint8Array(1)),RangeError);
  for(const invalid of [{strategy:"borrow"},{slotWorker:{}},{pipeline:undefined},
    {avcSlot:{...transfer.avcSlot,capacityBytes:1048576}},{avcSlot:{...transfer.avcSlot,released:true}}])
    assert.throws(()=>reuseCorrectedDirectMkvOutput(dest,{...transfer,...invalid}));
  assert.throws(()=>reuseCorrectedDirectMkvOutput({...dest,maximumWriteBytes:1048576},transfer));
  assert.equal(transfer.copiedBytes,0);
});

test("cancellation and late write rejection both prevent a second handoff and release the slot",async () => {
  for(const fail of [false,true]){
    const {queue,writer,writes,cancel,metrics,transfer} = trial();
    const bytes = new Uint8Array(20);
    await queue.write(0,bytes);
    const next = queue.write(20,bytes);
    if(fail) writes[0].task.reject(new Error("test sink failed"));
    else {cancel();writes[0].task.resolve();}
    await assert.rejects(next,fail?/test sink failed/:{name:"AbortError"});
    if(fail) await assert.rejects(queue.drain(),/test sink failed/);
    else await queue.drain();
    await writer.abort();
    assert.equal(writes.length,1);
    assert.equal(metrics.outputBytes,fail?0:20);
    assert.equal(metrics.queuedBytes,0);
    assert.ok(transfer.avcSlot.released);
  }
});
