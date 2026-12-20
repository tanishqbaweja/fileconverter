import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFile, lstat, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { copyPrivateMkvSite, verifyStaticAsset } from "./mkv-static-package.mjs";
import { isoSource, checkBinary, checkComponents, heapBytes, hevcHeapBytes } from "./mkv-iso-clock-build.mjs";

export const isoQuery = "/?test=1&directory=1&mkv-direct=iso-clock";
export const hevcMovQuery = "/?test=1&directory=1&mkv-direct=hevc-mov";
const sha = data => createHash("sha256").update(data).digest("hex");
const assets = hevc => [".mjs", ".wasm"].map(ext => (hevc ? "within-mkv-hevc-mov" : "within-mkv-iso-clock") + ext);
const prefix = "engines/remux-qualification/";

export async function stageIsoClock(root, directory, hevc = false) {
  const [run, head, pin] = hevc
    ? ["50671372852", "6df8ded0766283431ca305d309d06b588bf1e58f", "978e4897dd09c9cd6b52c133135d56c046168cde2f9425ff9068afc749066c34"]
    : ["50666509528", "9c216322956d62adf597bc2a6aa931be7abd5860", "444d6d1dad6c74d298605f9f0ee393c6454388e13faa462e68832b07329abed6"];
  const cache = path.join(root, "work", (hevc ? "mkv-hevc-mov-" : "mkv-iso-clock-") + run);
  assert.equal(await realpath(cache), cache);
  async function bounded(name, max) {
    const file = path.join(cache, name);
    const stat = await lstat(file);
    assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.size > 0 && stat.size <= max);
    return readFile(file);
  }
  const manifest = await bounded("build.json", 16384);
  assert.equal(sha(manifest), pin);
  const build = JSON.parse(manifest);
  assert.deepEqual([build.run, build.head, build.heapBytes, build.publicAcceptance], [run, head, hevc ? hevcHeapBytes : heapBytes, false]);
  const source = name => readFile(path.join(root, "media/ffmpeg", name), "utf8");
  assert.equal(sha(isoSource(await source("within_remux.c"), await source("h264-startup-prefix.inc"), hevc)), build.wrapper);
  assert.equal(sha(await source("h264-startup-dts.h")), build.header);
  checkComponents((await bounded("config_components.h", 131072)).toString(), hevc);
  for (const name of ["config_components.h", "LICENSE.LGPLv2.1"])
    assert.equal(sha(await bounded(name, 131072)), build.files[name].sha256);
  const { site, files, snapshotBytes } = await copyPrivateMkvSite(root, directory);
  const [glue, wasm] = await Promise.all(assets(hevc).map(async name => {
    const bytes = await bounded(name, 8 * 1048576);
    assert.deepEqual({ bytes: bytes.length, sha256: sha(bytes) }, build.files[name]);
    await copyFile(path.join(cache, name), path.join(site, "client", prefix + name));
    return bytes;
  }));
  checkBinary(wasm, glue.toString(), hevc);
  return { files, snapshotBytes, build, hevc, pin };
}

export async function verifyIsoClock(baseURL, staged) {
  return Promise.all(assets(staged.hevc).map((name, i) => verifyStaticAsset(baseURL, prefix + name, staged.build.files[name],
    i ? /^application\/wasm/ : /^(?:text|application)\/javascript/)));
}
