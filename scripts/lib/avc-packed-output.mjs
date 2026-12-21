import assert from "node:assert/strict";

export const groupedOrder=Object.freeze(["slot","packed","packed","slot","slot","packed","packed","slot"]);
export const groupedQuery="&mkv-direct=avc-packed";

// This is a separate private MKV destination. Leave the published AVC
// check's 256 KiB per write and per queue bounds intact.
export function checkPackedOutput(m) {
  const t=m.mkvOutputTransfer, p=t.pipeline;
  assert.equal(t.strategy,"copy");
  assert.ok(!t.avcSlot && !t.slotWorker && !t.borrowedBytes && !t.minimumReads);
  assert.deepEqual(t.localPackedSlot,{capacityBytes:1048576,allocations:1,released:true});
  assert.ok(t.packing.callbacks>p.completed && !t.packing.discardedBytes);
  assert.equal(t.packing.full+t.packing.tails,p.completed);
  assert.equal(p.completed,p.submitted);
  assert.equal(p.completedBytes,m.outputBytes);
  assert.equal(t.copiedBytes,m.outputBytes);
  assert.ok(p.readsDuringWrite>0);
  assert.deepEqual([m.activeWorkerCount,m.peakWasmMemoryBytes,m.sharedArrayBufferBytes],[1,33554432,4]);
  assert.deepEqual([m.peakPendingOperations,m.queuedBytes,m.pendingOperations],[1,0,0]);
  assert.ok(m.maxReadChunkBytes>0 && m.maxReadChunkBytes<=262144);
  assert.deepEqual([m.audioInputTransport.explicitAllocatedBufferBytes,m.audioInputTransport.peakInFlight,
    m.audioInputTransport.inFlight],[262144,1,0]);
  for(const key of ["maxWriteChunkBytes","peakQueuedBytes"]) assert.ok(m[key]>262144 && m[key]<=1048576,key);
}
