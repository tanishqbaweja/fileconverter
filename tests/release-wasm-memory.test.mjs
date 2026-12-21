import assert from "node:assert/strict";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createOwnedRuntimeScratch } from "../scripts/lib/owned-runtime-scratch.mjs";
import { auditReleaseWasmMemories, releaseWasmMemoryContract } from "../scripts/lib/release-wasm-memory.mjs";
import { readFile } from "node:fs/promises";
import { readWasmMemoryLimits } from "../scripts/lib/wasm-memory-limits.mjs";

test("each shipping AVC MP4 variant imports one fixed 32 MiB unshared memory", async () => {
  const declared = { initialPages:512, maximumPages:512, imported:true, shared:false };
  for (const suffix of ["","-wide"]) {
    const asset = "engines/mkv-avc-mp4/within-mkv-avc-mp4"+suffix+".wasm";
    assert.deepEqual(releaseWasmMemoryContract[asset],declared);
    assert.deepEqual(readWasmMemoryLimits(await readFile(new URL("../public/"+asset,import.meta.url))),[declared]);
  }
});

const header = [0, 97, 115, 109, 1, 0, 0, 0];
const binary = (...bytes) => Buffer.from([...header, ...bytes]);
const fixed = binary(5, 4, 1, 1, 2, 4);
const sharedImport = binary(2, 9, 1, 1, 97, 1, 98, 2, 3, 2, 4);
const localLimits = { initialPages: 2, maximumPages: 4, imported: false, shared: false };
const modulePath = "assets/converter.wasm";
const contract = { [modulePath]: localLimits };

async function withPackage(files, check) {
  const owned = await createOwnedRuntimeScratch("release-wasm-test-");
  const client = path.join(owned.directory, "client");
  try {
    await mkdir(client);
    for (const [name, bytes] of Object.entries(files)) {
      const file = path.join(client, name);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, bytes);
    }
    await check(client, owned.directory);
  } finally {
    await owned.close();
  }
}

test("audits defined and imported shared memory without executing Wasm", () =>
  withPackage({ [modulePath]: fixed, "assets/shared.wasm": sharedImport, "index.html": "\nhello" }, async (client) => {
    const sharedLimits = { ...localLimits, imported: true, shared: true };
    const receipt = await auditReleaseWasmMemories(client, { ...contract, "assets/shared.wasm": sharedLimits });
    assert.deepEqual(receipt, { wasmBytes: fixed.length + sharedImport.length, modules: [
      { file: modulePath, bytes: fixed.length, ...localLimits },
      { file: "assets/shared.wasm", bytes: sharedImport.length, ...sharedLimits },
    ] });
  }));

for (const [reason, bytes, error] of [
  ["an omitted maximum", binary(5, 3, 1, 0, 2), /explicit maximum/],
  ["an inflated maximum", binary(5, 4, 1, 1, 2, 5), /maximumPages is 5, expected 4/],
  ["a changed initial allocation", binary(5, 4, 1, 1, 3, 4), /initialPages is 3, expected 2/],
  ["a changed imported/shared topology", sharedImport, /imported is true, expected false/],
  ["changed sharedness", binary(5, 4, 1, 3, 2, 4), /shared is true, expected false/],
  ["no linear memory", binary(), /exactly one memory/],
  ["a malformed Wasm suffix section", Buffer.concat([fixed, Buffer.from([10, 2, 0])]), /invalid WebAssembly binary/],
]) {
  test(`rejects ${reason}`, () => withPackage({ [modulePath]: bytes },
    (client) => assert.rejects(auditReleaseWasmMemories(client, contract), error)));
}

test("rejects missing expected modules", () => withPackage({},
  (client) => assert.rejects(auditReleaseWasmMemories(client, contract), /Missing release Wasm modules: assets\/converter\.wasm/)));

for (const unreviewed of ["engines/svg/resvg.wasm", "chunks/another.WASM", "downloads/renamed.bin"]) {
  test(`rejects unexpected ${unreviewed}`, () => withPackage({ [modulePath]: fixed, [unreviewed]: fixed },
    (client) => assert.rejects(auditReleaseWasmMemories(client, contract), /unreviewed release Wasm module/)));
}

test("rejects linked assets without walking their target", () => withPackage({ [modulePath]: fixed }, async (client, owned) => {
  const target = path.join(owned, "outside-client");
  await mkdir(target);
  const link = path.join(client, "linked-assets");
  await symlink(target, link, process.platform === "win32" ? "junction" : "dir");
  await assert.rejects(auditReleaseWasmMemories(client, contract), /linked-assets: unexpected link/);
  await assert.rejects(auditReleaseWasmMemories(link, contract), /non-redirected directory/);
}));
