import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { analyzeNative,renderNative,nativeDecision,prefix,verifyLink } from "../scripts/report-hevc-native-pair.mjs";
import { hevcMp4Build } from "../scripts/lib/stage-hevc-mp4.mjs";

test("replay four HEVC outputs, both worker-time comparisons and the unchanged complete tree",async()=>{
  const {data,csv}=await analyzeNative();
  assert.ok(!data.publicApproval && !data.advance && data.bothComplete && data.fewerCallbacks && data.memoryOK);
  assert.ok(data.firstSavingPercent<0 && data.reverseSavingPercent<0);
  assert.deepEqual(data.rows.map(r=>r.callbacks),[13431,5193,5193,13431]);
  assert.deepEqual(data.rows.map(r=>r.acknowledgedWrites),[2908,2859,2859,2908]);
  for(const [ext,body] of [["json",JSON.stringify(data,null,2)+"\n"],["csv",csv],["html",renderNative(data)]])
    assert.equal(await readFile(new URL("../"+prefix+"."+ext,import.meta.url),"utf8"),body);
  const faster=data.rows.map(r=>({...r,workerMs:r.writer==="1m"?90:100}));
  assert.equal(nativeDecision(faster).advance,true);
  for(const changes of [{workerMs:99},{exactPeakMiB:240},{callbacks:13431},{excessReadings:1}])
    assert.equal(nativeDecision(faster.with(2,{...faster[2],...changes})).advance,false);
  assert.equal(nativeDecision(faster.slice(0,3)).advance,false);
  assert.throws(()=>nativeDecision(faster.toSpliced(0,1)));
});

test("HEVC 1 MiB test changes output only, never heap, codecs, JS glue or input", async()=>{
  const {build:base}=await hevcMp4Build();
  const {build}=JSON.parse(await readFile(new URL("../evidence/2026-12-21-hevc-native-output-ci.json",import.meta.url)));
  verifyLink(base,build);
  for(const edit of [s=>s.heapBytes++,s=>s.config.push("--enable-network"),s=>s.link.push("-DWITHIN_AVIO_BUFFER_SIZE=1048576"),
    s=>s.files["within-mkv-hevc-mp4.mjs"].bytes++,s=>s.link.splice(3,1),s=>s.publicAcceptance=true]) {
    const changed=structuredClone(build);
    edit(changed);
    assert.throws(()=>verifyLink(base,changed));
  }
});
