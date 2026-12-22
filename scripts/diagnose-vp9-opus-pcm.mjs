// Decode only the pinned synthetic source. No browser output or media written.
// This diagnostic never substitutes a scalar decoder for the acceptance oracle.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { readControl, refs } from "./report-webm-vp9-mp4.mjs";
import { hashLocalFile } from "./lib/linux-mkv-scale.mjs";

const source=fileURLToPath(new URL("../fixtures/media/webm-source.webm",import.meta.url));
const report=await readControl(refs[2]);
assert.equal(await hashLocalFile(source),report.source.sha256);

async function* samples(flags,hash) {
  const child=spawn("ffmpeg",["-v","error","-nostdin","-xerror",...flags,"-i",source,
    "-map","0:a","-c:a","pcm_s16le","-f","s16le","-"],
    {windowsHide:true,stdio:["ignore","pipe","inherit"],timeout:30000});
  const done=once(child,"close");
  let low=null;
  try {
    for await(const chunk of child.stdout){
      hash.update(chunk);
      let i=0;
      if(low!==null && chunk.length){
        yield low + 256*chunk.readInt8(i++);
        low=null;
      }
      for(;i+1<chunk.length;i+=2)yield chunk.readInt16LE(i);
      if(i<chunk.length)low=chunk[i];
    }
    assert.equal(low,null);
  } finally {
    child.stdout.resume();
    assert.equal((await done)[0],0);
  }
}

const hashes=[createHash("sha256"),createHash("sha256")];
const scalar=samples(["-cpuflags","0"],hashes[1]);
let count=0,differing=0,maxAbsoluteDifference=0,first=null;
try {
  for await(const value of samples([],hashes[0])){
    const other=await scalar.next();
    assert.ok(!other.done && count<96000);
    if(value!==other.value){
      first??={index:count,native:value,scalar:other.value};
      differing++;
      maxAbsoluteDifference=Math.max(maxAbsoluteDifference,Math.abs(value-other.value));
    }
    count++;
  }
  assert.ok((await scalar.next()).done);
} finally { await scalar.return(); }
assert.equal(count,96000);
const [nativeHash,scalarHash]=hashes.map(h=>"1,a,SHA256="+h.digest("hex"));
const browserHash=report.jobs[0].validation.hashes[1];
console.log(JSON.stringify({count,differing,maxAbsoluteDifference,first,nativeHash,scalarHash,
  nativeMatchesOriginalControl:nativeHash===report.source.hashes[1],
  scalarMatchesAlac:scalarHash===browserHash,originalControlAccepted:false}));
