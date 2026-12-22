// No native rows is never a passing browser result. A failed startup
// still owns the fixture: independently prove the disposable tree is idle
// before asking the original runtime handle to remove it.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

async function references(name,roots) {
  assert.equal(process.platform,"win32");
  assert.match(name,/^mkv-static-delivery-[a-zA-Z0-9]{6}$/);
  assert.ok(roots.length===2 && roots.every(pid=>Number.isSafeInteger(pid) && pid>0));
  const command=`$ErrorActionPreference='Stop'
$roots=@(${roots.join(",")})
$rows=@(Get-CimInstance Win32_Process)
$live=@($rows | Where-Object { $_.ProcessId -ne $PID -and
  ($_.ProcessId -in $roots -or $_.ParentProcessId -in $roots -or $_.CommandLine -like '*${name}*') })
$self=@($rows | Where-Object { $_.ProcessId -eq $PID -and $_.ParentProcessId -eq ${process.pid} })
ConvertTo-Json -Compress -InputObject @{matches=$live.Count;self=$self.Count}`;
  const {stdout}=await promisify(execFile)("powershell.exe",
    ["-NoProfile","-NonInteractive","-Command",command],
    {windowsHide:true,timeout:15000,maxBuffer:4096});
  return JSON.parse(stdout);
}

export async function verifyFailedChapterStartup(report,runtime,inspect=references) {
  const {browserBirth,serverLaunch,browserCleanup}=report;
  assert.ok(report.avcChapters && report.chapterSeries==="scale" && report.failures.length>0);
  assert.ok(!report.blank && !report.jobs?.length && !report.birthCleanup && !report.conversions);
  assert.equal(report.memoryDiagnostic.samples,0);
  assert.equal(report.memoryDiagnostic.peakCompleteTreePrivateBytes,null);
  assert.equal(browserCleanup.status,"owned-observed-pids-absent");
  assert.deepEqual(browserCleanup.identity,browserBirth);
  assert.deepEqual(browserCleanup.observedPids,[browserBirth.pid]);
  assert.deepEqual(browserCleanup.observations.at(-1).current,[]);
  assert.equal(browserBirth.parentPid,process.pid);
  assert.equal(serverLaunch.identity.parentPid,process.pid);
  assert.equal(serverLaunch.directory,runtime.directory);
  assert.equal(report.runtime,runtime.directory);
  const dir=await realpath(runtime.directory);
  assert.equal(dir,runtime.directory);
  assert.equal(path.dirname(dir),path.resolve(import.meta.dirname,"../../work"));
  const name=path.basename(dir);
  assert.match(name,/^mkv-static-delivery-[a-zA-Z0-9]{6}$/);
  const record=async file=>JSON.parse(await readFile(path.join(dir,file),"utf8"));
  assert.deepEqual(await record("browser-launch.json"),{identity:browserBirth,args:report.launch,windowsHide:true});
  assert.ok(report.launch.includes("--user-data-dir="+path.join(dir,"profile")));
  assert.deepEqual(await record("owned-production-server-launch.json"),serverLaunch);
  const roots=[browserBirth.pid,serverLaunch.identity.pid];
  assert.deepEqual(await inspect(name,roots),{matches:0,self:1});
  return {scope:"failed-startup-only",noLiveReferences:true,acceptanceMetric:false,roots};
}
