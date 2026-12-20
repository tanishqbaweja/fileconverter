// Only compare a fresh build with the exact CPU-only engine that ran the
// browser matrix. Never copy a private artifact into the public tree here.
import assert from "node:assert/strict";
import { lstat, readFile, readdir, realpath } from "node:fs/promises";
import path from "node:path";
import { avcWebmSource, checkAvcWebmBinary, checkAvcWebmComponents, sha } from "./lib/avc-webm-build.mjs";

const root = path.resolve(import.meta.dirname, "..");
const sample = await readFile(path.join(root, "evidence/2026-12-20T22-51-15-526Z-avc-webm-matrix.json"));
assert.equal(sha(sample), "bde127aaacc61e142612342614a5efe4f4a3bf071b9ed46f206a4f440adb1d5f");
const verified = JSON.parse(sample);
assert.equal(verified.status, "passed-private-avc-webm-matrix");
assert.equal(verified.staged.build.head, "bb4413d7026ae28078bce301b644cd00cf0442d4");
const reference = verified.staged.build;
assert.equal(sha(avcWebmSource(await readFile(path.join(root, "media/ffmpeg/within_remux.c"), "utf8"))), reference.wrapper);
const scratch = process.env.TMPDIR;
assert.equal(process.platform, "linux");
assert.equal(path.dirname(scratch), path.join(root, "work"));
assert.match(path.basename(scratch), /^(?:ci|avc-rebuild)-[a-zA-Z0-9]{6}$/);
const dir = path.join(scratch, "avc-webm/package");
assert.equal(await realpath(dir), dir);
assert.deepEqual((await readdir(dir)).sort(), [...Object.keys(reference.files), "build.json"].sort());
async function read(name) {
  const file = path.join(dir, name);
  const info = await lstat(file);
  assert.ok(info.isFile() && !info.isSymbolicLink() && info.size > 0 && info.size <= 8 * 1048576);
  return readFile(file);
}
const build = JSON.parse(await read("build.json"));
// Reproduction uses a DESTDIR relocation. Pin both recipes separately;
// configuration, linker arguments and every shipped byte must still match.
assert.equal(reference.vpxRecipe, "2f77cd453beaf28e1f9d54ab4debf5692111c4ab3f9f702b6329ecd628ef9241");
assert.equal(build.vpxRecipe, "aa1d4aab7fc2b6bbdd2852f4167ec25f48392cc84e2fb046fb9ee6b204f9bc50");
for (const key of ["sdk", "ffPin", "vpxPin", "config", "links", "files", "wrapper", "publicAcceptance"])
  assert.deepEqual(build[key], reference[key], key);
for (const [name, expected] of Object.entries(reference.files)) {
  const bytes = await read(name);
  assert.deepEqual({ bytes: bytes.length, sha256: sha(bytes) }, expected, name);
}
checkAvcWebmComponents((await read("config_components.h")).toString());
checkAvcWebmBinary(await read("within-avc-webm-solo.wasm"), (await read("within-avc-webm-solo.mjs")).toString());
console.log(JSON.stringify({ reference: reference.run, run: build.run, identical: build.files, release: false }));
