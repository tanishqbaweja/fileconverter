import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { checkWideJob, inspectWide, wideFiles, prefix } from "../scripts/report-avc-wide.mjs";
import { AVC_MP4_ID, AVC_MP4_LIMIT, AVC_WIDE_BASE, AVC_MP4_BASE,
  requireIsoClock, wideAvcProblem, mkvAvcSizeProblem } from "../lib/mkv-iso-clock-qualification.ts";

test("three high-rate saves match the reference and the 250 MiB whole-tree rule, not a release",async()=>{
  const data=await inspectWide();
  assert.ok(data.passed && !data.publicApproval);
  assert.deepEqual(data.rows.map(r=>r.peakMiB),[153.171875,164.84375,159.40625]);
  assert.deepEqual(data.rows.map(r=>r.valid),[1215,1737,2413]);
  assert.equal(data.session.peak.activeRound,null);
  assert.equal(data.session.peak.incrementMiB,347.2890625);
  for (const [ext,body] of Object.entries(wideFiles(data)))
    assert.equal(await readFile(prefix+"."+ext,"utf8"),body);
  const receipt=JSON.parse(await readFile(data.receipt));
  for (const change of [
    j=>j.validation.sha256="0".repeat(64),
    j=>j.metrics.mkvOutputTransfer.avcSlot.allocations++,
    j=>j.metrics.mkvOutputTransfer.pipeline.completed--,
    j=>j.metrics.peakQueuedBytes=262145,
    j=>j.storageAfter=1
  ]) {
    const job=structuredClone(receipt.jobs[1]);
    change(job);
    assert.throws(()=>checkWideJob(job,receipt.jobs[0]));
  }
});

test("the high-rate probe has its own private path and cannot change public admission", () => {
  assert.notEqual(AVC_WIDE_BASE,AVC_MP4_BASE);
  assert.match(AVC_WIDE_BASE,/^\/engines\/remux-qualification\//);
  const allowed=["avc-wide","localhost",AVC_MP4_ID,"handle"];
  assert.equal(requireIsoClock(...allowed),"avc-wide");
  for(const [i,value] of [[0,"wide"],[1,"example.com"],[2,"mkv-to-mov"],[2,"mkv-to-mp4-hevc"],[3,"opfs-test"]])
    assert.throws(()=>requireIsoClock(...allowed.with(i,value)));
  const video={mediaType:"video",codec:"H.264/AVC",avcStartup:{blocks:3,payloadBytes:2122945}};
  const source={streams:[video,{mediaType:"audio",codec:"AAC"}]};
  const files=[{size:5388722601}];
  assert.match(mkvAvcSizeProblem(files,[source]),/2 MiB timing window/);
  assert.equal(wideAvcProblem(files,[source]),null);
  assert.ok(wideAvcProblem([{size:AVC_MP4_LIMIT+1}],[source]));
  assert.ok(wideAvcProblem([...files,...files],[source,source]));
  for (const bad of [null,{streams:[]},{streams:[video,video]}, {streams:[{...video,codec:"HEVC"}]}])
    assert.ok(wideAvcProblem(files,[bad]));
  for (const [blocks,payloadBytes] of [[0,2122945],[8,2122945],[1,2097151],[3,5000000],[3,NaN]])
    assert.ok(wideAvcProblem(files,[{streams:[{...video,avcStartup:{blocks,payloadBytes}}]}]));
});
