import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { unzipSync } from "fflate";
import { checkBinary } from "./mkv-iso-clock-build.mjs";

const sha=bytes=>createHash("sha256").update(bytes).digest("hex");

export async function fetchPrivateIsoPair(env,archives,stem,verifyBuild,checkComponents) {
  assert.equal(archives.length,2);
  assert.notEqual(archives[0][0],archives[1][0]);
  const names=["LICENSE.LGPLv2.1","config_components.h",stem+".mjs",stem+".wasm"];
  const bundles=await Promise.all(archives.map(async ([id,,digest,size])=>{
    const {stdout:zip}=await promisify(execFile)("gh",["api","repos/tanishqbaweja/fileconverter/actions/artifacts/"+id+"/zip"],
      {env,windowsHide:true,encoding:"buffer",maxBuffer:1048576,timeout:45000});
    assert.equal(zip.length,size);
    assert.equal("sha256:"+sha(zip),digest);
    const allowed=[...names,"build.json"].sort();
    const files=unzipSync(zip,{filter(entry){
      // Only the pin-verified AVC binary exceeds the VP9 artifact cap.
      if (entry.name==="within-mkv-avc-mp4.wasm" && stem==="within-mkv-avc-mp4")
        assert.equal(entry.originalSize,1814951);
      else assert.ok(allowed.includes(entry.name) && entry.originalSize>0 && entry.originalSize<=1048576);
      return true;
    }});
    assert.deepEqual(Object.keys(files).sort(),allowed);
    const build=JSON.parse(Buffer.from(files["build.json"]));
    await verifyBuild(build);
    for(const k of names) assert.deepEqual(build.files[k],{bytes:files[k].length,sha256:sha(files[k])});
    checkBinary(files[stem+".wasm"],Buffer.from(files[stem+".mjs"]).toString());
    checkComponents(Buffer.from(files["config_components.h"]).toString());
    return files;
  }));
  assert.deepEqual(bundles[0],bundles[1]);
  const files=bundles[0];
  return {files,proof:{build:JSON.parse(Buffer.from(files["build.json"])),pin:sha(files["build.json"]),archives}};
}
