import { lstat, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { resolve, relative, sep } from "node:path";
import type { Plugin } from "vite";
import { CORRECTED_DIRECT_MKV_CORE } from "../lib/mkv-corrected-direct-qualification.ts";
import { HEVC_MP4_BASE } from "../lib/mkv-iso-clock-qualification.ts";

const marker = "/* STATIC_PATHS */ null";
export function pinStaticPaths(template: string, paths: string[]) {
  if (template.split(marker).length !== 2) throw new Error("Expected one service worker asset marker.");
  if (paths.length < 1 || paths.length > 1024 || new Set(paths).size !== paths.length)
    throw new Error("Invalid service worker asset inventory.");
  for (const name of paths) {
    if (name.length > 320 || !/^\/(assets|engines)\/[\w./-]+$/.test(name) ||
        name.slice(1).split("/").some(part => !part || part === "." || part === "..") ||
        name.toLowerCase().startsWith("/engines/svg/"))
      throw new Error("Unsafe service worker asset path.");
  }
  return template.replace(marker, () => JSON.stringify([...paths].sort()));
}

export async function emitStaticWorker(root: string, output: string, picker: boolean | "hevc") {
  const dir = resolve(root, "dist/client");
  const canonical = (v: string) => process.platform === "win32" ? v.toLowerCase() : v;
  if (canonical(resolve(root, output)) !== canonical(dir) || canonical(await realpath(dir)) !== canonical(dir))
    throw new Error("Unexpected service worker build directory.");
  const target = resolve(dir, "sw.js");
  const info = await lstat(target);
  if (!info.isFile() || info.nlink !== 1 || info.size > 65536)
    throw new Error("Unsafe generated service worker target.");
  const template = await readFile(resolve(root, "public/sw.js"), "utf8");
  if (await readFile(target, "utf8") !== template) throw new Error("Unexpected service worker template.");
  const names: string[] = [];
  async function scan(directory: string) {
    const stat = await lstat(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Unexpected static asset directory.");
    for (const item of await readdir(directory, { withFileTypes: true })) {
      const full = resolve(directory, item.name);
      const name = "/" + relative(dir, full).split(sep).join("/");
      if (name === "/engines/svg") continue; // independently gated, never cached
      if (item.isDirectory()) await scan(full);
      else if (item.isFile()) names.push(name);
      else throw new Error("Refusing to index linked or special assets.");
    }
  }
  await Promise.all([scan(resolve(dir, "assets")), scan(resolve(dir, "engines"))]);
  // Only the isolated picked-file package stages these two extra resources.
  if (picker === "hevc") names.push(HEVC_MP4_BASE + ".mjs", HEVC_MP4_BASE + ".wasm");
  else if (picker) names.push(CORRECTED_DIRECT_MKV_CORE.module, CORRECTED_DIRECT_MKV_CORE.wasm);
  await writeFile(target, pinStaticPaths(template, names));
}

export function staticWorkerAssets(picker: boolean | "hevc"): Plugin {
  let root = process.cwd();
  return {
    name: "within-static-worker-assets",
    apply: "build",
    configResolved(config) { root = config.root; },
    writeBundle: {
      order: "post",
      sequential: true,
      async handler(output) {
        if (this.environment.name !== "client") return;
        if (!output.dir) throw new Error("Missing client asset directory.");
        await emitStaticWorker(root, output.dir, picker);
      },
    },
  };
}
