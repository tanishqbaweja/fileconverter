import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { AVC_SLOT_BYTES, AVC_MP4_ID, requireIsoClock } from "../lib/mkv-iso-clock-qualification.ts";
import { readFile } from "node:fs/promises";
import { checkedComparison, receipt, pin, renderPair, stem, pairedTime } from "../scripts/report-mkv-avc-write-pair.mjs";
import { replay } from "../scripts/lib/mkv-iso-clock-replay.mjs";
import { checkedSeries, render, slotRefs, slotStem } from "../scripts/report-mkv-avc-mp4.mjs";

test("production writer releases its only slot after six verified saves and both fault paths",async () => {
  const result = await checkedSeries(slotRefs,true,true);
  assert.equal(result.incrementalPrivateMiB,141.375);
  const rows = result.runs.concat(result.additional);
  assert.equal(rows.reduce((n,j) => n+j.validSamples,0),283);
  assert.ok(rows.every(j => j.slotReleased && j.slotAllocations === 1));
  assert.equal(rows.filter(j => j.state === "complete" && j.writesAcknowledged === 649).length,6);
  const fault = rows.find(j => j.action === "reject");
  assert.deepEqual([fault.writesSubmitted,fault.writesAcknowledged,fault.acknowledgedBytes],[1,0,0]);
  for(const [ext,data] of Object.entries(render(result)))
    assert.equal(await readFile(new URL("../evidence/"+slotStem+"."+ext,import.meta.url),"utf8"),data);
});

test("matched comparison reproduces the slower fourth pair as well as the three wins", async () => {
  const result = await checkedComparison(receipt,pin);
  assert.ok(result.speedScreenPassed && !result.publicApproval);
  assert.equal(result.wins,3);
  assert.equal(result.medianPercent.toFixed(3),"8.023");
  assert.ok(result.pairs[3].improvementPercent < -23);
  assert.equal(result.rows.reduce((n,row) => n+row.validSamples,0),399);
  for(const [ext,data] of Object.entries(renderPair(result)))
    assert.equal(await readFile(new URL("../"+stem+"."+ext,import.meta.url),"utf8"),data);
  const slower = result.rows.map(r => ({ ...r, elapsedMs:r.writer === "slot" ? 98 : 100 }));
  assert.equal(pairedTime(slower).speedScreenPassed,false);
  assert.throws(()=>pairedTime(result.rows.slice(0,-1)));
});

test("all four startup, multitrack, VFR and reordered cases match the original independent oracle",async () => {
  const [previous, current] = await Promise.all([
    replay("evidence/2026-12-21T10-24-29-930Z-mkv-avc-mp4.json","8c56fec8b0d192a3ac65dbf3ad1952e08fdd1911822dd6e78d503a44e3e83bbd"),
    replay("evidence/2026-12-21T11-34-01-592Z-mkv-avc-mp4.json","54a1512a8b41c5c32e3926b97358c3bb6bb1791aa846ee96a1969ace73fd14fd"),
  ]);
  assert.equal(current.status,"passed-release-mkv-avc-mp4-quality");
  assert.ok(current.staged.directReleaseAssets);
  assert.deepEqual(current.inputs,previous.inputs);
  assert.deepEqual(current.staged.build.files,previous.staged.build.files);
  assert.equal(current.jobs.length,4);
  for (const [index,job] of current.jobs.entries()) {
    assert.deepEqual(job.validation,previous.jobs[index].validation);
    assert.equal(job.state,"complete");
    assert.deepEqual(job.metrics.mkvOutputTransfer.avcSlot,{capacityBytes:262144,allocations:1,released:true});
    assert.equal(job.metrics.mkvOutputTransfer.pipeline.completedBytes,job.metrics.outputBytes);
  }
});

const built = await build({ stdin:{contents:`
  export {createMkvOutputPipeline} from "./workers/mkv-output-pipeline";
  export {reuseCorrectedDirectMkvOutput} from "./workers/mkv-corrected-direct-output";`,
  resolveDir:process.cwd()}, format:"esm", platform:"browser", bundle:true, write:false });
const {createMkvOutputPipeline,reuseCorrectedDirectMkvOutput} = await import("data:text/javascript;base64," +
  Buffer.from(built.outputFiles[0].contents).toString("base64"));

