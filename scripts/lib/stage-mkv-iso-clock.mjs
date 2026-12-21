import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFile, lstat, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { copyPrivateMkvSite, verifyStaticAsset } from "./mkv-static-package.mjs";
import { isoSource, checkBinary, checkComponents, heapBytes, hevcHeapBytes } from "./mkv-iso-clock-build.mjs";

export const isoQuery = "/?test=1&directory=1";
export const hevcMovQuery = "/?test=1&directory=1&mkv-direct=hevc-mov";
const sha = data => createHash("sha256").update(data).digest("hex");
const assets = (hevc, avcMp4 = false) => [".mjs", ".wasm"].map(ext => (avcMp4 ? "within-mkv-avc-mp4" : hevc ? "within-mkv-hevc-mov" : "within-mkv-iso-clock") + ext);
const prefix = "engines/remux-qualification/";

export async function stageIsoClock(root, directory, hevc = false) {
  const run = "50671372852", head = "6df8ded0766283431ca305d309d06b588bf1e58f";
  const pin = hevc ? "978e4897dd09c9cd6b52c133135d56c046168cde2f9425ff9068afc749066c34"
    : "f4260e2446642e5c32a52be00b8856adb6ce49aada6e016b1a5fdbeaee63e624";
  const cache = hevc ? path.join(root, "work", "mkv-hevc-mov-" + run) :
    path.join(root, "dist", "client", "engines", "mkv-iso");
  assert.equal(await realpath(cache), cache);
  async function bounded(name, max) {
    const file = path.join(cache, name);
    const stat = await lstat(file);
    assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.size > 0 && stat.size <= max);
    return readFile(file);
  }
  const manifest = await bounded(hevc ? "build.json" : "build-manifest.json", 16384);
  assert.equal(sha(manifest), pin);
  const build = JSON.parse(manifest);
  if (hevc) assert.deepEqual([build.run, build.head, build.heapBytes, build.publicAcceptance], [run, head, hevcHeapBytes, false]);
  else assert.deepEqual([build.engine, build.heapBytes, build.shared, build.growth], ["mkv-iso", heapBytes, false, false]);
  const source = name => readFile(path.join(root, "media/ffmpeg", name), "utf8");
  assert.equal(sha(isoSource(await source("within_remux.c"), await source("h264-startup-prefix.inc"), hevc)), build.wrapper);
  assert.equal(sha(await source("h264-startup-dts.h")), build.header);
  checkComponents((await bounded("config_components.h", 131072)).toString(), hevc);
  for (const name of ["config_components.h", "LICENSE.LGPLv2.1"])
    assert.equal(sha(await bounded(name, 131072)), build.files[name].sha256);
  const snapshot = hevc ? await copyPrivateMkvSite(root, directory) : null;
  const [glue, wasm] = await Promise.all(assets(hevc).map(async name => {
    const bytes = await bounded(name, 8 * 1048576);
    assert.deepEqual({ bytes: bytes.length, sha256: sha(bytes) }, build.files[name]);
    if (snapshot) await copyFile(path.join(cache, name), path.join(snapshot.site, "client", prefix + name));
    return bytes;
  }));
  checkBinary(wasm, glue.toString(), hevc);
  return snapshot ? { files: snapshot.files, snapshotBytes: snapshot.snapshotBytes, build, hevc, pin } :
    { build, hevc, pin, directReleaseAssets: true };
}

export async function verifyIsoClock(baseURL, staged) {
  const base = staged.wideAvc || staged.hevc ? prefix : staged.avcMp4 ? "engines/mkv-avc-mp4/" : "engines/mkv-iso/";
  return Promise.all(assets(staged.hevc, staged.avcMp4).map((name, i) => verifyStaticAsset(baseURL, base + name, staged.build.files[name],
    i ? /^application\/wasm/ : /^(?:text|application)\/javascript/)));
}
