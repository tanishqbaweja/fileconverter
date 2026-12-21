import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { unzipSync } from "fflate";
import { checkBinary, heapBytes } from "./mkv-iso-clock-build.mjs";
import { avcProbeSource, checkAvcMp4Components } from "./mkv-avc-mp4-build.mjs";
import { copyPrivateMkvSite } from "./mkv-static-package.mjs";

const sha = b => createHash("sha256").update(b).digest("hex");
const head = "1a369421f13c69d6631f0f4207165af67faa1b1b";
const run = "50785654936";
const base = "within-mkv-avc-mp4";
const files = ["LICENSE.LGPLv2.1","build.json","config_components.h",base+".mjs",base+".wasm"];

export async function loadProbe(root, env, artifact) {
  assert.ok(Number.isSafeInteger(artifact.id) && artifact.id > 0);
  const { stdout: bytes } = await promisify(execFile)("gh",
    ["api", "repos/tanishqbaweja/fileconverter/actions/artifacts/" + artifact.id + "/zip"],
    { cwd: root, env, windowsHide: true, timeout: 60000, maxBuffer: 1048576, encoding: "buffer" });
  assert.equal("sha256:" + sha(bytes), artifact.digest);
  const bundle = unzipSync(bytes, { filter(item) {
    assert.ok(files.includes(item.name) && item.originalSize <= 2097152);
    return true;
  } });
  assert.deepEqual(Object.keys(bundle).sort(), files);
  const build = JSON.parse(new TextDecoder().decode(bundle["build.json"]));
  assert.deepEqual([build.head, build.run, build.heapBytes, build.publicAcceptance], [head,run,heapBytes,false]);
  const source = f => readFile(path.join(root, "media/ffmpeg", f), "utf8");
  assert.equal(sha(avcProbeSource(await source("within_remux.c"), await source("h264-startup-prefix.inc"))), build.wrapper);
  const shipping = JSON.parse(await readFile(path.join(root, "public/engines/mkv-avc-mp4/build-manifest.json")));
  for (const key of ["link","config","header","muxer","heapBytes"]) assert.deepEqual(build[key], shipping[key]);
  for (const name of files.filter(f => f !== "build.json")) {
    assert.deepEqual({bytes: bundle[name].length, sha256: sha(bundle[name])}, build.files[name]);
    if (!name.startsWith(base)) assert.deepEqual(build.files[name], shipping.files[name]);
  }
  checkAvcMp4Components(new TextDecoder().decode(bundle["config_components.h"]));
  checkBinary(bundle[base+".wasm"], new TextDecoder().decode(bundle[base+".mjs"]));
  return { pin: sha(bundle["build.json"]), build, bundle };
}

export async function stageAvcProbe(root, runtime, shipped, scaled, separate = false) {
  const proof = JSON.parse(await readFile(path.join(root, "evidence/2026-12-21-avc-probe-build.json")));
  assert.equal(proof.head, head);
  assert.equal(proof.run, run);
  assert.ok(proof.artifacts.length === 2 && proof.artifacts.every(a => a.buildSha256 === proof.pin));
  const { pin, build, bundle } = await loadProbe(root, runtime.env, proof.artifacts[0]);
  assert.equal(pin, proof.pin);
  assert.deepEqual(build, proof.build);
  if (!scaled) await copyPrivateMkvSite(root, runtime.directory);
  if (separate) {
    assert.ok(!scaled && shipped.directReleaseAssets);
    const dir = path.join(runtime.directory, "site/client/engines/remux-qualification");
    assert.equal(await realpath(dir),dir);
    for (const name of [base + ".mjs",base + ".wasm"])
      await writeFile(path.join(dir,name),bundle[name],{flag:"wx"});
    return { ...shipped, build, pin, privateOnly:true, wideAvc:true, directReleaseAssets:false, originalPin:shipped.pin };
  }
  const site = path.join(runtime.directory, "site/client/engines/mkv-avc-mp4");
  assert.equal(await realpath(site), site);
  for (const name of [base + ".mjs",base + ".wasm"]) {
    const file = path.join(site, name), info = await lstat(file);
    assert.ok(info.isFile() && info.nlink === 1 && info.size <= 2097152);
    assert.equal(sha(await readFile(file)), shipped.build.files[name].sha256);
    await writeFile(file, bundle[name]);
  }
  return { ...shipped, build, pin, privateOnly: true, directReleaseAssets: false, originalPin: shipped.pin };
}
