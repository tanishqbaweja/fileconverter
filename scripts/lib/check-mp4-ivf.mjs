// Only the production browser emits IVF. Native tools produce synthetic MP4
// inputs and independently inspect the resulting file in its actual backing.
import assert from "node:assert/strict";
import path from "node:path";
import { open,stat } from "node:fs/promises";
import { inspectStressHostMemory } from "./host-memory-preflight.mjs";
import { checkVideoExtraction,digest,native,probe,videoHash } from "./check-mobile-video.mjs";
import { selectOwnedLocalBrowserFile } from "./select-owned-local-browser-file.mjs";

const root = path.resolve(import.meta.dirname,"../..");


async function payloadHash(runtime,file,codec) {
  if (codec==="vp9") return videoHash(runtime,file,false);
  const result = await native(runtime,"ffmpeg",["-nostdin","-xerror","-i",file,
    "-map","0:v:0","-c:v","copy","-bsf:v","av1_metadata=td=insert","-f","hash","-hash","sha256","-"]);
  assert.match(result,/^SHA256=[a-f0-9]{64}$/);
  return result.slice(7);
}

export async function prepareMp4Ivf(runtime,report,mode) {
  const small = mode==="control" || mode==="picker";
  report.sources = [];
  const largeAv1 = mode==="av1";
  for (const codec of small ? ["vp9","av1","h264"] : [largeAv1 ? "av1" : "vp9"]) {
    const seconds = small ? 4 : largeAv1 ? 360 : 60;
    const size = small ? "640x360" : "1920x1080";
    const name = "within-test-ivf-"+codec+".mp4";
    const target = path.join(runtime.directory,name);
    const recipe = ["-nostdin","-n",...(largeAv1 ? ["-stream_loop","89"] : []),
      ...(codec==="av1" ? ["-i","fixtures/media/av1-opus-source.mkv"] :
      ["-f","lavfi","-i","testsrc2=size="+size+":rate=24:duration="+seconds]),
      "-f","lavfi","-i","sine=frequency=659:sample_rate=48000:duration="+seconds,
      "-map","0:v:0","-map","1:a:0","-map_metadata","-1",
      ...(codec==="vp9" ? ["-c:v","libvpx-vp9","-deadline","realtime","-cpu-used","8",
        "-row-mt","0","-tile-columns","1","-threads:v","2","-b:v","30M","-minrate","30M",
        "-maxrate","30M","-bufsize","15M","-undershoot-pct","0","-overshoot-pct","0","-g","48","-pix_fmt","yuv420p"] :
        codec==="av1" ? ["-c:v","copy"] : ["-c:v","libx264","-threads:v","1","-preset","ultrafast"]),
      // The MKV test pattern has a millisecond clock and a longer audio
      // track. Set the synthetic input's continuous clock before MP4 muxing.
      ...(largeAv1 ? ["-bsf:v","setts=pts=N*1000:dts=N*1000:duration=1000:time_base=1/24000:prescale=1",
        "-video_track_timescale","24000"] : []),
      "-c:a","aac","-b:a","96k","-fflags","+bitexact","-movflags","+faststart","-f","mp4"];
    const args = recipe.map(a=>a.startsWith("fixtures/") ? path.join(root,a) : a);
    await native(runtime,"ffmpeg",[...args,target]);
    const source={name,container:"mp4",codec,seconds,recipe,bytes:(await stat(target)).size,probe:await probe(runtime,target)};
    assert.deepEqual(source.probe.streams.map(s=>s.codec_name),[codec,"aac"]);
    assert.equal(Number(source.probe.streams[0].nb_read_packets),seconds*24);
    if (!small) {
      assert.equal(Number(source.probe.streams[0].duration),seconds);
      assert.equal(source.probe.streams[0].avg_frame_rate,"24/1");
    }
    source.sha256=await digest(target);
    if (codec==="h264") {report.incompatible=source;continue;}
    if (!small) assert.ok(source.bytes>=128*1048576 && source.bytes<256*1048576);
    source.packets=await payloadHash(runtime,target,codec);
    source.frames=await videoHash(runtime,target,true);
    report.sources.push(source);
  }
  report.preLaunch=await inspectStressHostMemory();
  assert.ok(report.preLaunch.safeToStart);
}

