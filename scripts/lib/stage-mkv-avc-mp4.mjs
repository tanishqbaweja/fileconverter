import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { unzipSync } from "fflate";
import { checkBinary, heapBytes } from "./mkv-iso-clock-build.mjs";
import { checkAvcMp4Components, avcMp4Source } from "./mkv-avc-mp4-build.mjs";

const sha = b => createHash("sha256").update(b).digest("hex");
const pin = "f2f1af7dbc93d54c67ed9435865febd9e34c7abf544fa9e27b2e31532f2aeb17";
const head = "c2f7a57689a9679a8a966f3afc3284d948acea66";
const inputs = ["LICENSE.LGPLv2.1", "build.json", "config_components.h", "within-mkv-avc-mp4.mjs", "within-mkv-avc-mp4.wasm"];

// Only static build output is downloaded, by a fixed artifact ID. Nothing
// from the browser profile, fixture, or output is passed to this command.
export async function fetchAvcMp4(root, env) {
  const { stdout: zip } = await promisify(execFile)("gh",
    ["api", "repos/tanishqbaweja/fileconverter/actions/artifacts/17428461440/zip"],
    { cwd: root, env, windowsHide: true, timeout: 60000, maxBuffer: 1048576, encoding: "buffer" });
  assert.equal(sha(zip), "0bfbb7d5a32a32be1ec36c245ad4e6563a9131901f3a360ed87c175bbf8c9ca6");
  const bundle = unzipSync(zip, { filter(item) {
    assert.ok(inputs.includes(item.name) && item.originalSize <= 2097152);
    return true;
  } });
  assert.deepEqual(Object.keys(bundle).sort(), inputs);
  assert.equal(sha(bundle["build.json"]), pin);
  const text = name => new TextDecoder().decode(bundle[name]);
  const build = JSON.parse(text("build.json"));
  assert.deepEqual([build.head, build.run, build.heapBytes, build.publicAcceptance], [head, "50778929040", heapBytes, false]);
  const source = name => readFile(path.join(root, "media/ffmpeg", name), "utf8");
  assert.equal(sha(avcMp4Source(await source("within_remux.c"), await source("h264-startup-prefix.inc"))), build.wrapper);
  assert.equal(sha(await source("h264-startup-dts.h")), build.header);
  for (const name of inputs.filter(name => name !== "build.json"))
    assert.deepEqual({ bytes: bundle[name].length, sha256: sha(bundle[name]) }, build.files[name]);
  checkAvcMp4Components(text("config_components.h"));
  checkBinary(bundle["within-mkv-avc-mp4.wasm"], text("within-mkv-avc-mp4.mjs"));
  return { build, bundle, pin };
}

export async function stageAvcMp4(root) {
  const dir = path.join(root, "dist/client/engines/mkv-avc-mp4");
  assert.equal(await realpath(dir), dir);
  const load = async name => {
    const file = path.join(dir, name), info = await lstat(file);
    assert.ok(info.isFile() && !info.isSymbolicLink() && info.size <= 2097152);
    return readFile(file);
  };
  const manifest = await load("build-manifest.json");
  assert.equal(sha(manifest), "ca6bae2d1fda8c6d11ddc53337d40826c8ee8ac0fa32b23954884a740f1256c9");
  const build = JSON.parse(manifest);
  for (const [name, expected] of Object.entries(build.files)) {
    const bytes = await load(name);
    assert.deepEqual({ bytes: bytes.length, sha256: sha(bytes) }, expected);
  }
  checkBinary(await load("within-mkv-avc-mp4.wasm"), (await load("within-mkv-avc-mp4.mjs")).toString());
  checkAvcMp4Components((await load("config_components.h")).toString());
  return { directReleaseAssets: true, build, pin: sha(manifest), avcMp4: true };
}
