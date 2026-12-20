import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { unzipSync } from "fflate";
import { copyPrivateMkvSite, verifyStaticAsset } from "./mkv-static-package.mjs";
import { avcWebmSource, checkAvcWebmBinary, checkAvcWebmComponents, ffPin, vpxPin, sha, modes } from "./avc-webm-build.mjs";

export const avcWebmQuery = "/?test=1&directory=1&avc-webm=1";
const run = "50690598918", head = "bb4413d7026ae28078bce301b644cd00cf0442d4";
const prefix = "engines/remux-qualification/";
const assets = Object.keys(modes).flatMap(mode =>
  ["mjs", "wasm"].map(ext => "within-avc-webm-" + mode + "." + ext));
const names = [...assets, "config_components.h", "LICENSE.libvpx", "PATENTS.libvpx", "LICENSE.ffmpeg", "build.json"];
const api = async endpoint => (await promisify(execFile)("gh",
  ["api", "repos/tanishqbaweja/fileconverter/actions/" + endpoint],
  { windowsHide: true, encoding: "buffer", maxBuffer: 16 * 1048576, timeout: 90000 })).stdout;

export async function stageAvcWebm(root, directory) {
  const workflow = JSON.parse(await api("runs/" + run));
  assert.deepEqual([workflow.id, workflow.head_sha, workflow.head_branch, workflow.conclusion, workflow.run_attempt],
    [Number(run), head, "media-options", "success", 1]);
  const list = JSON.parse(await api("runs/" + run + "/artifacts")).artifacts;
  const artifact = list.find(a => a.name === "private-avc-webm-" + run);
  assert.ok(artifact && !artifact.expired && artifact.workflow_run.head_sha === head);
  const zip = await api("artifacts/" + artifact.id + "/zip");
  assert.equal(zip.length, artifact.size_in_bytes);
  assert.equal("sha256:" + sha(zip), artifact.digest);
  const files = unzipSync(zip, { filter(entry) {
    assert.ok(names.includes(entry.name) && entry.originalSize > 0 && entry.originalSize <=
      (entry.name.endsWith(".wasm") ? 8 * 1048576 : 512 * 1024));
    return true;
  } });
  assert.deepEqual(Object.keys(files).sort(), [...names].sort());
  const build = JSON.parse(Buffer.from(files["build.json"]));
  assert.deepEqual([build.head, build.run, build.ffPin, build.vpxPin, build.publicAcceptance], [head, run, ffPin, vpxPin, false]);
  assert.equal(build.wrapper, sha(avcWebmSource(await readFile(path.join(root, "media/ffmpeg/within_remux.c"), "utf8"))));
  checkAvcWebmComponents(Buffer.from(files["config_components.h"]).toString());
  for (const name of names.filter(n => n !== "build.json")) {
    const bytes = files[name];
    assert.deepEqual(build.files[name], { bytes: bytes.length, sha256: sha(bytes) });
  }
  for (const mode of Object.keys(modes)) {
    const stem = "within-avc-webm-" + mode;
    checkAvcWebmBinary(files[stem + ".wasm"], Buffer.from(files[stem + ".mjs"]).toString());
  }
  const snapshot = await copyPrivateMkvSite(root, directory);
  for (const name of assets)
    await writeFile(path.join(snapshot.site, "client", prefix + name), files[name], { flag: "wx" });
  return { build, files: snapshot.files, snapshotBytes: snapshot.snapshotBytes,
    artifactId: artifact.id, archiveSha256: sha(zip), manifestSha256: sha(files["build.json"]) };
}

export async function verifyAvcWebm(base, staged) {
  return Promise.all(assets.map(name => verifyStaticAsset(base, prefix + name,
    staged.build.files[name], name.endsWith(".wasm") ? /^application\/wasm/ : /^(?:text|application)\/javascript/)));
}
