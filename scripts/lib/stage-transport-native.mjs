// Isolated private qualification only. The public selector and shipping
// assets are not modified. Both arms use precisely the same worker code.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { checkBinary, hevcHeapBytes } from "./mkv-iso-clock-build.mjs";
import { checkTransportComponents, transportArms, transportSource } from "./mkv-transport-native.mjs";
import { verifyStaticAsset } from "./mkv-static-package.mjs";

const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const run = "50734831478", head = "52d64ccd7853ba51fff5460fb76e0f29e38d3e1f", buildHash = "bfa98725a4169114c3e84e00a2fc342475d8568201b3206ce597666eb301bf33";
const route = "engines/remux-qualification/within-ts-native";

export function selectTransportEngine(source) {
  let worker = source;
  const edits = [
    ["const moduleUrl =\n", "const moduleUrl =\n    mkvTransport ? \"/" + route + ".mjs\" :\n"],
    ["const wasmUrl =\n", "const wasmUrl =\n    mkvTransport ? \"/" + route + ".wasm\" :\n"],
    // Observe the AVIO view instead of assuming the general threaded core.
    ["(!(avcWebmInput || isoClock || videoFlac || correctedDirectMkv", "(!(mkvTransport || avcWebmInput || isoClock || videoFlac || correctedDirectMkv"],
  ];
  for (const [from, to] of edits) {
    assert.equal(worker.split(from).length, 2);
    worker = worker.replace(from, () => to);
  }
  let restored = worker;
  for (const [from, to] of edits.toReversed()) restored = restored.replace(to, () => from);
  assert.equal(restored, source);
  return worker;
}

export async function bindNativeTransport(root, candidate, runtime, arm, workerPin) {
  assert.ok(transportArms.includes(arm));
  assert.equal(candidate, path.join(runtime.directory, "source"));
  assert.equal(await realpath(candidate), candidate);
  const directory = path.join(runtime.directory, "tools");
  await mkdir(directory);
  await promisify(execFile)("gh", ["run", "download", run, "--repo", "tanishqbaweja/fileconverter",
    "--name", "private-mkv-ts-" + run, "--dir", directory],
  { cwd: root, env: runtime.env, windowsHide: true, maxBuffer: 65536, timeout: 90000 });
  const names = ["build.json", "config_components.h", "LICENSE.LGPLv2.1",
    ...transportArms.flatMap(a => ["within-ts-" + a + ".mjs", "within-ts-" + a + ".wasm"])];
  assert.deepEqual((await readdir(directory)).sort(), names.sort());
  async function load(name) {
    const file = path.join(directory, name), stat = await lstat(file);
    assert.equal(await realpath(file), file);
    assert.ok(stat.isFile() && stat.size > 0 && stat.size <= (name.endsWith(".wasm") ? 4 * 1048576 : 262144));
    return readFile(file);
  }
  const raw = await load("build.json");
  assert.equal(sha(raw), buildHash);
  const proof = JSON.parse(raw);
  assert.deepEqual([proof.run, proof.head, proof.heapBytes, proof.publicAcceptance], [run, head, hevcHeapBytes, false]);
  const text = name => readFile(path.join(root, "media/ffmpeg", name), "utf8");
  assert.equal(sha(transportSource(await text("within_remux.c"), await text("h264-startup-prefix.inc"), arm)), proof.wrappers[arm]);
  const checked = async name => {
    const b = await load(name);
    assert.deepEqual({ bytes: b.length, sha256: sha(b) }, proof.files[name]);
    return b;
  };
  checkTransportComponents((await checked("config_components.h")).toString());
  await checked("LICENSE.LGPLv2.1");
  const stem = "within-ts-" + arm;
  const js = await checked(stem + ".mjs"), wasm = await checked(stem + ".wasm");
  checkBinary(wasm, js.toString(), true);
  const assets = [];
  await mkdir(path.join(candidate, "public", path.dirname(route)));
  for (const [extension, data] of [[".mjs", js], [".wasm", wasm]]) {
    const relative = route + extension;
    await writeFile(path.join(candidate, "public", relative), data, { flag: "wx" });
    assets.push({ relative, ...proof.files[stem + extension] });
  }
  const workerPath = path.join(candidate, "workers/media-remux.ts");
  const original = await readFile(workerPath, "utf8");
  assert.equal(sha(original), workerPin);
  const worker = selectTransportEngine(original);
  await writeFile(workerPath, worker);
  return { run, head, arm, buildHash, assets, parentWorker: workerPin, selectedWorker: sha(worker), proof };
}

export function verifyNativeTransport(baseURL, native) {
  assert.equal(new URL(baseURL).hostname, "127.0.0.1");
  return Promise.all(native.assets.map(a => verifyStaticAsset(baseURL, a.relative, a,
    a.relative.endsWith(".mjs") ? /(?:text|application)\/javascript/ : /application\/wasm/)));
}
