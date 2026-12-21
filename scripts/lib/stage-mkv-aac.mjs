// Assemble the exact audio specialist into a new directory only.
// Downloaded build tools never receive the selected file or output.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { checkAacBinary, checkAacComponents, heapBytes, aacCopySource } from "./mkv-aac-native.mjs";

const sha = data => createHash("sha256").update(data).digest("hex");
const run = "50738574957", head = "07bd5b77535b511a89ec0a09ccca1724781ee82b";
const buildHash = "23b39567ab33368b93e7e378d3d45c3ab609a30558136bddd2244088581c4f0d";
const names = ["within-mkv-aac.wasm", "within-mkv-aac.mjs", "config_components.h", "LICENSE.LGPLv2.1"];

async function bounded(dir, name) {
  const file = path.join(dir, name), stat = await lstat(file);
  assert.equal(await realpath(file), file);
  assert.ok(stat.isFile() && stat.size > 0 && stat.size <= (name.endsWith(".wasm") ? 2 * 1048576 : 262144));
  return readFile(file);
}

async function control(root) {
  const data = await bounded(path.join(root, "evidence"), "2026-12-21T05-58-35-665Z-mkv-aac-choice.json");
  assert.equal(sha(data), "9b56c9249b263b108c710edd06a6420c21e5ad453187779ce37c682b62dc0707");
  const receipt = JSON.parse(data);
  assert.equal(receipt.status, "passed-mkv-aac-choice");
  assert.equal(receipt.staged.buildHash, buildHash);
  return receipt.staged.proof;
}

export async function assembleAacCopy(root, candidate, dest, downloaded) {
  assert.equal(await realpath(candidate), candidate);
  assert.deepEqual((await readdir(candidate)).sort(), ["build.json", ...names].sort());
  const raw = await bounded(candidate, "build.json");
  if (downloaded) assert.equal(sha(raw), buildHash);
  const proof = JSON.parse(raw);
  if (downloaded) assert.deepEqual([proof.run, proof.head], [run, head]);
  const reference = await control(root);
  for (const k of ["config", "link", "files", "wrapper", "heapBytes", "release", "publicAcceptance"])
    assert.deepEqual(proof[k], reference[k], k);
  assert.equal(proof.heapBytes, heapBytes);
  assert.match(proof.sdk, /6\.0\.4 \(fe5be6afdff43ad58860d821fcc8572a23f92d19\)/);
  assert.equal(sha(aacCopySource(await readFile(path.join(root, "media/ffmpeg/within_remux.c"), "utf8"))), proof.wrapper);
  const content = new Map();
  for (const name of names) {
    const data = await bounded(candidate, name);
    assert.deepEqual({ bytes: data.length, sha256: sha(data) }, proof.files[name]);
    content.set(name, data);
  }
  checkAacBinary(content.get(names[0]), content.get(names[1]).toString());
  checkAacComponents(content.get(names[2]).toString());
  const { config, link, wrapper, files, release } = proof;
  const metadata = { schemaVersion: 1, profiles: ["mkv-to-aac", "mkv-to-m4a"], engine: "mkv-aac",
    source: { version: "8.1.2", sha256: release, url: "https://ffmpeg.org/releases/ffmpeg-8.1.2.tar.xz",
      license: "LGPL-2.1-or-later", patches: "scripts/lib/mkv-aac-native.mjs" },
    recipe: "media/ffmpeg/reproduce-mkv-aac.sh",
    emscripten: "6.0.4", emsdkCommit: "224ec5f9f2f72f09f9ce0e26d66bae7dbd8b692f",
    heapBytes, shared: false, growth: false, config, link, wrapper, files };
  content.set("build-manifest.json", Buffer.from(JSON.stringify(metadata, null, 2) + "\n"));
  assert.equal(await realpath(path.dirname(dest)), path.dirname(dest));
  await mkdir(dest);
  for (const [name, data] of content) await writeFile(path.join(dest, name), data, { flag: "wx" });
  console.log(JSON.stringify({ output: path.basename(dest), wasm: files[names[0]], files: content.size }));
}

export async function stageAacCopy(root, runtime, general = false) {
  const { copyPrivateMkvSite } = await import("./mkv-static-package.mjs");
  await copyPrivateMkvSite(root, runtime.directory);
  if (general) return { general, proof: { files: {
    "within-remux.mjs": { bytes: 45700, sha256: "93fa0582e5373714575ef80f0a65ecc80b106401410b7a96733326c2573961f1" },
    "within-remux.wasm": { bytes: 9873301, sha256: "3979aaebab7dae4e298902a2cfd18a4f53fe2ccd142526687c5ac1049e471b17" },
  } } };
  return { proof: await control(root), buildHash, deliveredFromBuild: true };
}

export async function fetchAacCopy(root, runtime) {
  const tools = path.join(runtime.directory, "tools");
  await mkdir(tools);
  await promisify(execFile)("gh", ["run", "download", run, "--repo", "tanishqbaweja/fileconverter",
    "--name", "private-mkv-aac-" + run, "--dir", tools],
  { cwd: root, env: runtime.env, windowsHide: true, maxBuffer: 65536, timeout: 90000 });
  return tools;
}

export async function verifyAacCopy(baseURL, staged) {
  const { verifyStaticAsset } = await import("./mkv-static-package.mjs");
  assert.equal(new URL(baseURL).hostname, "127.0.0.1");
  const prefix = staged.general ? "engines/remux/" : "engines/mkv-aac/";
  const assets = staged.general ? Object.keys(staged.proof.files) : names.slice(0, 2);
  return Promise.all(assets.map(name => verifyStaticAsset(baseURL, prefix + name,
    staged.proof.files[name], name.endsWith(".mjs") ? /(?:text|application)\/javascript/ : /application\/wasm/)));
}
