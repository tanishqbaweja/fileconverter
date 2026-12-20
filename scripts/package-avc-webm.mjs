// Publish only the exact six source-reproduced files and deterministic metadata.
// CI and local reproductions use no release binaries or third-party Node modules.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { lstat, mkdir, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { avcWebmSource, checkAvcWebmBinary, checkAvcWebmComponents, ffPin, vpxPin, sha } from "./lib/avc-webm-build.mjs";
import { createOwnedRuntimeScratch } from "./lib/owned-runtime-scratch.mjs";

const root = path.resolve(import.meta.dirname, "..");
const published = path.join(root, "public/engines/avc-webm");
const output = path.join(root, "work/avc-webm-nondocker-output");
const execute = promisify(execFile);
const receipt = await readFile(path.join(root, "evidence/2026-12-20-avc-webm-rebuild.json"));
assert.equal(sha(receipt), "dcbd3ae39de45a003a9408a74edd6b4cc314f313905a8db3e9c0e02e4a20ee33");
const { identical, rebuild, originalBrowserReceipt, originalBrowserReceiptSha256 } = JSON.parse(receipt);
const control = await readFile(path.join(root, originalBrowserReceipt));
assert.equal(sha(control), originalBrowserReceiptSha256);
const reference = JSON.parse(control).staged.build;
assert.deepEqual(reference.files, identical);
assert.equal(reference.ffPin, ffPin);
assert.equal(reference.vpxPin, vpxPin);
assert.equal(reference.wrapper, sha(avcWebmSource(await readFile(path.join(root, "media/ffmpeg/within_remux.c"), "utf8"))));
const keys = Object.keys(identical);
const names = [...keys, "build.json"].sort();

async function downloadVerified() {
  const { unzipSync } = await import("fflate");
  const { artifact } = rebuild;
  const { stdout: zip } = await execute("gh", ["api", "repos/tanishqbaweja/fileconverter/actions/artifacts/" + artifact.id + "/zip"],
    { windowsHide: true, encoding: "buffer", maxBuffer: 8 * 1048576, timeout: 90000 });
  assert.equal(zip.length, artifact.size_in_bytes);
  assert.equal("sha256:" + sha(zip), artifact.digest);
  const files = unzipSync(zip, { filter(entry) {
    assert.ok(names.includes(entry.name) && entry.originalSize > 0 && entry.originalSize <=
      (identical[entry.name]?.bytes ?? 32768));
    return true;
  } });
  assert.deepEqual(Object.keys(files).sort(), names);
  const build = JSON.parse(Buffer.from(files["build.json"]));
  assert.equal(build.run, rebuild.run);
  assert.equal(build.head, rebuild.head);
  return files;
}

async function rebuiltFiles(directory) {
  const source = path.join(directory, "avc-webm/package");
  assert.equal(await realpath(source), source);
  assert.deepEqual((await readdir(source)).sort(), names);
  const files = {};
  for (const name of names) {
    const file = path.join(source, name);
    const info = await lstat(file);
    assert.ok(info.isFile() && !info.isSymbolicLink() && info.size > 0 && info.size <= (identical[name]?.bytes ?? 32768));
    files[name] = await readFile(file);
  }
  return files;
}

async function assemble(files, target) {
  const build = JSON.parse(Buffer.from(files["build.json"]));
  for (const key of ["sdk", "ffPin", "vpxPin", "links", "files", "wrapper", "config"])
    assert.deepEqual(build[key], reference[key], key);
  assert.equal(build.vpxRecipe, rebuild.vpxRecipe);
  for (const name of keys) {
    const data = files[name];
    assert.deepEqual({ bytes: data.length, sha256: sha(data) }, identical[name], name);
  }
  checkAvcWebmBinary(files["within-avc-webm-solo.wasm"], Buffer.from(files["within-avc-webm-solo.mjs"]).toString());
  checkAvcWebmComponents(Buffer.from(files["config_components.h"]).toString());
  const manifest = {
    schemaVersion: 1, engine: "avc-webm", profiles: ["h264-to-webm", "h264-to-webm-vp9"],
    emscripten: "6.0.4", emsdkCommit: "224ec5f9f2f72f09f9ce0e26d66bae7dbd8b692f",
    recipe: "media/ffmpeg/reproduce-avc-webm.sh", wrapperRecipe: "scripts/lib/avc-webm-build.mjs",
    sources: [
      { url: "https://ffmpeg.org/releases/ffmpeg-8.1.2.tar.xz", sha256: ffPin, license: "LICENSE.ffmpeg" },
      { url: "https://codeload.github.com/webmproject/libvpx/tar.gz/refs/tags/v1.16.0", sha256: vpxPin,
        license: "LICENSE.libvpx", patents: "PATENTS.libvpx" },
    ],
    shared: false, initialBytes: 33554432, maximumBytes: 100663296, growthStep: 8388608, threads: 1,
    wrapper: build.wrapper, vpxRecipe: build.vpxRecipe, config: build.config, links: build.links, files: identical,
  };
  assert.equal(await realpath(path.dirname(target)), path.dirname(target));
  await mkdir(target); // Exclusive creation only; never overwrite another build.
  for (const name of keys) await writeFile(path.join(target, name), files[name], { flag: "wx" });
  await writeFile(path.join(target, "build-manifest.json"), JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ verifiedFiles: keys.length, target: path.basename(target), engine: manifest.engine }));
}

assert.equal(process.argv.length, 3);
const mode = process.argv[2];
if (mode === "--install-verified") {
  await assemble(await downloadVerified(), published);
} else if (mode === "--ci-output") {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(path.dirname(process.env.TMPDIR), path.join(root, "work"));
  await assemble(await rebuiltFiles(process.env.TMPDIR), output);
} else {
  assert.equal(mode, "--rebuild");
  assert.equal(process.platform, "linux");
  const runtime = await createOwnedRuntimeScratch("avc-rebuild-");
  try {
    await execute(process.execPath, ["scripts/build-avc-webm.mjs"], {
      cwd: root, env: runtime.env, windowsHide: true, timeout: 1500000, maxBuffer: 1048576,
    });
    await assemble(await rebuiltFiles(runtime.directory), output);
  } finally { await runtime.close(); }
}