test("H.264 write comparison admits only local selected-handle trials", () => {
  assert.equal(AVC_SLOT_BYTES, 262144);
  for (const hostname of ["127.0.0.1","localhost","[::1]"])
    assert.equal(requireIsoClock("avc-baseline", hostname, AVC_MP4_ID, "handle"),"avc-baseline");
  for (const args of [["remote.invalid",AVC_MP4_ID,"handle"],["localhost","mkv-to-mp4","handle"],
    ["localhost","mkv-to-mov","handle"],["localhost",AVC_MP4_ID,"staged-handle"]])
    assert.throws(()=>requireIsoClock("avc-baseline",...args));
});

function trial(packed = false, banked = false) {
  const pipeline = {submitted:0,completed:0,completedBytes:0,readsDuringWrite:0,blockedHandoffs:0};
  const avcSlot = {capacityBytes:262144,allocations:0,released:false};
  const transfer = {strategy:"copy",borrowedBytes:0,copiedBytes:0,pipeline,
    ...(banked ? {banks:{bytesDuringWrite:0,waits:0}} : {}),
    ...(packed ? { localPackedSlot: {capacityBytes:1048576,allocations:0,released:false} } : { avcSlot })};
  const metrics = {mkvOutputTransfer:transfer,outputBytes:0,maxWriteChunkBytes:0,peakQueuedBytes:0};
  const writes = [];
  let cancelled = false;
  const dest = {requiresOwnedWriteBuffer:true, maximumWriteBytes:packed ? 1048576 : 262144,
    write(op){ const task = Promise.withResolvers(); writes.push({...op,task}); return task.promise; },
    async abort(){}, async close(){} };
  const writer = reuseCorrectedDirectMkvOutput(dest,transfer);
  const queue = createMkvOutputPipeline(writer,metrics,()=>{if(cancelled)throw new DOMException("Cancelled","AbortError");});
  return {transfer,metrics,writes,dest,writer,queue,cancel:()=>{cancelled=true;}};
}

test("banked HEVC packs into an idle half of the only allocation during the other half's write", async () => {
  const {queue,writer,writes,metrics,transfer}=trial(true,true);
  const base=2**32+21, block=262144, chunk=new Uint8Array(block);
  assert.throws(()=>writer.mkvSlot(),/bank/);
  await assert.rejects(writer.write(writer.mkvSlot(0).subarray(1)),/bank prefix/);
  for (let i=0;i<3;i++) await queue.write(base+i*block,chunk.fill(i+1));
  assert.equal(writes.length,1);
  assert.equal(metrics.queuedBytes,3*block);
  assert.equal(metrics.outputBytes,0);
  assert.throws(()=>writer.mkvSlot(0),/not available/);
  assert.equal(writer.mkvSlot(1).buffer,writes[0].data.buffer);
  const backpressure=queue.write(base+3*block,chunk.fill(4));
  assert.equal(metrics.queuedBytes,4*block);
  assert.equal(writes.length,1);
  assert.deepEqual([writes[0].data[0],writes[0].data.at(-1)],[1,2]);
  writes[0].task.resolve();
  await backpressure;
  assert.equal(writes.length,2);
  assert.equal(writes[1].position,base+2*block);
  assert.deepEqual([writes[1].data[0],writes[1].data.at(-1)],[3,4]);
  assert.throws(()=>writer.mkvSlot(1),/not available/);
  assert.equal(metrics.outputBytes,base+2*block);
  assert.equal(metrics.queuedBytes,2*block);
  await queue.write(base+4*block,chunk.subarray(0,43));
  writes[1].task.resolve();
  const seek=queue.write(12,chunk.subarray(0,7));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(writes[2].data.byteLength,43);
  writes[2].task.resolve();
  await seek;
  const done=queue.drain();
  assert.equal(writes[3].position,12);
  assert.equal(writes[3].data.byteLength,7);
  writes[3].task.resolve();
  await done; await writer.close();
  assert.ok(writes.every(w=>w.data.buffer===writes[0].data.buffer));
  assert.equal(metrics.outputBytes,base+4*block+43);
  assert.deepEqual([metrics.peakPendingOperations,metrics.pendingOperations,metrics.peakQueuedBytes,metrics.queuedBytes],[1,0,1048576,0]);
  assert.equal(transfer.banks.bytesDuringWrite,2*block+43);
  assert.equal(transfer.localPackedSlot.allocations,1);
  assert.ok(transfer.localPackedSlot.released);
});

