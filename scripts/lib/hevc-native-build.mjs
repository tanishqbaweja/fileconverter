// CPU build comparison only. All downloads are fixed CI build artifacts;
// the browser fixture and outputs are never inputs to gh.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { unzipSync } from "fflate";
import { checkBinary } from "./mkv-iso-clock-build.mjs";
import { hevcMp4Build } from "./stage-hevc-mp4.mjs";

export const head="e2046fb1370973d6b44434d28ed54100a148da25", run="50862236494";
const sha=data=>createHash("sha256").update(data).digest("hex");
const wasmName="within-mkv-hevc-mp4.wasm", jsName="within-mkv-hevc-mp4.mjs";
export function verifyLink(control,candidate) {
  const flag="-DWITHIN_AVIO_OUTPUT_BUFFER_SIZE=1048576";
  assert.ok(!control.link.includes(flag));
  const link=control.link.slice();
  assert.equal(link[2],"-DWITHIN_VIDEO_THREADS=1");
  link.splice(3,0,flag);
  const wasm=candidate.files[wasmName];
  assert.ok(wasm.bytes>0 && wasm.bytes<1048576);
  assert.match(wasm.sha256,/^[a-f0-9]{64}$/);
  assert.notEqual(wasm.sha256,control.files[wasmName].sha256);
  assert.deepEqual(candidate,{...control,head,run,link,files:{...control.files,[wasmName]:wasm}});
}

// Pinned against the two successful jobs before any browser launch.
const archives=[
  {
    "id": 17464451695,
    "name": "private-mkv-hevc-mp4-native-50862236494",
    "digest": "sha256:d62d9bcef1dd588d3006a00830a5d095e7319f2360d9176c38c9d85dbb66593c"
  },
  {
    "id": 17464418168,
    "name": "private-mkv-hevc-mp4-native-repeat-50862236494",
    "digest": "sha256:ffeb6af0eb107a249fa700ce7b79fd29bf91a82118a3ca5ca499b81d5e068154"
  }
];
export async function loadNativeBuild(env) {
  const {build:control}=await hevcMp4Build();
  const names=[...Object.keys(control.files),"build.json"].sort();
  assert.equal(new Set(archives.map(a=>a.id)).size,2);
  const validated=await Promise.all(archives.map(async ({id,digest})=>{
    const {stdout:zip}=await promisify(execFile)("gh",["api","repos/tanishqbaweja/fileconverter/actions/artifacts/"+id+"/zip"],
      {env,encoding:"buffer",windowsHide:true,maxBuffer:1048576,timeout:45000});
    assert.equal("sha256:"+sha(zip),digest);
    const contents=unzipSync(zip,{filter(entry){
      assert.ok(names.includes(entry.name) && entry.originalSize>0 && entry.originalSize<1048576);
      return true;
    }});
    assert.deepEqual(Object.keys(contents).sort(),names);
    const build=JSON.parse(Buffer.from(contents["build.json"]));
    verifyLink(control,build);
    for(const [name,info] of Object.entries(build.files))
      assert.deepEqual(info,{sha256:sha(contents[name]),bytes:contents[name].length});
    checkBinary(contents[wasmName],Buffer.from(contents[jsName]).toString(),true);
    return {wasm:contents[wasmName],build,pin:sha(contents["build.json"])};
  }));
  assert.equal(validated.length,2);
  assert.deepEqual(validated[0],validated[1]);
  const {wasm,build,pin}=validated[0];
  return {wasm,proof:{archives,build,pin}};
}
