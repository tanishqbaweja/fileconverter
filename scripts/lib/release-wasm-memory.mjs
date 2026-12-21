import { lstat, open, opendir, realpath } from "node:fs/promises";
import path from "node:path";
import { readWasmMemoryLimits } from "./wasm-memory-limits.mjs";

const memory = (initialPages, maximumPages = initialPages, imported = false, shared = false) =>
  Object.freeze({ initialPages, maximumPages, imported, shared });
const ffmpeg = memory(512, 1536, true, true);

// Lock the single linear-memory declaration of each standalone release module.
// Updating a tool's declaration or adding a module requires explicit review.
export const releaseWasmMemoryContract = Object.freeze({
  "engines/archive7z/within-archive7z.wasm": memory(896),
  "engines/avc-webm/within-avc-webm-solo.wasm": memory(512, 1536, true, false),
  "engines/avif/within-avif.wasm": memory(640),
  "engines/avif-encoder/within-avif-animation-encoder.wasm": memory(1408),
  "engines/avif-encoder/within-avif-encoder.wasm": memory(1280),
  "engines/bzip2/within-bzip2.wasm": memory(128),
  "engines/jxl/within-jxl.wasm": memory(1792),
  "engines/jxl-encoder/within-jxl-encoder.wasm": memory(896),
  "engines/jxl-inspector/within-jxl-inspector.wasm": memory(256),
  "engines/mkv-aac/within-mkv-aac.wasm": memory(384, 384, true, false),
  "engines/mkv-avc-mp4/within-mkv-avc-mp4.wasm": memory(512, 512, true, false),
  "engines/mkv-avc-mp4/within-mkv-avc-mp4-wide.wasm": memory(512, 512, true, false),
  "engines/mkv-iso/within-mkv-iso-clock.wasm": memory(512, 512, true, false),
  "engines/remux/within-aiff.wasm": memory(256, 512, true, true),
  "engines/remux/within-direct.wasm": memory(384, 1024, true, true),
  "engines/remux/within-mpeg4.wasm": ffmpeg,
  "engines/remux/within-remux.wasm": ffmpeg,
  "engines/remux/within-theora.wasm": ffmpeg,
  "engines/remux/within-vp9.wasm": ffmpeg,
  "engines/remux/within-webm-quality.wasm": ffmpeg,
  "engines/remux/within-webm.wasm": ffmpeg,
  "engines/tiff/within-tiff.wasm": memory(640),
  "engines/xz/within-xz.wasm": memory(768),
  "engines/xz-decoder/within-xz-decoder.wasm": memory(384),
});

const wasmMagic = Buffer.from([0, 97, 115, 109]);
const maxModuleBytes = 32 * 1024 * 1024;
const maxTotalBytes = 128 * 1024 * 1024;
const memoryFields = ["initialPages", "maximumPages", "imported", "shared"];

export async function auditReleaseWasmMemories(directory, contract = releaseWasmMemoryContract) {
  const root = path.resolve(directory);
  const canonical = process.platform === "win32" ? (name) => name.toLowerCase() : (name) => name;
  if (!(await lstat(root)).isDirectory() || canonical(await realpath(root)) !== canonical(root)) {
    throw new Error("The release client root must be a real, non-redirected directory");
  }
  const pending = new Set(Object.keys(contract));
  const modules = [];
  const prefix = Buffer.alloc(wasmMagic.length);
  let entries = 0, wasmBytes = 0;

  async function inspectFile(file, relative) {
    const handle = await open(file, "r");
    try {
      const { bytesRead } = await handle.read(prefix, 0, prefix.length, 0);
      if (!/\.wasm$/i.test(relative) && !(bytesRead === prefix.length && prefix.equals(wasmMagic))) return;
      if (!pending.delete(relative)) throw new Error(`${relative}: unreviewed release Wasm module`);
      const { size } = await handle.stat();
      wasmBytes += size;
      if (size < 8 || size > maxModuleBytes || wasmBytes > maxTotalBytes) {
        throw new Error(`${relative}: invalid size or release Wasm audit byte limit exceeded`);
      }
      const bytes = Buffer.allocUnsafe(size);
      let offset = 0;
      while (offset < size) {
        const read = await handle.read(bytes, offset, size - offset, offset);
        if (!read.bytesRead) throw new Error(`${relative}: short read of release Wasm module`);
        offset += read.bytesRead;
      }
      if (!WebAssembly.validate(bytes)) throw new Error(`${relative}: invalid WebAssembly binary`);
      let actual;
      try { actual = readWasmMemoryLimits(bytes); }
      catch (cause) { throw new Error(`${relative}: cannot audit Wasm memory declarations`, { cause }); }
      if (actual.length !== 1 || actual[0].maximumPages === null) {
        throw new Error(`${relative}: expected exactly one memory with an explicit maximum`);
      }
      const expected = contract[relative];
      for (const field of memoryFields) {
        if (actual[0][field] !== expected[field]) {
          throw new Error(`${relative}: ${field} is ${actual[0][field]}, expected ${expected[field]}`);
        }
      }
      modules.push({ file: relative, bytes: size, ...actual[0] });
    } finally {
      await handle.close();
    }
  }

  async function walk(directory, relative = "", depth = 0) {
    if (depth > 12) throw new Error("Release client audit directory depth exceeded");
    for await (const entry of await opendir(directory)) {
      if (++entries > 8192) throw new Error("Release client audit entry limit exceeded");
      const name = relative + entry.name;
      const absolute = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`${name}: unexpected link in release client package`);
      if (entry.isDirectory()) await walk(absolute, name + "/", depth + 1);
      else if (entry.isFile()) await inspectFile(absolute, name);
      else throw new Error(`${name}: unexpected special file in release client package`);
    }
  }

  await walk(root);
  if (pending.size) throw new Error(`Missing release Wasm modules: ${[...pending].sort().join(", ")}`);
  modules.sort((a, b) => a.file < b.file ? -1 : a.file > b.file ? 1 : 0);
  return { wasmBytes, modules };
}
