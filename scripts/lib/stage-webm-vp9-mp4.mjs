import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import path from "node:path";
import { unzipSync } from "fflate";
import { checkBinary } from "./mkv-iso-clock-build.mjs";
import { webmMp4Source, checkWebmMp4Components } from "./webm-vp9-mp4-build.mjs";
import { copyPrivateMkvSite, verifyStaticAsset } from "./mkv-static-package.mjs";

const sha=bytes=>createHash("sha256").update(bytes).digest("hex");
const archives=[
  [
    17469837178,
    "private-mkv-webm-vp9-mp4-repeat-50873624914",
    "sha256:636adfc5da238bd0cb99636e91faf0586d3bf0e3d18d1cc00bb2f45a5af21fc4",
    454443
  ],
  [
    17468979199,
    "private-mkv-webm-vp9-mp4-50873624914",
    "sha256:ca8052bb5943d5e8ff68a5e00bc25be780b9434ce04dae9b430db66195be3bc9",
    454443
  ]
];
const stem="within-webm-vp9-mp4";
const dir="engines/remux-qualification/";
const names=["LICENSE.LGPLv2.1","config_components.h",stem+".mjs",stem+".wasm"];
export async function verifyVp9Build(build) {
  const read=name=>readFile(new URL("../../media/ffmpeg/"+name,import.meta.url),"utf8");
  assert.equal(build.head,"252e6455d037586a7a19ffa316bb17f58ce007d7");
  assert.equal(build.run,"50873624914");
  assert.equal(build.publicAcceptance,false);
  assert.equal(build.wrapper,sha(webmMp4Source(await read("within_remux.c"),await read("webm-vp9-mp4.inc"))));
  assert.equal(build.muxer,"769cb679dc3addd6677d77348c076755aa8ae1797a0f4929012e73fa09deef89");
  assert.equal(build.heapBytes,33554432);
  for(const flag of ["--disable-network","--disable-everything","--enable-parser=vp9,opus","--disable-pthreads","--enable-muxer=mp4",
    "--enable-decoder=opus","--enable-encoder=alac","--enable-swresample"])
    assert.ok(build.config.includes(flag));
  for(const flag of ["-sFILESYSTEM=0","-sALLOW_MEMORY_GROWTH=0","-sJSPI=1"]) assert.ok(build.link.includes(flag));
}

export async function fetchVp9Build(env) {
  const bundles=await Promise.all(archives.map(async ([id,,digest,size])=>{
    const {stdout:zip}=await promisify(execFile)("gh",["api","repos/tanishqbaweja/fileconverter/actions/artifacts/"+id+"/zip"],
      {env,windowsHide:true,encoding:"buffer",maxBuffer:1048576,timeout:45000});
    assert.equal(zip.length,size);
    assert.equal("sha256:"+sha(zip),digest);
    const allowed=[...names,"build.json"].sort();
    const files=unzipSync(zip,{filter(entry){
      assert.ok(allowed.includes(entry.name) && entry.originalSize>0 && entry.originalSize<=1048576);
      return true;
    }});
    assert.deepEqual(Object.keys(files).sort(),allowed);
    const build=JSON.parse(Buffer.from(files["build.json"]));
    await verifyVp9Build(build);
    for(const k of names) assert.deepEqual(build.files[k],{bytes:files[k].length,sha256:sha(files[k])});
    checkBinary(files[stem+".wasm"],Buffer.from(files[stem+".mjs"]).toString());
    checkWebmMp4Components(Buffer.from(files["config_components.h"]).toString());
    return files;
  }));
  assert.deepEqual(bundles[0],bundles[1]);
  const files=bundles[0];
  return {files,proof:{build:JSON.parse(Buffer.from(files["build.json"])),pin:sha(files["build.json"]),archives}};
}

export async function stageVp9(root,runtime) {
  const {files,proof}=await fetchVp9Build(runtime.env);
  const {site}=await copyPrivateMkvSite(root,runtime.directory);
  for(const ext of [".mjs",".wasm"]) await writeFile(path.join(site,"client",dir,stem+ext),files[stem+ext],{flag:"wx"});
  return {...proof,privateOnly:true};
}

export function verifyVp9(origin,staged) {
  return Promise.all([".mjs",".wasm"].map(ext=>verifyStaticAsset(origin,dir+stem+ext,
    staged.build.files[stem+ext],ext===".wasm"?/^application\/wasm/:/^(?:text|application)\/javascript/)));
}
