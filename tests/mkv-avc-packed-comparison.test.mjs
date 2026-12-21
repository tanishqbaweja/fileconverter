import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import {requireIsoClock,AVC_MP4_ID} from "../lib/mkv-iso-clock-qualification.ts";
import {checkPackedOutput} from "../scripts/lib/avc-packed-output.mjs";
import {inspectComparison,renderComparison,decidePacked,prefix} from "../scripts/report-avc-packed-comparison.mjs";

test("the grouped AVC trial is retired, including on local direct handles",()=>{
  for(const host of ["localhost","127.0.0.1","[::1]"]) {
    assert.throws(()=>requireIsoClock("avc-packed",host,AVC_MP4_ID,"handle"));
    assert.equal(requireIsoClock(undefined,host,AVC_MP4_ID,"handle"),false);
  }
  for(const args of [["example.org",AVC_MP4_ID,"handle"],["localhost","mkv-to-mov","handle"],
    ["localhost",AVC_MP4_ID,"staged-handle"],["localhost","mkv-to-mp4","handle"]])
    assert.throws(()=>requireIsoClock("avc-packed",...args));
});

test("replay eight matched browser runs, packets, memory, and qualification thresholds",async()=>{
  const result=await inspectComparison();
  assert.ok(result.advance && !result.publicApproval);
  assert.equal(result.wins,4);
  for(const [ext,body] of Object.entries(renderComparison(result)))
    assert.equal(await readFile(new URL("../"+prefix+"."+ext,import.meta.url),"utf8"),body);
  const altered=diff=>result.rows.map(r=>r.writer==="packed"?{...r,...diff}:r);
  for(const diff of [{elapsedMs:3000},{incrementalPrivateMiB:result.slotPeak+0.01},{completed:649}])
    assert.equal(decidePacked(altered(diff)).advance,false);
  assert.throws(()=>decidePacked(result.rows.slice(1)));
  const {metrics:m}=JSON.parse(await readFile(new URL("../"+result.file,import.meta.url))).jobs[1];
  for(const diff of [{maxWriteChunkBytes:1048577},{peakQueuedBytes:1048577},{maxReadChunkBytes:262145},
    {peakPendingOperations:2},{peakWasmMemoryBytes:33554433},{mkvOutputTransfer:{...m.mkvOutputTransfer,
      localPackedSlot:{...m.mkvOutputTransfer.localPackedSlot,released:false}}}])
    assert.throws(()=>checkPackedOutput({...m,...diff}));
});
