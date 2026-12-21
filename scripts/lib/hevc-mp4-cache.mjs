// Recheck the exact build outputs even after both CI archives have expired.
// The only retained executable artifacts are two private qualification files.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import path from "node:path";
import { checkBinary } from "./mkv-iso-clock-build.mjs";
import { checkHevcMp4Components } from "./mkv-avc-mp4-build.mjs";

export async function readHevcMp4Code({ build, configComponentsGzipBase64 }) {
  const root = path.resolve(import.meta.dirname, "../..");
  const verify = (name, data) => {
    const sha256 = createHash("sha256").update(data).digest("hex");
    assert.deepEqual({ bytes: data.length, sha256 }, build.files[name], name);
    return data;
  };
  async function bounded(folder, name) {
    const file = path.join(root, folder, name);
    const info = await lstat(file);
    assert.equal(await realpath(file), file);
    assert.ok(info.isFile() && !info.isSymbolicLink() && info.size <= 1048576);
    assert.equal(info.size, build.files[name].bytes);
    return verify(name, await readFile(file));
  }
  assert.ok(configComponentsGzipBase64.length < 32768);
  const config = gunzipSync(Buffer.from(configComponentsGzipBase64, "base64"), { maxOutputLength: 131072 });
  checkHevcMp4Components(verify("config_components.h", config).toString());
  const [wasm, js] = await Promise.all([
    bounded("fixtures/qualification-tools", "within-mkv-hevc-mp4.wasm"),
    bounded("fixtures/qualification-tools", "within-mkv-hevc-mp4.mjs"),
    bounded("public/engines/mkv-iso", "LICENSE.LGPLv2.1"),
  ]);
  checkBinary(wasm, js.toString(), true);
  return { wasm, js };
}