export async function inspectIvf(reader, source, size) {
  const bytes = Buffer.alloc(32), video=source.probe.streams[0];
  const read = async (pos,n)=>{
    assert.ok(pos+n<=size);
    assert.equal((await reader.read(bytes,0,n,pos)).bytesRead,n);
  };
  await read(0,32);
  assert.equal(bytes.toString("ascii",0,4),"DKIF");
  assert.equal(bytes.readUInt16LE(4),0);
  assert.equal(bytes.readUInt16LE(6),32);
  const fourcc=bytes.toString("ascii",8,12);
  assert.equal(fourcc,source.codec==="vp9"?"VP90":"AV01");
  assert.deepEqual([bytes.readUInt16LE(12),bytes.readUInt16LE(14)],[video.width,video.height]);
  const rate=bytes.readUInt32LE(16), scale=bytes.readUInt32LE(20), count=bytes.readUInt32LE(24);
  assert.ok(rate>0 && scale>0);
  assert.equal(rate/scale,24);
  assert.equal(count,source.seconds*24);
  let offset=32;
  for (let i=0;i<count;i++) {
    await read(offset,12);
    const length=bytes.readUInt32LE(0);
    assert.ok(length>0 && offset+12+length<=size);
    assert.equal(bytes.readBigUInt64LE(4),BigInt(i));
    offset+=12+length;
  }
  assert.equal(offset,size);
  return { fourcc, rate, scale, count, payloadBytes:size-32-count*12 };
}

async function validate(runtime,source,job,file) {
  assert.ok(job.warnings.some(w=>/Audio cannot be represented by IVF/.test(w)));
  const v=job.validation={probe:await probe(runtime,file),sha256:await digest(file)};
  assert.equal(v.probe.format.format_name,"ivf");
  assert.equal(v.probe.streams.length,1);
  assert.equal(Number(v.probe.format.size),job.metrics.outputBytes);
  const reader=await open(file,"r");
  try { v.ivf=await inspectIvf(reader,source,job.metrics.outputBytes); }
  finally { await reader.close(); }
  for (const key of ["codec_name","width","height","pix_fmt","r_frame_rate","nb_read_packets"])
    assert.equal(v.probe.streams[0][key],source.probe.streams[0][key],key);
  assert.ok(Math.abs(Number(v.probe.format.duration)-source.seconds)<0.001);
  v.packets=await videoHash(runtime,file,false);
  assert.equal(v.packets,source.packets,"Compressed payload mismatch after permitted AV1 framing");
  v.frames=await videoHash(runtime,file,true);
  assert.equal(v.frames,source.frames,"Decoded video mismatch");
}

export async function checkMp4Ivf(context) {
  const { page,runtime,report } = context;
  const expectedPlan=/temporal-delimiter|packet-copied byte-for-byte into IVF/i;
  if (context.mobile==="picker") {
    assert.equal(page.url(),context.baseURL+"/");
    assert.equal(await page.evaluate(()=>Boolean(window.__WITHIN_TEST__)),false);
    const search=page.getByRole("searchbox",{name:"Search supported formats",exact:true});
    await search.fill("mp4-to-ivf");
    const card=page.locator('#catalogue-results article[data-profile-id="mp4-to-ivf"]');
    report.catalogue=await card.innerText({timeout:10000});
    assert.match(report.catalogue,/AV1 ≤ 148,917,852 B · VP9 ≤ 170,007,911 B/);
    assert.doesNotMatch(report.catalogue,/VP8/);
    report.publicPicker=[];
    for (const source of [...report.sources,report.incompatible]) {
      const selection=await selectOwnedLocalBrowserFile(page,path.join(runtime.directory,source.name),runtime.directory);
      const inspection=page.getByTestId("media-inspection-status");
      await inspection.getByText(/bounded local header reads/).filter({hasText:source.name}).waitFor({state:"attached",timeout:10000});
      const select=page.getByTestId("format-select");
      const offered=await select.locator('option[value="mp4-to-ivf"]').count();
      assert.equal(offered,source.codec==="h264" ? 0 : 1);
      const result={codec:source.codec,selection,offered:!!offered};
      if (offered) {
        await select.selectOption("mp4-to-ivf");
        const plan=page.getByTestId("media-conversion-plan");
        await plan.getByText(expectedPlan).first().waitFor({state:"attached",timeout:7000});
        result.plan=await plan.innerText();
        assert.match(result.plan,/AAC/);
        assert.match(result.plan,/exclude/i);
        assert.ok(await page.getByTestId("convert-button").isDisabled(),"No destination selected");
      }
      report.publicPicker.push(result);
    }
    await page.goto(context.baseURL + "/?test=1&directory=1");
  }
  if (report.incompatible) {
    await page.waitForFunction(()=>window.__WITHIN_TEST__?.getState().workerStatus==="ready");
    const input=path.join(runtime.directory,report.incompatible.name);
    await selectOwnedLocalBrowserFile(page,input,runtime.directory);
    await page.getByTestId("format-select").selectOption("mp4-to-ivf");
    await page.getByTestId("media-conversion-plan").getByText(/MP4 to IVF requires AV1 or VP9/).first()
      .waitFor({state:"attached",timeout:10000});
    assert.ok(await page.getByTestId("convert-button").isDisabled());
    report.blockedH264=true;
    await page.goto(context.baseURL + "/?test=1&directory=1");
  }
  return checkVideoExtraction(context.mobile==="picker" ? {...context,mobile:"control"} : context,
    {extension:"ivf",validate,expectedPlan});
}
