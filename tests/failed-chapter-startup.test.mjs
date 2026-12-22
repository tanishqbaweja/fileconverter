import assert from "node:assert/strict";
import test from "node:test";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { createOwnedRuntimeScratch } from "../scripts/lib/owned-runtime-scratch.mjs";
import { verifyFailedChapterStartup } from "../scripts/lib/failed-chapter-startup.mjs";

test("zero-sample startup cleanup requires the current runtime, matching launches and fresh proof of absence",async()=>{
  const runtime=await createOwnedRuntimeScratch("mkv-static-delivery-");
  try {
    const browserBirth={pid:2000000001,parentPid:process.pid,createdAt:new Date().toISOString()};
    const serverLaunch={directory:runtime.directory,identity:{...browserBirth,pid:2000000002}};
    const launch=["--headless=new","--user-data-dir="+path.join(runtime.directory,"profile")];
    const browserCleanup={identity:browserBirth,status:"owned-observed-pids-absent",
      observedPids:[browserBirth.pid],observations:[{current:[]}]};
    const report={runtime:runtime.directory,browserBirth,browserCleanup,serverLaunch,launch,
      avcChapters:true,chapterSeries:"scale",failures:["startup failed"],conversions:0,
      memoryDiagnostic:{samples:0,peakCompleteTreePrivateBytes:null}};
    const absent=async()=>({matches:0,self:1});
    await assert.rejects(verifyFailedChapterStartup(report,runtime,absent));
    const record=(file,value)=>writeFile(path.join(runtime.directory,file),JSON.stringify(value),{flag:"wx"});
    await Promise.all([record("browser-launch.json",{identity:browserBirth,args:launch,windowsHide:true}),
      record("owned-production-server-launch.json",serverLaunch)]);
    const proof=await verifyFailedChapterStartup(report,runtime,absent);
    assert.equal(proof.acceptanceMetric,false);
    assert.deepEqual(proof.roots,[browserBirth.pid,serverLaunch.identity.pid]);
    for(const reason of [{conversions:1},{jobs:[{}]},{blank:{}},{failures:[]},{avcChapters:false},
      {chapterSeries:"recovery"},{runtime:"elsewhere"},{birthCleanup:{}},{launch:[]},
      {browserCleanup:{...browserCleanup,observations:[{current:[browserBirth]}]}},
      {memoryDiagnostic:{samples:1,peakCompleteTreePrivateBytes:1000}},
      {serverLaunch:{...serverLaunch,identity:{...serverLaunch.identity,pid:1001}}}])
      await assert.rejects(verifyFailedChapterStartup({...report,...reason},runtime,absent));
    for(const census of [null,{matches:0,self:0},{matches:1,self:1}])
      await assert.rejects(verifyFailedChapterStartup(report,runtime,async()=>census));
    if(process.platform==="win32") {
      const liveProbe=await verifyFailedChapterStartup(report,runtime);
      assert.deepEqual(liveProbe,proof);
    }
  } finally { await runtime.close(); }
});
