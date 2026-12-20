// Assemble only the H.264/AAC MKV packet-copy package. No movie input.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { lstat, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { createOwnedRuntimeScratch } from "./lib/owned-runtime-scratch.mjs";
import { checkBinary, checkComponents, heapBytes, isoSource } from "./lib/mkv-iso-clock-build.mjs";

const root = path.resolve(import.meta.dirname, "..");
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const published = path.join(root, "public", "engines", "mkv-iso");
const rebuilt = path.join(root, "work", "mkv-iso-nondocker-output");
const assets = ["within-mkv-iso-clock.wasm", "within-mkv-iso-clock.mjs", "LICENSE.LGPLv2.1", "config_components.h"];
const source = name => readFile(path.join(root, "media/ffmpeg", name), "utf8");
const release = "464beb5e7bf0c311e68b45ae2f04e9cc2af88851abb4082231742a74d97b524c";

async function bounded(dir, name) {
  const f = path.join(dir, name);
  const stat = await lstat(f);
  assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.size > 0 && stat.size <= 2 * 1048576);
  assert.equal(await realpath(f), f);
  return readFile(f);
}

async function assemble(dir, destination) {
  assert.equal(await realpath(dir), dir);
  const manifest = await bounded(dir, "build.json");
  const build = JSON.parse(manifest);
  const reference = await bounded(path.join(root, "evidence"), "2026-12-20T19-11-45-653Z-mkv-iso-aac.json");
  assert.equal(sha(reference), "b96622dfc5109b05b6419ea2ce64e95a1c541ea8b940a2b7dc8b520982bfb094");
  const control = JSON.parse(reference).staged.build;
  for (const k of ["config", "link", "files", "wrapper", "muxer", "header", "heapBytes", "release"])
    assert.deepEqual(build[k], control[k], k);
  assert.equal(build.release, release);
  assert.equal(build.heapBytes, heapBytes);
  assert.match(build.sdk, /6\.0\.4 \(fe5be6afdff43ad58860d821fcc8572a23f92d19\)/);
  assert.equal(sha(isoSource(await source("within_remux.c"), await source("h264-startup-prefix.inc"))), build.wrapper);
  assert.equal(sha(await source("h264-startup-dts.h")), build.header);
  const content = new Map();
  for (const name of assets) {
    const bytes = await bounded(dir, name);
    assert.deepEqual({ bytes: bytes.length, sha256: sha(bytes) }, build.files[name]);
    content.set(name, bytes);
  }
  checkBinary(content.get(assets[0]), content.get(assets[1]).toString());
  checkComponents(content.get("config_components.h").toString());
  const { config, link, files, wrapper, muxer, header } = build;
  const metadata = { schemaVersion: 1, profiles: ["mkv-to-mov", "mkv-to-3gp"], engine: "mkv-iso",
    source: { version: "8.1.2", sha256: release, url: "https://ffmpeg.org/releases/ffmpeg-8.1.2.tar.xz",
      license: "LGPL-2.1-or-later", patches: "scripts/lib/mkv-iso-clock-build.mjs" },
    recipe: "media/ffmpeg/reproduce-mkv-iso.sh",
    emscripten: "6.0.4", emsdkCommit: "224ec5f9f2f72f09f9ce0e26d66bae7dbd8b692f",
    heapBytes, shared: false, growth: false, config, link, wrapper, muxer, header, files };
  content.set("build-manifest.json", Buffer.from(JSON.stringify(metadata, null, 2) + "\n"));
  assert.equal(await realpath(path.dirname(destination)), path.dirname(destination));
  await mkdir(destination); // Exclusive: never overwrite another build or package.
  for (const [name, data] of content) await writeFile(path.join(destination, name), data, { flag: "wx" });
  console.log(JSON.stringify({ output: path.basename(destination), wasm: files[assets[0]], files: content.size }));
}

const mode = process.argv[2];
assert.equal(process.argv.length, 3);
if (mode === "--install-verified") {
  const dir = path.join(root, "work", "mkv-iso-clock-50666509528");
  assert.equal(sha(await bounded(dir, "build.json")), "444d6d1dad6c74d298605f9f0ee393c6454388e13faa462e68832b07329abed6");
  await assemble(dir, published);
} else if (mode === "--ci-output") {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(path.dirname(process.env.TMPDIR), path.join(root, "work"));
  await assemble(path.join(process.env.TMPDIR, "isoclock", "package"), rebuilt);
} else {
  assert.equal(mode, "--rebuild");
  assert.equal(process.platform, "linux");
  const temp = await createOwnedRuntimeScratch("iso-rebuild-");
  try {
    await promisify(execFile)(process.execPath, ["scripts/build-mkv-iso-clock.mjs", "--local"], {
      cwd: root, env: temp.env, windowsHide: true, timeout: 1500000, maxBuffer: 1048576,
    });
    await assemble(path.join(temp.directory, "isoclock", "package"), rebuilt);
  } finally { await temp.close(); }
}
