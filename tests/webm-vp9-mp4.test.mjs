import assert from "node:assert/strict";
import test from "node:test";
import { VP9_MP4_ID, requireVp9Mp4, vp9Mp4Preview, vp9Mp4Problem } from "../lib/webm-vp9-mp4.ts";
import { planMediaConversion } from "../lib/media-conversion-plan.ts";
import { publicProfilesFor } from "../lib/capability-registry.ts";
import { inspectSeekableMp4Timeline } from "../scripts/lib/mkv-mp4-timeline-boxes.mjs";

const video={mediaType:"video",codec:"VP9"},audio={mediaType:"audio",codec:"Opus",channels:1};
const webm=streams=>({container:"WebM",streams,metadataSignals:[]});
test("VP9/Opus stays opt-in, local, handle-only and checks every stream",()=>{
  assert.equal(vp9Mp4Preview.public,false);
  assert.ok(!publicProfilesFor("webm",true).some(p=>p.id===VP9_MP4_ID));
  for(const args of [["localhost","handle"],["127.0.0.1","handle"],["[::1]","handle"]]) requireVp9Mp4(...args);
  for(const args of [["localhost.invalid","handle"],["localhost","staged-handle"],["localhost","opfs-test"]])
    assert.throws(()=>requireVp9Mp4(...args));
  for(const tracks of [[video],[video,audio],[{...audio,channels:2},video]]){
    const src=webm(tracks);
    assert.equal(vp9Mp4Problem(src),null);
    const plan=planMediaConversion(vp9Mp4Preview,src);
    assert.deepEqual(plan.blockingReasons,[]);
    assert.ok(plan.streams.every(s=>s.action==="copy"));
  }
  for(const src of [null,{...webm([video]),container:"Matroska"},webm([]),webm([audio]),webm([video,video]),
    webm([video,audio,audio]),webm([{...video,codec:"VP8"}]),webm([video,{...audio,channels:6}]),
    webm([video,{...audio,codec:"Vorbis"}]),webm([video,{mediaType:"subtitle",codec:"WebVTT"}])])
    assert.match(vp9Mp4Problem(src),/VP9/);
});

test("seekable metadata reader rejects truncated boxes without reading media",async()=>{
  const bytes=Buffer.from("0000000866747970000001006d646174","hex");
  await assert.rejects(inspectSeekableMp4Timeline(async(at,n)=>bytes.subarray(at,at+n),bytes.length));
});
