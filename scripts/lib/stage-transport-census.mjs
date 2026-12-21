// Rebuild the previously measured candidate in disposable, loopback-only
// scratch. Never relax the public input limit or edit dist / tracked sources.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, lstat, mkdir, readFile, realpath, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
const exec = promisify(execFile);
const sha = data => createHash("sha256").update(data).digest("hex");
async function hashFile(file) {
  const h = createHash("sha256");
  for await (const chunk of createReadStream(file, { highWaterMark: 262144 })) h.update(chunk);
  return h.digest("hex");
}

export async function stageTransportCensus(root, runtime, nativeArm = null) {
  const { directory, env } = runtime;
  assert.equal(path.dirname(directory), path.join(root, "work"));
  assert.equal(await realpath(directory), directory);
  assert.match(path.basename(directory), /^mkv-static-delivery-[a-zA-Z0-9]{6}$/);
  const candidate = path.join(directory, "source");
  await mkdir(candidate);
  const previous = "3d5285a84361de8ca4d89fbadfce539cf1c644ea";
  const file = "evidence/2026-12-21T04-47-30-509Z-mpeg-ts-repeats.json";
  const bytes = await readFile(path.join(root, file));
  assert.equal(sha(bytes), "38a52a4e7cd735c718d92c3ab12c824ee93906a0827ccc2023a35e5862b41ff6");
  const { sourcePins } = JSON.parse(bytes);
  const git = async args => (await exec("git", args, { env, cwd: root, windowsHide: true,
    timeout: 30000, maxBuffer: 4 * 1048576, encoding: "buffer" })).stdout;
  const list = (await git(["ls-files", "-z", "--", "lib", "workers", "worker", "app", "build", "public",
    "package.json", "vite.config.ts", "tsconfig.json", ".openai/hosting.json", "postcss.config.mjs", "next.config.ts",
    "scripts/lib/mpeg2-split-*.mjs"])).toString().split("\0").filter(Boolean);
  assert.ok(list.length > 0 && list.length <= 700);
  const archived = ["app/converter/ConverterApp.tsx", "app/converter/PublishedFormatsCatalogue.tsx", "workers/conversion.worker.ts"];
  const pins = {};
  let copiedBytes = 0;
  for (const name of list) {
    assert.ok(!path.isAbsolute(name) && !name.split("/").includes(".."));
    const src = path.join(root, name), dest = path.join(candidate, name);
    assert.equal(await realpath(src), src);
    const stat = await lstat(src);
    assert.ok(stat.isFile() && (copiedBytes += stat.size) <= 512 * 1048576);
    await mkdir(path.dirname(dest), { recursive: true });
    if (archived.includes(name)) {
      await writeFile(dest, await git(["show", previous + ":" + name]), { flag: "wx" });
    } else if (name === "lib/capability-registry.ts") {
      // The only subsequent registry change was the post-experiment notice.
      // The entire resulting file must match the historical measurement.
      const text = (await readFile(src, "utf8")).replace(
        /fidelityLimitations: input === "mkv" \? \[\s+"MPEG-TS copy from MKV is limited[^\n]*\n    \] : \[\],/,
        "fidelityLimitations: [],");
      assert.equal(sha(text), sourcePins[name]);
      await writeFile(dest, text, { flag: "wx" });
    } else await copyFile(src, dest);
    pins[name] = await hashFile(dest);
  }
  for (const [name, expected] of Object.entries(sourcePins)) {
    if (name.startsWith("scripts/") || name.startsWith("media/") || name.startsWith("evidence/")) continue;
    assert.equal(pins[name], expected, name);
  }
  let native = null;
  if (nativeArm) {
    const { bindNativeTransport } = await import("./stage-transport-native.mjs");
    native = await bindNativeTransport(root, candidate, runtime, nativeArm, pins["workers/media-remux.ts"]);
  }
  const preload = pathToFileURL(path.join(root, "scripts/lib/hidden-unit-subprocesses.mjs")).href;
  await exec(process.execPath, [path.join(root, "node_modules/vinext/dist/cli.js"), "build"], {
    cwd: candidate, windowsHide: true, env: { ...env, NODE_OPTIONS: "--import=" + preload,
      npm_config_offline: "true", WRANGLER_SEND_METRICS: "false", NEXT_TELEMETRY_DISABLED: "1" },
    maxBuffer: 4 * 1048576, timeout: 180000,
  });
  const site = path.join(directory, "site");
  assert.equal(await realpath(path.join(candidate, "dist")), path.join(candidate, "dist"));
  await assert.rejects(lstat(site), { code: "ENOENT" });
  await rename(path.join(candidate, "dist"), site);
  for (const name of ["engines/remux/within-remux.wasm", "engines/remux/within-remux.mjs"])
    assert.equal(await hashFile(path.join(site, "client", name)), pins["public/" + name]);
  if (native) for (const item of native.assets)
    assert.equal(await hashFile(path.join(site, "client", item.relative)), item.sha256);
  return { previous, reference: { file, sha256: sha(bytes) }, privateOnly: true,
    ...(native ? { native } : {}),
    productionDistReplaced: false, files: list.length, copiedBytes, sourceDigest: sha(JSON.stringify(pins)),
    matchedSources: Object.fromEntries(Object.keys(sourcePins).filter(k => pins[k]).map(k => [k, pins[k]])) };
}
