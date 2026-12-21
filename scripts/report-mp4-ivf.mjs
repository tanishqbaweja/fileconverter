import { render } from "./report-mobile-m4v.mjs";
import assert from "node:assert/strict";
import { readFile,writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { checkRun, formula, sha } from "./lib/public-stress-measurements.mjs";
import { summarizeProtectedWindow } from "./lib/mkv-protected-repeat-contract.mjs";

const MiB = 1048576, id = "mp4-to-ivf";
const read = name => readFile(new URL("../evidence/"+name,import.meta.url));
export const stems = {"vp9":"2026-12-21T15-16-51-434Z-mp4-to-ivf-stress","av1":"2026-12-21T15-24-15-224Z-mp4-to-ivf-stress"};
const inputs = [
  ["2026-12-21T15-15-21-287Z-mp4-ivf-control.json","09b9a2ad5627745ed05d2a08c05ed2f94161527a80b01b153584e79e52cfecd9","control"],
  ["2026-12-21T15-16-51-434Z-mp4-ivf-repeat.json","24a1839d5602e11a5fb6b3a138e0ead568d1dc12b608053c4c2701ad2f044d36","repeat"],
  ["2026-12-21T15-20-05-707Z-mp4-ivf-recovery.json","f1c1f143e8ec3397e3c08b85b4f5f6694a2b977aa1e7c541d98022c3f0b855a3","recovery"],
  ["2026-12-21T15-24-15-224Z-mp4-ivf-av1.json","52d200b0d1f6e40c9ab8a16d385532da22026f4fa47b3168a54d764af224c25a","av1"],
  ["2026-12-21T15-27-37-101Z-mp4-ivf-av1-recovery.json","be9f7af79a574e535743d04ea363c6f38f450158511180b31b0add66b1db6c3b","av1-recovery"],
];

export function verifyVideo(source,job) {
  const v = job.validation,m = job.metrics,origin = source.probe.streams[0];
  assert.equal(job.profileId,id);
  assert.equal(job.state,"complete");
  assert.equal(job.selection.selectedFileBytes,source.bytes);
  assert.equal(job.selection.contentPayloadsSent,0);
  assert.ok(job.binding.uniquePhysicalMatch && !job.binding.convertedCopyCreated && !job.binding.nativeConversionUsed);
  assert.match(job.plan,/COPY[\s\S]*EXCLUDE[\s\S]*AAC/);
  assert.ok(job.warnings.some(w=>/Audio cannot be represented by IVF/.test(w)));
  assert.deepEqual(source.probe.streams.map(s=>s.codec_name),[source.codec,"aac"]);
  assert.ok(["vp9","av1"].includes(source.codec));
  assert.equal(source.probe.format.tags.major_brand,"isom");
  assert.equal(v.probe.format.format_name,"ivf");
  assert.equal(v.probe.streams.length,1);
  assert.equal(Number(v.probe.format.size),m.outputBytes);
  for (const field of ["codec_name","width","height","pix_fmt","r_frame_rate","nb_read_packets"])
    assert.equal(v.probe.streams[0][field],origin[field]);
  assert.ok(Math.abs(Number(v.probe.format.duration)-source.seconds)<0.001);
  assert.equal(v.ivf.fourcc,source.codec==="av1"?"AV01":"VP90");
  assert.equal(v.ivf.rate/v.ivf.scale,24);
  assert.equal(v.ivf.count,source.seconds*24);
  assert.equal(v.ivf.count,Number(origin.nb_read_packets));
  assert.equal(m.outputBytes,32+v.ivf.count*12+v.ivf.payloadBytes);
  for (const key of ["frames","packets"]) {
    assert.match(v[key],/^[a-f0-9]{64}$/);
    assert.equal(v[key],source[key],key);
  }
  assert.ok(m.maxReadChunkBytes<=262144 && m.maxWriteChunkBytes<=262144 && m.peakQueuedBytes<=262144);
  const reader=m.audioInputTransport, life=m.mkvInputLifecycle;
  assert.ok(life.opened && life.released===life.opened && !life.releaseFailures);
  assert.deepEqual([reader.strategy,reader.explicitBufferAllocations,reader.explicitAllocatedBufferBytes,
    reader.peakInFlight,reader.inFlight],["persistent-byob",1,262144,1,0]);
}

async function replay([name,pin,mode]) {
  const raw = await read(name);
  assert.equal(sha(raw),pin);
  const r=JSON.parse(raw);
  assert.equal(r.status,"passed-mp4-ivf-"+mode);
  assert.deepEqual([r.forbiddenRequests,r.pageErrors,r.failures],[[],[],[]]);
  assert.ok(r.headless && r.windowsHide && r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  assert.ok(r.blank.stable && r.loaded.stable);
  assert.equal(r.archive.file,"evidence/"+name.replace(".json","-native.json.gz"));
  const archive=await read(r.archive.file.slice(9));
  assert.equal(sha(archive),r.archive.sha256);
  const samples=JSON.parse(gunzipSync(archive,{maxOutputLength:64*MiB}));
  assert.equal(samples.length,r.observer.sequence);
  assert.ok(!r.observer.processNameOrSandboxExclusions && !r.observer.memoryFormulaChanged);
  const control=mode==="control";
  if (control) {
    assert.ok(r.blockedH264 && r.incompatible.codec==="h264");
    assert.deepEqual(r.sources.map(s=>s.codec),["vp9","av1"]);
  } else assert.ok(r.sources.length===1 && r.sources[0].bytes>=128*MiB);
  assert.deepEqual(r.jobs.map(j=>j.action),control ? ["save","save"] :
    mode.endsWith("recovery") ? ["fresh","cancel","save","reject","save"] : ["save","save","save"]);
  const rows=r.jobs.map((j,i)=>{
    const source=r.sources[control?i:0],m=j.metrics;
    assert.ok(j.outputRemoved && j.after.stable);
    assert.equal(j.cleanupAboveIdleMiB,(j.after.privateBytes-r.loaded.privateBytes)/MiB);
    assert.ok(j.cleanupAboveIdleMiB<=96);
    const memory=summarizeProtectedWindow(samples,{start:j.start,end:j.end},r.blank.privateBytes);
    assert.deepEqual(j.memory,memory);
    assert.ok(memory.validSamples && !memory.unavailableSamples);
    const rss=samples.filter(s=>Date.parse(s.timestamp)>=j.start && Date.parse(s.timestamp)<=j.end).map(s=>s.rssBytes);
    const common={action:j.action,state:j.state,elapsedMs:j.end-j.start,engineMs:m.elapsedMs,
      peakPrivateBytes:memory.peak.privateBytes,peakRssBytes:Math.max(...rss),
      incrementalPrivateMiB:memory.incrementalPrivateMiB,conversionOnlyPrivateMiB:(memory.peak.privateBytes-r.loaded.privateBytes)/MiB,
      cleanupAboveIdleMiB:j.cleanupAboveIdleMiB,cleanupPrivateBytes:j.after.privateBytes,samples:memory.validSamples,removed:true};
    assert.deepEqual([m.pendingOperations,m.queuedBytes],[0,0]);
    if (j.action==="cancel" || j.action==="reject") {
      assert.equal(j.state,j.action==="cancel"?"cancelled":"error");
      assert.ok(j.emptyOrAbsent);
      if (j.action==="cancel") assert.ok(j.acknowledged>=MiB);
      else assert.match(j.error,/destination rejected a bounded write/i);
      return common;
    }
    verifyVideo(source,j);
    const { peakPendingOperations,peakQueuedBytes,maxReadChunkBytes,maxWriteChunkBytes,peakWasmMemoryBytes,
      sharedArrayBufferBytes,activeWorkerCount }=m;
    return {...common,sourceBytes:source.bytes,outputBytes:m.outputBytes,validationBytes:Number(j.validation.probe.format.size),
      sha256:j.validation.sha256,peakPendingOperations,peakQueuedBytes,maxReadChunkBytes,maxWriteChunkBytes,peakWasmMemoryBytes,
      sharedArrayBufferBytes,activeWorkerCount};
  });
  return {r,rows,receipt:{file:name,sha256:pin,archive:r.archive}};
}

export async function reportForIvf() {
  const sessions=[];
  for (const input of inputs) sessions.push(await replay(input));
  const [control,vp9,vp9Fresh,av1,av1Fresh]=sessions;
  assert.equal(new Set(sessions.map(s=>s.r.browserBirth.createdAt)).size,5);
  for(const {r} of sessions) {
    assert.deepEqual(r.browser,control.r.browser);
    for (const [key,value] of Object.entries(control.r.sourcePins))
      if (key!=="scripts/check-mkv-publication-hold.mjs" && key!=="scripts/lib/check-mp4-ivf.mjs")
        assert.equal(r.sourcePins[key],value,key);
  }
  return [build("vp9",vp9,vp9Fresh),build("av1",av1,av1Fresh)];

  function build(codec,primary,fresh) {
    const s=primary.r.sources[0],video=s.probe.streams[0];
    assert.equal(s.codec,codec);
    assert.deepEqual(s,fresh.r.sources[0]);
    assert.equal(s.seconds,codec==="vp9"?60:360);
    const all=[...primary.rows,...fresh.rows];
    for (const row of all.filter(j=>j.state==="complete")) checkRun(row,primary.rows[0],s.bytes);
    return {profileId:id,browser:primary.r.browser.version,limitMiB:250,formula,passed:true,
      incrementalPrivateMiB: Math.max(...all.map(j=>j.incrementalPrivateMiB)),
      source:{codec,bytes:s.bytes,sha256:s.sha256,frames:s.frames,packets:s.packets,
        pictures:s.seconds*24,frameRate:video.r_frame_rate,dimensions:[video.width,video.height]},
      checks:{processTreePrivateMemory:true,repeatableOutputHash:true,pendingOperations:true,queuedBytes:true,
        readChunkBytes:true,writeChunkBytes:true,wasmMemoryBytes:true,cleanupRecovery:true,
        packetIdentityAfterPermittedFraming:true,decodedFrameIdentity:true,allTimestamps:true,cancellation:true,writeFailure:true},
      headless:true,directDirectoryAdapter:true,conversion:"stream-copy",audioExcluded:true,
      cleanupRecoveryLimitMiB:96,blankBaseline:primary.r.blank,loadedIdle:primary.r.loaded,
      cleanBlank:fresh.r.blank,cleanLoaded:fresh.r.loaded,runs:primary.rows,additional:fresh.rows,
      receipts:[control.receipt,primary.receipt,fresh.receipt]};
  }
}

export function renderIvf(report) {
  const codec=report.source.codec.toUpperCase();
  assert.ok(["VP9","AV1"].includes(codec));
  return render(report,{title:"MP4 to IVF: "+codec,heading:codec+" video from MP4 to IVF",
    detail:"Every one of the "+report.source.pictures+" pictures decoded identically; frame boundaries and all 24 fps timestamps checked. " +
      (codec==="AV1" ? "AV1 packet bytes match after adding temporal delimiters." : "VP9 compressed packet bytes match exactly.") +
      " IVF has no audio; the AAC track and MP4 container metadata were excluded."});
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  assert.ok(["--write","--check"].includes(process.argv[2]));
  for (const report of await reportForIvf()) {
    const files=renderIvf(report), stem=stems[report.source.codec];
    for(const [suffix,body] of Object.entries(files)) {
      if(process.argv[2]==="--write") await writeFile(new URL("../evidence/"+stem+"."+suffix,import.meta.url),body,{flag:"wx"});
      else assert.equal(await read(stem+"."+suffix).then(b=>b.toString()),body);
    }
    console.log(JSON.stringify({stem,sha:sha(files.json),peak:report.incrementalPrivateMiB,bytes:report.source.bytes}));
  }
}
