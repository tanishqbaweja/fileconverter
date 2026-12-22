import assert from "node:assert/strict";
import test from "node:test";
import { VP9_MP4_ID, requireVp9Mp4, vp9Mp4Preview, vp9Mp4Problem } from "../lib/webm-vp9-mp4.ts";
import { planMediaConversion } from "../lib/media-conversion-plan.ts";
import { publicProfilesFor } from "../lib/capability-registry.ts";
import { inspectSeekableMp4Timeline } from "../scripts/lib/mkv-mp4-timeline-boxes.mjs";
import { auditControls } from "../scripts/report-webm-vp9-mp4.mjs";
import { checkContent } from "../scripts/lib/check-webm-vp9-mp4.mjs";
import { verifyVp9Build } from "../scripts/lib/stage-webm-vp9-mp4.mjs";
import { readFile } from "node:fs/promises";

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
    assert.deepEqual(plan.streams.map(s=>s.action),tracks.map(t=>t===video?"copy":"re-encode"));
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

test("replay all private VP9 controls: a completed save is not a fidelity pass",async()=>{
  const rows=await auditControls();
  assert.deepEqual(rows.map(r=>r.verified),[false,false,false]);
  const {build}=JSON.parse(await readFile(new URL("../evidence/2026-12-22-webm-vp9-alac-build.json",import.meta.url)));
  await verifyVp9Build(build);
  for(const key of ["--enable-decoder=opus","--enable-encoder=alac"])
    await assert.rejects(verifyVp9Build({...build,config:build.config.filter(f=>f!==key)}));
});

test("exact signed PCM equality is mandatory even with correct payloads and trim",()=>{
  const video=Array.from({length:48},(_,i)=>({data_hash:"SHA256:"+"a".repeat(64),
    pts_time:i/24,dts_time:i/24,duration_time:1/24}));
  const audio=Array.from({length:24},(_,i)=>({pts_time:i/12,dts_time:i/12,duration_time:1/12}));
  const picture={width:320,height:180,profile:"Profile 0"};
  const sound={channels:1,sample_rate:"48000",tags:{language:"eng"}};
  const before={tracks:[video,[]],summary:{streams:[picture,sound],packets:[48,101],hashes:["video","reference"],
    sha256:"c9fec8b3f22a15753d96bd4e5ede97131f3f85df2fbc9a97bc6d5af8e00edb35"}};
  const after={tracks:[video,audio],summary:{packets:[48,24],hashes:["video","reference"],
    sha256:"mp4",format:{format_name:"mp4"},streams:[{...picture,codec_tag_string:"vp09",codec_name:"vp9"},
      {...sound,codec_tag_string:"alac",codec_name:"alac",duration:"2.000000"}]}};
  checkContent(before,after);
  after.summary.streams[1].channels=2;
  assert.throws(()=>checkContent(before,after));
  after.summary.streams[1].channels=1;
  after.summary.hashes[1]="different";
  assert.throws(()=>checkContent(before,after),/different/);
  after.summary.hashes[1]="reference";
  audio.at(-1).duration_time=3999/48000;
  assert.throws(()=>checkContent(before,after),/95999/);
});
