// No browser data. All paths underneath the runtime made for this job.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { h264StartupHeaderSha256 } from "../media/ffmpeg/mkv-h264-startup-candidate.mjs";
import { checkBinary, hevcHeapBytes as heapBytes } from "./lib/mkv-iso-clock-build.mjs";
import { transportSource, checkTransportComponents, transportArms } from "./lib/mkv-transport-native.mjs";
import { makeHevcKnownDtsParser } from "../media/ffmpeg/mkv-hevc-known-dts-candidate.mjs";
import { makeHevcMatroskaHeaderParser } from "../media/ffmpeg/mkv-hevc-header-parser-candidate.mjs";

assert.deepEqual(process.argv.slice(2), []);
const root = path.resolve(import.meta.dirname, ".."), scratch = process.env.TMPDIR;
assert.equal(process.platform, "linux");
assert.equal(path.dirname(scratch), path.join(root, "work"));
assert.match(path.basename(scratch), /^ci-[A-Za-z0-9]{6}$/);
assert.equal(await realpath(scratch), scratch);
assert.equal(process.env.WITHIN_CI_RUNTIME_OWNER, path.join(scratch, "ci-runtime-owner.json"));
const dir = path.join(scratch, "transport"), out = path.join(dir, "package"), ff = path.join(dir, "ffmpeg-8.1.2");
await mkdir(dir);
await mkdir(out);
const run = async (app, args, cwd = dir) => {
  console.log(app, ...args);
  try {
    return (await promisify(execFile)(app, args, { cwd, windowsHide: true, maxBuffer: 8 * 1048576 })).stdout;
  } catch (e) {
    console.error(e.stderr?.slice(-3000));
    throw e;
  }
};
const sha = data => createHash("sha256").update(data).digest("hex");
const sdk = await run("emcc", ["--version"]);
assert.match(sdk, /\b6\.0\.4\b/);
const release = "464beb5e7bf0c311e68b45ae2f04e9cc2af88851abb4082231742a74d97b524c";
await run("curl", ["-fsSL", "--retry", "3", "--max-time", "120", "https://ffmpeg.org/releases/ffmpeg-8.1.2.tar.xz", "-o", "ffmpeg.tar.xz"]);
assert.equal(sha(await readFile(path.join(dir, "ffmpeg.tar.xz"))), release);
await run("tar", ["-xf", "ffmpeg.tar.xz"]);
const text = file => readFile(path.join(root, "media/ffmpeg", file), "utf8");
const master = await text("within_remux.c");
const header = await text("h264-startup-dts.h");
assert.equal(sha(header), h264StartupHeaderSha256);
await writeFile(path.join(ff, "h264-startup-dts.h"), header, { flag: "wx" });
const patches = {};
{
  for (const [relative, derive] of [["libavformat/matroskadec.c", makeHevcMatroskaHeaderParser],
    ["libavcodec/hevc/parser.c", makeHevcKnownDtsParser]]) {
    const source = path.join(ff, relative);
    const { generated, proof } = derive(await readFile(source));
    await writeFile(source, generated);
    patches[relative] = proof;
  }
}
const config = [
  "--cc=emcc", "--cxx=em++", "--ar=emar", "--ranlib=emranlib", "--nm=emnm", "--arch=wasm", "--target-os=none",
  "--enable-cross-compile",
  "--disable-everything", "--disable-autodetect", "--disable-programs", "--disable-doc", "--disable-debug", "--disable-network",
  "--disable-devices", "--disable-avdevice", "--disable-avfilter", "--enable-avformat", "--enable-avcodec",
  "--enable-avutil", "--disable-swscale", "--enable-swresample", "--enable-demuxer=matroska",
  "--enable-parser=hevc,aac",
  "--enable-muxer=mpegts",
  "--disable-pthreads", "--disable-w32threads", "--disable-os2threads", "--disable-asm", "--disable-runtime-cpudetect",
  "--disable-iconv", "--disable-zlib", "--disable-bzlib", "--disable-lzma", "--extra-cflags=-O3 -fno-math-errno -msimd128", "--extra-ldflags=-O3",
];
try {
  await run("emconfigure", ["./configure", ...config], ff);
} catch (error) {
  const log = await readFile(path.join(ff, "ffbuild/config.log"), "utf8").catch(() => "");
  console.error(log.slice(-4096));
  throw error;
}
const libraries = ["avformat", "avcodec", "swresample", "avutil"].map(name => "lib" + name + "/lib" + name + ".a");
await run("emmake", ["make", "-j4", ...libraries], ff);
const link = ["specialist.c", "-I.", "-DWITHIN_VIDEO_THREADS=1",
  "-DWITHIN_AVIO_OUTPUT_BUFFER_SIZE=262144", ...libraries,
  "-O3", "-flto", "-msimd128", "-sMALLOC=emmalloc", "-sFILESYSTEM=0", "-sMODULARIZE=1", "-sEXPORT_ES6=1",
  "-sENVIRONMENT=worker", "-sASSERTIONS=0", "-sWASM_BIGINT=1", "-sJSPI=1", '-sJSPI_EXPORTS=["within_remux"]',
  '-sJSPI_IMPORTS=["within_input_read","within_output_write","within_output_truncate","within_output_flush","within_output_rotate"]',
  "-sALLOW_MEMORY_GROWTH=0", "-sIMPORTED_MEMORY=1", "-sINITIAL_MEMORY=" + heapBytes, "-sMAXIMUM_MEMORY=" + heapBytes,
  "-sSTACK_SIZE=1048576", '-sEXPORTED_FUNCTIONS=["_within_remux"]', '-sEXPORTED_RUNTIME_METHODS=["ccall"]',
  "-Wl,--no-entry"];
await copyFile(path.join(ff, "COPYING.LGPLv2.1"), path.join(out, "LICENSE.LGPLv2.1"));
await copyFile(path.join(ff, "config_components.h"), path.join(out, "config_components.h"));
const files = {}, read = async name => {
  const data = await readFile(path.join(out, name));
  files[name] = { sha256: sha(data), bytes: data.length };
  return data;
};
await read("LICENSE.LGPLv2.1");
checkTransportComponents((await read("config_components.h")).toString());
const prefix = await text("h264-startup-prefix.inc"), wrappers = {};
for (const arm of transportArms) {
  const wrapper = transportSource(master, prefix, arm);
  wrappers[arm] = sha(wrapper);
  await writeFile(path.join(ff, "specialist.c"), wrapper);
  const stem = "within-ts-" + arm;
  await run("emcc", [...link, "-o", "../package/" + stem + ".mjs"], ff);
  checkBinary(await read(stem + ".wasm"), (await read(stem + ".mjs")).toString(), true);
}
assert.notEqual(files["within-ts-packet.wasm"].sha256, files["within-ts-buffered.wasm"].sha256);
const proof = { head: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID, sdk, release, config, link, files, patches,
  wrappers, header: sha(header), heapBytes, publicAcceptance: false };
await writeFile(path.join(out, "build.json"), JSON.stringify(proof, null, 2) + "\n", { flag: "wx" });
console.log(JSON.stringify(proof));
