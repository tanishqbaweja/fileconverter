// A private local static package. Never change dist/client or substitute
// the HEVC binary at a public H.264 URL.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { copyPrivateMkvSite, verifyStaticAsset } from "./mkv-static-package.mjs";
import { hevcMp4Source } from "./mkv-avc-mp4-build.mjs";
import { hevcHeapBytes } from "./mkv-iso-clock-build.mjs";
import { readHevcMp4Code } from "./hevc-mp4-cache.mjs";
import { HEVC_MP4_BASE } from "../../lib/mkv-iso-clock-qualification.ts";

const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const base = "within-mkv-hevc-mp4", files = ["LICENSE.LGPLv2.1","build.json","config_components.h",base+".mjs",base+".wasm"];
const pin = "c73fa3d05133476514c09aaa159718dce8d8f4f2d8f80a0f37c544e941e45632";
export const hevcMp4Query = "/?test=1&directory=1&mkv-direct=hevc-mp4";
export const packedHevcQuery = hevcMp4Query + "-packed";

export async function hevcMp4Build() {
  const read = f => readFile(new URL("../../"+f,import.meta.url),"utf8");
  const proof = JSON.parse(await read("evidence/2026-12-21-hevc-mp4-core.json"));
  const { build,artifacts,jobs } = proof;
  assert.equal(proof.pin,pin);
  assert.equal(sha(JSON.stringify(build,null,2)+"\n"),pin);
  assert.deepEqual([build.head,build.run,build.heapBytes,build.publicAcceptance],
    ["c6723a5fd2b2e8271bb2e9d910890633075c08c6","50813131742",hevcHeapBytes,false]);
  assert.equal(build.muxer,"f927c6e1919a17186cade3b67565f4f418c3247b464e92f4f0a9eaeafdac1d6e");
  assert.equal(build.wrapper,sha(hevcMp4Source(await read("media/ffmpeg/within_remux.c"),
    await read("media/ffmpeg/h264-startup-prefix.inc"))));
  assert.equal(build.header,sha(await read("media/ffmpeg/h264-startup-dts.h")));
  assert.equal(jobs.length,2);
  assert.ok(jobs.every(j=>j.conclusion==="success" && j.steps.includes("Compile CPU-only engine") &&
    j.steps.some(s=>s.startsWith("Remove owned SDK"))));
  assert.equal(artifacts.length,2);
  assert.equal(new Set(artifacts.map(a=>a.id)).size,2);
  assert.deepEqual(artifacts[0].sha256,artifacts[1].sha256);
  for (const name of files)
    assert.equal(artifacts[0].sha256[name],name==="build.json" ? pin : build.files[name].sha256);
  assert.ok(build.config.includes("--enable-parser=hevc,aac") && build.config.includes("--enable-muxer=mp4"));
  assert.ok(build.config.includes("--disable-network") && build.config.includes("--disable-pthreads"));
  assert.ok(build.link.includes("-sALLOW_MEMORY_GROWTH=0") && build.link.includes("-sFILESYSTEM=0"));
  return proof;
}

export async function stageHevcMp4(root,runtime) {
  const proof = await hevcMp4Build();
  const { wasm, js } = await readHevcMp4Code(proof);
  const { site, files: count, snapshotBytes } = await copyPrivateMkvSite(root, runtime.directory);
  for (const [ext, data] of [[".wasm", wasm], [".mjs", js]])
    await writeFile(path.join(site, "client", HEVC_MP4_BASE.slice(1) + ext), data, { flag: "wx" });
  return { build: proof.build, pin, hevcMp4: true, privateOnly: true, publicAcceptance: false,
    files: count, snapshotBytes, delivery: "verified-private-qualification-code-cache" };
}

export async function verifyHevcMp4(baseURL,staged) {
  assert.equal(staged.pin,pin);
  return Promise.all([".mjs",".wasm"].map(ext=>verifyStaticAsset(baseURL,HEVC_MP4_BASE.slice(1)+ext,
    staged.build.files[base+ext],ext===".wasm" ? /^application\/wasm/ : /^(?:text|application)\/javascript/)));
}
