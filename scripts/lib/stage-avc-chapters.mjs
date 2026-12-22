import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { checkAvcMp4Components } from "./mkv-avc-mp4-build.mjs";
import { chapterSource } from "./mkv-avc-chapters-build.mjs";
import { fetchPrivateIsoPair } from "./private-iso-build-pair.mjs";
import { copyPrivateMkvSite, verifyStaticAsset } from "./mkv-static-package.mjs";

const sha=bytes=>createHash("sha256").update(bytes).digest("hex");
const archives=[
  [
    17518982255,
    "private-mkv-avc-chapters-repeat-50991108960",
    "sha256:15bc52bf1146588ed9c3979ac8d655aa442b7a8f5e69a8f9f06bf72e6ea3b345",
    564054
  ],
  [
    17517833776,
    "private-mkv-avc-chapters-50991108960",
    "sha256:6e22bf08d302786f9d5f71f5df79e3718f60d222b90343ca1acfa423723d0d2b",
    564054
  ]
];
const stem="within-mkv-avc-mp4";
const dir="engines/remux-qualification/";

export async function verifyChapterBuild(build) {
  const read=name=>readFile(new URL("../../media/ffmpeg/"+name,import.meta.url),"utf8");
  assert.equal(build.head,"7fc0567ea0262b50741793f37b85edf06a7a28d6");
  assert.equal(build.run,"50991108960");
  assert.equal(build.publicAcceptance,false);
  assert.equal(build.wrapper,sha(chapterSource(await read("within_remux.c"),await read("h264-startup-prefix.inc"))));
  assert.equal(build.muxer,"70cee3ce8872aacdc0b68e1ce4459dcb1e8edf6749b483db8c205e8aba72d5d9");
  assert.equal(build.header,sha(await read("h264-startup-dts.h")));
  assert.equal(build.heapBytes,33554432);
  const base=JSON.parse(await readFile(new URL("../../public/engines/mkv-avc-mp4/build-manifest.json",import.meta.url)));
  assert.equal(build.release,base.source.sha256);
  assert.match(build.sdk,/\b6\.0\.4\b/);
  for(const field of ["config","link"]) assert.deepEqual(build[field],base[field],field);
}

export function fetchChapterBuild(env) {
  return fetchPrivateIsoPair(env,archives,stem,verifyChapterBuild,checkAvcMp4Components);
}

export async function stageAvcChapters(root,runtime) {
  const {files,proof}=await fetchChapterBuild(runtime.env);
  const {site}=await copyPrivateMkvSite(root,runtime.directory);
  for(const ext of [".mjs",".wasm"]) await writeFile(path.join(site,"client",dir,stem+ext),files[stem+ext],{flag:"wx"});
  return {...proof,privateOnly:true};
}

export function verifyAvcChapters(origin,staged) {
  return Promise.all([".mjs",".wasm"].map(ext=>verifyStaticAsset(origin,dir+stem+ext,
    staged.build.files[stem+ext],ext===".wasm"?/^application\/wasm/:/^(?:text|application)\/javascript/)));
}
