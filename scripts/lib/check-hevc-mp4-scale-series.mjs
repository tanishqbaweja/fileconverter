import assert from "node:assert/strict";
import path from "node:path";
import { bindScalingMkvOutputValidationBacking } from "./opfs-output-validation-backing.mjs";
import { selectOwnedLocalBrowserFile } from "./select-owned-local-browser-file.mjs";
import { checkHevcIsoSeries } from "./check-hevc-mov-repeats.mjs";
import { checkHevcSlot } from "./check-hevc-mp4.mjs";
import { packedHevcQuery } from "./stage-hevc-mp4.mjs";
import { verifyFirstScale } from "./hevc-mp4-scale-evidence.mjs";
import { hashLocalFile } from "./linux-mkv-scale.mjs";

export const scale5 = Object.freeze({
  file:"evidence/2026-12-21T14-34-33-636Z-mkv-hevc-mp4-packed-5gb.json",
  pin:"364fb40f7ccb6d6cce7480348c6e2a8e375bf2797347047fc1cb83299160bfbc",
});

export function sameScaleSession(control, report) {
  assert.deepEqual(report.originalBefore,control.originalBefore);
  assert.deepEqual(report.staged.build,control.staged.build);
  assert.deepEqual(report.packedOriginal,control.packedOriginal);
  assert.notEqual(report.browserBirth.createdAt,control.browserBirth.createdAt);
  assert.deepEqual(report.browser,control.browser);
  assert.deepEqual(report.control,control.control);
  assert.deepEqual(report.fixture.reference,control.fixture.reference);
  assert.equal(report.fixture.sha256,control.fixture.sha256);
  for (const [key, pin] of Object.entries(control.sourcePins)) {
    if (/^(?:app|workers|lib)\//.test(key) || ["scripts/lib/windows-census-monitor.mjs",
      "scripts/lib/opfs-output-validation-backing.mjs","scripts/lib/mkv-mp4-timeline-boxes.mjs",
      "scripts/lib/chromium-burst-role-witness.mjs"].includes(key)) assert.equal(report.sourcePins[key],pin,key);
  }
}

// Only the real worker's destination can reject the write. No command
// changes bytes, overrides the browser quota or simulates a successful save.
export function rejectPackedWrite(origin) {
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin) || globalThis.location.origin !== origin)
    throw new Error("Only permitted for a local writer");
  const prototype = globalThis.FileSystemWritableFileStream.prototype;
  const original = prototype.write;
  let next = 0;
  prototype.write = async function (op) {
    const data = op instanceof Uint8Array ? op : op.data;
    const position = op instanceof Uint8Array ? next : op.position ?? next;
    if (!Number.isSafeInteger(position) || position!==next || !(data.byteLength>0 && data.byteLength<=1048576))
      throw new Error("Invalid packed write extent");
    if (next >= 2**32) {
      prototype.write = original;
      throw new Error("The destination rejected a bounded write at byte " + next + ".");
    }
    await original.call(this,op);
    next += data.byteLength;
  };
  return 2**32;
}

export function verifyPackedInterruption(job, bytes) {
  const m = job.metrics, t = m.mkvOutputTransfer, pipe = t.pipeline;
  assert.ok(job.emptyOrAbsent && m.outputBytes>=2**32 && m.outputBytes<bytes);
  assert.equal(pipe.completedBytes,m.outputBytes);
  assert.ok(pipe.completed>0 && !t.avcSlot && !t.borrowedBytes && !t.slotWorker);
  assert.deepEqual(t.localPackedSlot,{capacityBytes:1048576,allocations:1,released:true});
  assert.deepEqual([m.peakPendingOperations,m.pendingOperations,m.queuedBytes],[1,0,0]);
  assert.deepEqual([m.peakWasmMemoryBytes,m.sharedArrayBufferBytes,m.activeWorkerCount],[25165824,4,1]);
  assert.ok(m.maxReadChunkBytes>0 && m.maxReadChunkBytes<=262144);
  assert.ok(m.maxWriteChunkBytes>0 && m.maxWriteChunkBytes<=1048576 && m.peakQueuedBytes<=1048576);
  assert.ok(m.mkvInputLifecycle.opened && m.mkvInputLifecycle.opened===m.mkvInputLifecycle.released &&
    !m.mkvInputLifecycle.releaseFailures);
  if (job.action==="reject") {
    assert.equal(job.state,"error");
    assert.equal(job.rejectAt,2**32);
    assert.equal(job.error,"The destination rejected a bounded write at byte " + m.outputBytes + ".");
    assert.ok(m.outputBytes<job.rejectAt+1048576);
    assert.equal(pipe.submitted,pipe.completed+1);
    assert.ok(t.copiedBytes>m.outputBytes && t.copiedBytes<=m.outputBytes+1048576);
  } else {
    assert.equal(job.action,"cancel");
    assert.equal(job.state,"cancelled");
    assert.ok(job.acknowledged>=2**32 && job.acknowledged<=m.outputBytes);
    assert.equal(pipe.submitted,pipe.completed);
    assert.equal(t.copiedBytes,m.outputBytes);
  }
}

export async function checkHevcScaleSeries(context) {
  const {runtime,report,baseURL} = context;
  const {file,pin} = scale5;
  const {report:control} = await verifyFirstScale(file,pin);
  sameScaleSession(control,report);
  const input = path.join(runtime.directory,"within-test-scaled-hevc.mkv");
  assert.equal(report.packedHevc,"5gb-series");
  const scale = {
    async select(page) {
      const info = await selectOwnedLocalBrowserFile(page,input,runtime.directory);
      assert.equal(info.selectedFileBytes,report.fixture.bytes);
      return info;
    },
    async arm(page,worker) {
      const origin = new URL(baseURL).origin;
      assert.equal(page.url(),origin+packedHevcQuery);
      assert.equal(new URL(worker.url()).origin,origin);
      const limit = await worker.evaluate(rejectPackedWrite,origin);
      assert.equal(limit,2**32);
      return limit;
    },
    checkStop: verifyPackedInterruption,
  };
  await checkHevcIsoSeries(context,false,{
    file,pin,prior:control.fullJob,query:packedHevcQuery,name:"within-test-scaled-hevc.mp4",
    profileId:"mkv-to-mp4-hevc",bind:bindScalingMkvOutputValidationBacking,
    checkSlot:m=>checkHevcSlot(m,true),scale,
  });
  report.sourceAfter = await hashLocalFile(input);
  assert.equal(report.sourceAfter,report.fixture.sha256);
}
