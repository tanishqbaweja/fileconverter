import test from "node:test";
import assert from "node:assert/strict";
import { inspectMediaSource, MAX_MATROSKA_INSPECTION_BYTES } from "../lib/media-source-inspection.ts";
import { publicProfilesFor } from "../lib/capability-registry.ts";
import { mkvStartupNotice, initialMkvCopyProfile, initialMkvBatchProfile, planMediaConversion } from "../lib/media-conversion-plan.ts";
import { presentConversionError } from "../lib/conversion-error-presentation.ts";
import { replay } from "../scripts/lib/mkv-iso-clock-replay.mjs";

test("public Chrome picker: single, second batch item, explicit timing failure and fresh selection", async () => {
  const report = await replay("evidence/2026-12-21T11-20-10-253Z-mkv-avc-mp4.json",
    "b8dec949f191b9f0bf963b6fd1b57f95b10bc4012e6de2a29a507bc2d184a8d3");
  assert.equal(report.status, "passed-mkv-avc-probe-picker");
  assert.ok(report.staged.directReleaseAssets && !report.publicEngineReplacement);
  assert.equal(report.inputs[0].sha256, "bcba402731ed9bf2cc311df3ab311adcc3c35a300c81da2578bb579ceb063f52");
  const {picker, jobs: [job]} = report;
  assert.equal(picker.single.selectedFileBytes,33891532);
  assert.equal(picker.batch.selectedLocalPathCount,2);
  assert.equal(picker.initial,"");
  assert.equal(picker.batchNotice,"File 2: " + picker.notice);
  assert.match(picker.notice,/first 3 H.264 blocks fill the 2 MiB/);
  assert.equal(job.state,"rejected");
  assert.match(job.diagnostic,/Cannot preserve invalid or missing input timestamps/);
  assert.deepEqual(presentConversionError(job.diagnostic), {summary:job.summary,nativeDetail:job.diagnostic});
  assert.ok(job.empty && job.outputRemoved && picker.destinationReset);
  assert.equal(picker.recovered,"mkv-to-mp4-avc");
  assert.equal(report.conversions,0);
  assert.equal(report.pageTraffic.unexpected,0);
  assert.deepEqual(report.pageErrors,[]);
  assert.deepEqual(report.failures,[]);
  assert.equal(job.memory.incrementalPrivateMiB,142.16796875);
});

// Header grammar tests, not stress fixtures. Give the reader a real
// declared span while permitting it to read only bounded windows.
function element(hex,...parts) {
  const size = parts.reduce((n, part) => n + part.length, 0);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(0x10000000 + size);
  return Buffer.concat([Buffer.from(hex,"hex"), length, ...parts]);
}
const avc = (n=1) => element("ae",element("d7",Buffer.from([n])),
  element("83",Buffer.from([1])), element("86",Buffer.from("V_MPEG4/ISO/AVC")));
const block = (bytes, n=1, flags=0x80) => element("a3",Buffer.from([0x80 | n,0,0,flags]),Buffer.alloc(bytes));
async function inspect(blocks, tracks = [avc()]) {
  const doc = element("1a45dfa3", element("4282", Buffer.from("matroska")));
  const blob = new Blob([doc, element("18538067",element("1654ae6b",...tracks),element("1f43b675", ...blocks))]);
  const reads = [];
  const result = await inspectMediaSource({size:blob.size, slice(start,end) {
    reads.push([start,end]);
    return blob.slice(start,end);
  }}, "mkv");
  assert.equal(result.inspectedBytes, reads.reduce((n,[a,b]) => n+b-a,0));
  assert.ok(result.inspectedBytes <= MAX_MATROSKA_INSPECTION_BYTES);
  assert.ok(reads.length <= 25 && reads.slice(1).every(([a,b]) => b-a <= 23 && b <= blob.size));
  return { result, reads };
}