test("banked cancellation or rejection never submits the prepared half or loses an error",async()=>{
  for (const reject of [false,true]) {
    const {queue,writer,writes,metrics,transfer,cancel}=trial(true,true);
    const chunk=new Uint8Array(262144);
    for (let i=0;i<3;i++) await queue.write(i*chunk.length,chunk);
    const blocked=queue.write(3*chunk.length,chunk);
    if (reject) writes[0].task.reject(new Error("disk error"));
    else { cancel(); writes[0].task.resolve(); }
    await assert.rejects(blocked,reject ? /disk error/ : /Cancelled/);
    if (reject) await assert.rejects(queue.drain(false),/disk error/);
    else await queue.drain(false);
    await writer.abort();
    assert.equal(writes.length,1);
    assert.equal(metrics.outputBytes,reject ? 0 : 524288);
    assert.equal(transfer.packing.discardedBytes,524288);
    assert.equal(metrics.queuedBytes,0);
    assert.ok(transfer.localPackedSlot.released);
  }
});

test("local HEVC packing snapshots four callbacks and locks one slot until the destination settles", async () => {
  const { queue, writer, metrics, transfer, writes } = trial(true);
  const native = new Uint8Array(262144), offset = 2**32+17;
  const slot = writer.mkvSlot();
  await assert.rejects(queue.write(0, new Uint8Array(262145)), RangeError);
  await assert.rejects(writer.write(native), /slot prefix/);
  for (let i=0; i<4; i++) {
    await queue.write(offset + i*native.length, native.fill(i+1));
    assert.equal(writes.length, i===3 ? 1 : 0);
    assert.equal(metrics.queuedBytes, (i+1)*native.length);
  }
  native.fill(7);
  assert.equal(writes[0].data.buffer, slot.buffer);
  assert.deepEqual([0,1,2,3].map(i=>writes[0].data[i*native.length]),[1,2,3,4]);
  assert.throws(()=>writer.mkvSlot(),/not available/);
  const tail = queue.write(offset+1048576, native.subarray(0,29));
  assert.equal(metrics.outputBytes,0);
  writes[0].task.resolve();
  await tail;
  assert.equal(metrics.outputBytes,offset+1048576);
  const seek = queue.write(16, native.subarray(0,3));
  assert.equal(writes[1].data.length,29);
  assert.equal(writes[1].position,offset+1048576);
  writes[1].task.resolve();
  await seek;
  const flush = queue.drain();
  assert.equal(writes[2].position,16);
  assert.ok(writes.every(w=>w.data.buffer === slot.buffer));
  writes[2].task.resolve();
  await flush;
  await writer.close();
  assert.equal(metrics.outputBytes,offset+1048576+29);
  assert.equal(transfer.packing.seeks,1);
  assert.equal(transfer.copiedBytes,1048576+32);
  assert.deepEqual(transfer.localPackedSlot,{capacityBytes:1048576,allocations:1,released:true});
  assert.throws(()=>writer.mkvSlot(),/not available/);
});

test("packed cancellation discards a tail; late rejection cannot reuse a pending slot", async () => {
  for (const fail of [false,true]) {
    const {queue,writer,cancel,writes,metrics,transfer} = trial(true);
    const chunk = new Uint8Array(262144);
    if (fail) {
      for (let i=0; i<4; i++) await queue.write(i*chunk.length,chunk);
      const next = queue.write(1048576,chunk);
      writes[0].task.reject(new Error("sink failed"));
      await assert.rejects(next,/sink failed/);
      await assert.rejects(queue.drain(false),/sink failed/);
    } else {
      await queue.write(0,chunk);
      cancel();
      await queue.drain(false);
      assert.equal(transfer.packing.discardedBytes,chunk.length);
    }
    await writer.abort();
    assert.equal(writes.length,fail ? 1 : 0);
    assert.equal(metrics.outputBytes,0);
    assert.equal(metrics.queuedBytes,0);
    assert.ok(transfer.localPackedSlot.released);
  }
});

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
