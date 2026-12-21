// Package the exact H.264/AAC MP4 engine. Rebuilds use only the source
// recipe, Node built-ins and the pinned SDK, never a downloaded binary.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { lstat, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { createOwnedRuntimeScratch } from "./lib/owned-runtime-scratch.mjs";
import { avcMp4Source, avcProbeSource, checkAvcMp4Components } from "./lib/mkv-avc-mp4-build.mjs";
import { checkBinary, heapBytes } from "./lib/mkv-iso-clock-build.mjs";
const root = path.resolve(import.meta.dirname, "..");
const engine = "mkv-avc-mp4";
const stem = "within-" + engine;
const sha = b => createHash("sha256").update(b).digest("hex");
const release = "f2f1af7dbc93d54c67ed9435865febd9e34c7abf544fa9e27b2e31532f2aeb17";

const reference = JSON.parse(await readFile(path.join(root, "evidence/2026-12-21-mkv-avc-mp4-build.json")));
const selected = reference.build;
assert.equal(sha(JSON.stringify(selected, null, 2) + "\n"), release);
assert.equal(reference.pin, release);
assert.equal(reference.artifacts.length, 2);
assert.ok(reference.artifacts.every(a => a.buildSha256 === release));
assert.equal(selected.heapBytes, heapBytes);
const source = f => readFile(path.join(root, "media/ffmpeg", f), "utf8");
assert.equal(sha(avcMp4Source(await source("within_remux.c"), await source("h264-startup-prefix.inc"))), selected.wrapper);
assert.equal(sha(await source("h264-startup-dts.h")), selected.header);

const wide = JSON.parse(await readFile(path.join(root,"evidence/2026-12-21-avc-probe-build.json")));
assert.equal(wide.pin,"59eb3882337aa85428532de71fcb743703be3caa9e7c14c108a067ba230e9955");
assert.equal(sha(JSON.stringify(wide.build,null,2)+"\n"),wide.pin);
assert.ok(wide.artifacts.length===2 && wide.artifacts.every(a=>a.buildSha256===wide.pin));
assert.equal(sha(avcProbeSource(await source("within_remux.c"),await source("h264-startup-prefix.inc"))),wide.build.wrapper);
for (const key of ["sdk","release","heapBytes","config","link","header","muxer","patches"])
  assert.deepEqual(wide.build[key],selected[key],key);

async function addWide(destination, wasm) {
  assert.equal(await realpath(destination),destination);
  const name=stem+"-wide.wasm";
  const info=wide.build.files[stem+".wasm"];
  assert.deepEqual({bytes:wasm.length,sha256:sha(wasm)},info);
  const manifest=await readFile(path.join(destination,"build-manifest.json"));
  const baseManifestSha256=sha(manifest);
  assert.equal(baseManifestSha256,"ca6bae2d1fda8c6d11ddc53337d40826c8ee8ac0fa32b23954884a740f1256c9");
  for (const [key,expected] of Object.entries(selected.files)) {
    assert.equal(sha(await readFile(path.join(destination,key))),expected.sha256);
    if (!key.endsWith(".wasm")) assert.deepEqual(wide.build.files[key],expected);
  }
  checkBinary(wasm,(await readFile(path.join(destination,stem+".mjs"))).toString());
  const details={schemaVersion:1,engine,profile:"mkv-to-mp4-avc",baseManifestSha256,
    probeBytes:5000000,analysisSeconds:2,heapBytes,shared:false,growth:false,wrapper:wide.build.wrapper,
    module:stem+".mjs",wasm:name,...info,recipe:"media/ffmpeg/reproduce-mkv-avc-mp4.sh"};
  await writeFile(path.join(destination,name),wasm,{flag:"wx"});
  await writeFile(path.join(destination,"wide-manifest.json"),JSON.stringify(details,null,2)+"\n",{flag:"wx"});
  console.log(JSON.stringify(details));
}

async function assemble(build, load, destination) {
  const { config, link, wrapper, header, muxer, files } = build;
  for (const k of ["sdk", "release", "heapBytes", "config", "link", "wrapper", "header", "muxer", "files", "patches"])
    assert.deepEqual(build[k], selected[k], k);
  const content = new Map();
  for (const [name, pin] of Object.entries(files)) {
    assert.ok([stem + ".wasm", stem + ".mjs", "LICENSE.LGPLv2.1", "config_components.h"].includes(name));
    const bytes = Buffer.from(await load(name));
    assert.deepEqual({ bytes: bytes.length, sha256: sha(bytes) }, pin);
    content.set(name, bytes);
  }
  checkBinary(content.get(stem + ".wasm"), content.get(stem + ".mjs").toString());
  checkAvcMp4Components(content.get("config_components.h").toString());
  const manifest = { schemaVersion: 1, engine, profiles: ["mkv-to-mp4-avc"],
    source: { version: "8.1.2", sha256: build.release, url: "https://ffmpeg.org/releases/ffmpeg-8.1.2.tar.xz",
      license: "LGPL-2.1-or-later", patches: "scripts/lib/mkv-avc-mp4-build.mjs" },
    recipe: "media/ffmpeg/reproduce-mkv-avc-mp4.sh",
    emscripten: "6.0.4", emsdkCommit: "224ec5f9f2f72f09f9ce0e26d66bae7dbd8b692f",
    heapBytes, shared: false, growth: false, config, link, wrapper, muxer, header, files };
  const data = JSON.stringify(manifest, null, 2) + "\n";
  content.set("build-manifest.json", data);
  assert.equal(await realpath(path.dirname(destination)), path.dirname(destination));
  await mkdir(destination);
  for (const [name, bytes] of content) await writeFile(path.join(destination, name), bytes, { flag: "wx" });
  console.log(JSON.stringify({ manifest: sha(data), engine, files: content.size, heapBytes }));
}

assert.equal(process.argv.length, 3);
const mode = process.argv[2];
const scratch = await createOwnedRuntimeScratch("iso-rebuild-");
try {
  if (mode === "--install-verified" || mode === "--install-wide") {
    const destination = path.join(root, "public/engines", engine);
    const { loadProbe } = await import("./lib/stage-avc-probe.mjs");
    const probe=await loadProbe(root,scratch.env,wide.artifacts[0]);
    assert.equal(probe.pin,wide.pin);
    if (mode === "--install-verified") {
      const { fetchAvcMp4 } = await import("./lib/stage-mkv-avc-mp4.mjs");
      const { build, bundle } = await fetchAvcMp4(root, scratch.env);
      await assemble(build, name => bundle[name], destination);
    }
    await addWide(destination,probe.bundle[stem+".wasm"]);
  } else {
    assert.equal(mode, "--rebuild");
    assert.equal(process.platform, "linux");
    await promisify(execFile)(process.execPath, ["scripts/build-mkv-iso-clock.mjs", "--local-avc-mp4"], {
      cwd: root, env: scratch.env, windowsHide: true, timeout: 1500000, maxBuffer: 1048576,
    });
    const dir = path.join(scratch.directory, "isoclock/package");
    assert.equal(await realpath(dir), dir);
    const local = async name => {
      const file = path.join(dir, name), info = await lstat(file);
      assert.ok(info.isFile() && !info.isSymbolicLink() && info.size > 0 && info.size <= 2097152);
      return readFile(file);
    };
    const destination=path.join(root, "work", engine + "-nondocker-output");
    await assemble(JSON.parse(await local("build.json")), local, destination);
    await addWide(destination,await readFile(path.join(scratch.directory,"isoclock/wide",stem+".wasm")));
  }
} finally { await scratch.close(); }
