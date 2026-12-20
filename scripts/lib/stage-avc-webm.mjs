import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { verifyStaticAsset } from "./mkv-static-package.mjs";
import { avcWebmSource, checkAvcWebmBinary, checkAvcWebmComponents, ffPin, vpxPin, sha } from "./avc-webm-build.mjs";

export const avcWebmQuery = "/?test=1&directory=1";
export const releaseManifest = "54d71886f09073d5307fc8aacd226819af5253493079e484b85bce561a452b40";
const prefix = "engines/avc-webm/";
const assets = ["within-avc-webm-solo.mjs", "within-avc-webm-solo.wasm"];

// Inspect the packaged static site in place. Never inject an artifact into it.
export async function stageAvcWebm(root) {
  const dir = path.join(root, "dist/client", prefix);
  const manifest = await readFile(path.join(dir, "build-manifest.json"));
  assert.equal(sha(manifest), releaseManifest);
  const build = JSON.parse(manifest);
  assert.deepEqual(build.sources.map(source => source.sha256), [ffPin, vpxPin]);
  assert.equal(build.wrapper, sha(avcWebmSource(await readFile(path.join(root, "media/ffmpeg/within_remux.c"), "utf8"))));
  assert.deepEqual((await readdir(dir)).sort(), [...Object.keys(build.files), "build-manifest.json"].sort());
  const files = {};
  for (const [name, expected] of Object.entries(build.files)) {
    const bytes = files[name] = await readFile(path.join(dir, name));
    assert.deepEqual(expected, { bytes: bytes.length, sha256: sha(bytes) });
  }
  checkAvcWebmComponents(files["config_components.h"].toString());
  checkAvcWebmBinary(files[assets[1]], files[assets[0]].toString());
  return { build, directReleaseAssets: true, manifestSha256: releaseManifest };
}

export async function verifyAvcWebm(base, staged) {
  return Promise.all(assets.map(name => verifyStaticAsset(base, prefix + name,
    staged.build.files[name], name.endsWith(".wasm") ? /^application\/wasm/ : /^(?:text|application)\/javascript/)));
}