test("large opening H.264 blocks warn before ISO copy; payload total excludes audio and element headers", async () => {
  const {result} = await inspect([block(778444),block(467,2),block(672548),block(357,2),block(671953)]);
  assert.deepEqual(result.streams[0].avcStartup, {blocks:3, payloadBytes:2122945});
  assert.match(mkvStartupNotice([result]), /^The first 3 H.264 blocks fill the 2 MiB/);
  const publicMKV = publicProfilesFor("mkv");
  const ordinary = (await inspect([block(4096)])).result;
  assert.equal(mkvStartupNotice([ordinary]), null);
  assert.equal(initialMkvCopyProfile(publicMKV, ordinary, 34000000).id, "mkv-to-mp4-avc");
  assert.equal(initialMkvCopyProfile(publicMKV, result, 34000000).id,"mkv-to-mp4-avc");
  assert.equal(initialMkvBatchProfile(publicMKV, [ordinary,result], [{size:10000},{size:34000000}]).id,"mkv-to-mp4-avc");
  assert.equal(initialMkvBatchProfile(publicMKV,[ordinary,result],[{size:10000},{size:5388722602}]),null);
  assert.equal(initialMkvCopyProfile(publicMKV.filter(p=>p.id!=="mkv-to-mp4-avc"),result,34000000),null);
  assert.match(mkvStartupNotice([ordinary,result],"mkv-to-mp4-avc"),/^File 2:.*5 MB.*without re-encoding/);
  assert.doesNotMatch(mkvStartupNotice([result],"mkv-to-mov"),/5 MB/);
  assert.match(mkvStartupNotice([ordinary,result]), /^File 2: The first 3/);
  for (const id of ["mkv-to-mp4-avc","mkv-to-mov","mkv-to-3gp"]) {
    const plan = planMediaConversion(publicMKV.find(p => p.id===id), result);
    assert.deepEqual(plan.blockingReasons, []);
    assert.equal(plan.streams[0].action,"copy");
  }
});

test("track 127 is valid; an exact window warns and one byte below does not", async () => {
  const {result} = await inspect([block(2097152,127)], [avc(127)]);
  assert.match(mkvStartupNotice([result]), /^The first H.264 block fills/);
  const below = await inspect([block(2097151),block(65536,2)]);
  assert.equal(mkvStartupNotice([below.result]), null);
});

test("ordinary, laced, ambiguous, grouped and unrelated data do not create a timing diagnosis", async () => {
  for (const [blocks,tracks] of [
    [[block(30000),block(2100000)]],
    [[block(2100000,1,0x82)]],
    [[block(2100000)],[avc(),avc()]],
    [[element("a0",block(2100000))]],
    [[block(2100000,2)]],
    [[element("ec",Buffer.alloc(2100000))]],
  ]) {
    const {result,reads} = await inspect(blocks,tracks);
    assert.equal(mkvStartupNotice([result]),null);
    assert.deepEqual(reads,[[0,4096]]);
  }
  const bounded = await inspect([block(400000), ...Array.from({length:25},()=>block(64,2)),block(2000000)]);
  assert.equal(bounded.reads.length,24);
  assert.equal(mkvStartupNotice([bounded.result]),null);
});

test("known timing errors retain the exact technical diagnostic, unrelated errors stay untouched", () => {
  const diagnosis = "Cannot preserve invalid or missing input timestamps.";
  for (const text of [diagnosis, "codec frame size is not set | "+ diagnosis + " | Remux failed: Invalid data found when processing input",
    "H.264 startup decode timestamps could not be verified within the fixed packet, byte and timeline bounds."]) {
    const {summary,nativeDetail} = presentConversionError(text);
    assert.match(summary,/timing couldn’t be verified/);
    assert.equal(nativeDetail,text);
  }
  for (const text of ["Metadata: " + diagnosis,diagnosis + " from another application", "Remux failed"])
    assert.deepEqual(presentConversionError(text),{summary:text,nativeDetail:null});
});
