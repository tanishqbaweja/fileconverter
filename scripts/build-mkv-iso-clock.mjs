// No browser data. All paths underneath the runtime made for this job.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { chapterSource, chapterMuxer } from "./lib/mkv-avc-chapters-build.mjs";
import { fixedMp4Table,webmMp4Source,checkWebmMp4Components } from "./lib/webm-vp9-mp4-build.mjs";
import { h264StartupHeaderSha256 } from "../media/ffmpeg/mkv-h264-startup-candidate.mjs";
import { isoMuxer, isoSource, hevcMovRoles, checkBinary, checkComponents, heapBytes as h264HeapBytes, hevcHeapBytes } from "./lib/mkv-iso-clock-build.mjs";
import { makeHevcKnownDtsParser } from "../media/ffmpeg/mkv-hevc-known-dts-candidate.mjs";
import { makeHevcMatroskaHeaderParser } from "../media/ffmpeg/mkv-hevc-header-parser-candidate.mjs";
import { makeMkvExactAacMovSource } from "../media/ffmpeg/mkv-exact-aac-timeline-candidate.mjs";
import { avcMp4Source, avcProbeSource, checkAvcMp4Components, hevcMp4Source, checkHevcMp4Components } from "./lib/mkv-avc-mp4-build.mjs";

const hevcMov = process.argv[2] === "--hevc-mov";
const webmMp4 = process.argv[2] === "--webm-vp9-mp4";
const nativeOutput = process.argv[2] === "--hevc-mp4-native";
const hevcMp4 = nativeOutput || process.argv[2] === "--hevc-mp4";
const hevc = hevcMov || hevcMp4;
const avcProbe = process.argv[2] === "--avc-mp4-probe";
const chapters = process.argv[2] === "--avc-chapters";
const avcMp4 = chapters || avcProbe || ["--avc-mp4", "--local-avc-mp4"].includes(process.argv[2]);
const local = ["--local", "--local-avc-mp4"].includes(process.argv[2]);
assert.deepEqual(process.argv.slice(2), webmMp4 ? ["--webm-vp9-mp4"] : hevc ? [nativeOutput ? "--hevc-mp4-native" : hevcMp4 ? "--hevc-mp4" : "--hevc-mov"] : avcMp4 ?
  [local ? "--local-avc-mp4" : chapters ? "--avc-chapters" : avcProbe ? "--avc-mp4-probe" : "--avc-mp4"] : local ? ["--local"] : []);
const heapBytes = hevc ? hevcHeapBytes : h264HeapBytes;
const stem = webmMp4 ? "within-webm-vp9-mp4" : hevcMp4 ? "within-mkv-hevc-mp4" : hevcMov ? "within-mkv-hevc-mov" : avcMp4 ? "within-mkv-avc-mp4" : "within-mkv-iso-clock";

const root = path.resolve(import.meta.dirname, ".."), scratch = process.env.TMPDIR;
assert.equal(process.platform, "linux");
assert.equal(path.dirname(scratch), path.join(root, "work"));
assert.match(path.basename(scratch), local ? /^iso-rebuild-[A-Za-z0-9]{6}$/ : /^ci-[A-Za-z0-9]{6}$/);
assert.equal(await realpath(scratch), scratch);
if (!local) assert.equal(process.env.WITHIN_CI_RUNTIME_OWNER, path.join(scratch, "ci-runtime-owner.json"));
const dir = path.join(scratch, "isoclock"), out = path.join(dir, "package"), ff = path.join(dir, "ffmpeg-8.1.2");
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
const file = path.join(ff, "libavformat/movenc.c");
const original = await readFile(file), patch = await text("patches/mov-fragmented-aac-exact-priming.patch");
const timedMuxer = webmMp4 ? fixedMp4Table(original) : avcMp4 || hevcMp4 ? makeMkvExactAacMovSource(original, patch).generated : isoMuxer(original, patch);
const muxer = chapters ? chapterMuxer(timedMuxer) : hevcMov ? hevcMovRoles(timedMuxer) : timedMuxer;
await writeFile(file, muxer);
const header = await text("h264-startup-dts.h");
assert.equal(sha(header), h264StartupHeaderSha256);
await writeFile(path.join(ff, "h264-startup-dts.h"), header, { flag: "wx" });
const patches = {};
if (hevc) {
  for (const [relative, derive] of [["libavformat/matroskadec.c", makeHevcMatroskaHeaderParser],
    ["libavcodec/hevc/parser.c", makeHevcKnownDtsParser]]) {
    const source = path.join(ff, relative);
    const { generated, proof } = derive(await readFile(source));
    await writeFile(source, generated);
    patches[relative] = proof;
  }
}
const prefix = await text("h264-startup-prefix.inc");
const wrapper = webmMp4 ? webmMp4Source(master,await text("webm-vp9-mp4.inc")) :
  hevcMp4 ? hevcMp4Source(master, prefix) : avcProbe ? avcProbeSource(master, prefix) :
  chapters ? chapterSource(master, prefix) : avcMp4 ? avcMp4Source(master, prefix) : isoSource(master, prefix, hevc);
await writeFile(path.join(ff, "specialist.c"), wrapper, { flag: "wx" });
const config = [
  "--cc=emcc", "--cxx=em++", "--ar=emar", "--ranlib=emranlib", "--nm=emnm", "--arch=wasm", "--target-os=none",
  "--enable-cross-compile",
  "--disable-everything", "--disable-autodetect", "--disable-programs", "--disable-doc", "--disable-debug", "--disable-network",
  "--disable-devices", "--disable-avdevice", "--disable-avfilter", "--enable-avformat", "--enable-avcodec",
  "--enable-avutil", "--disable-swscale", "--enable-swresample", "--enable-demuxer=matroska",
  ...(webmMp4 ? ["--enable-parser=vp9,opus","--enable-decoder=opus","--enable-encoder=alac"] :
    hevc ? ["--enable-parser=hevc,aac"] : ["--enable-decoder=h264", "--enable-parser=h264,aac"]),
  "--enable-bsf=aac_adtstoasc", hevcMov ? "--enable-muxer=mov" : avcMp4 || hevcMp4 || webmMp4 ? "--enable-muxer=mp4" : "--enable-muxer=mov,tgp",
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
  ...(hevcMov || nativeOutput ? ["-DWITHIN_AVIO_OUTPUT_BUFFER_SIZE=1048576"] : []), ...libraries,
  "-O3", "-flto", "-msimd128", "-sMALLOC=emmalloc", "-sFILESYSTEM=0", "-sMODULARIZE=1", "-sEXPORT_ES6=1",
  "-sENVIRONMENT=worker", "-sASSERTIONS=0", "-sWASM_BIGINT=1", "-sJSPI=1", '-sJSPI_EXPORTS=["within_remux"]',
  '-sJSPI_IMPORTS=["within_input_read","within_output_write","within_output_truncate","within_output_flush","within_output_rotate"]',
  "-sALLOW_MEMORY_GROWTH=0", "-sIMPORTED_MEMORY=1", "-sINITIAL_MEMORY=" + heapBytes, "-sMAXIMUM_MEMORY=" + heapBytes,
  "-sSTACK_SIZE=1048576", '-sEXPORTED_FUNCTIONS=["_within_remux"]', '-sEXPORTED_RUNTIME_METHODS=["ccall"]',
  "-Wl,--no-entry", "-o", "../package/" + stem + ".mjs"];
await run("emcc", link, ff);
await copyFile(path.join(ff, "COPYING.LGPLv2.1"), path.join(out, "LICENSE.LGPLv2.1"));
await copyFile(path.join(ff, "config_components.h"), path.join(out, "config_components.h"));
const files = {}, read = async name => {
  const data = await readFile(path.join(out, name));
  files[name] = { sha256: sha(data), bytes: data.length };
  return data;
};
checkBinary(await read(stem + ".wasm"), (await read(stem + ".mjs")).toString(), hevc);
await read("LICENSE.LGPLv2.1");
const components = (await read("config_components.h")).toString();
if (webmMp4) checkWebmMp4Components(components);
else if (hevcMp4) checkHevcMp4Components(components);
else if (avcMp4) checkAvcMp4Components(components);
else checkComponents(components, hevc);
if (!hevc && !avcMp4 && !webmMp4) {
  // Both 50666509528 and 50670220650 produced these exact bytes.
  assert.equal(files[stem + ".wasm"].sha256, "cc145fe7cea1619c7af9bc4bf46764e6fea1e862839699961f75498926430151");
  assert.equal(files[stem + ".mjs"].sha256, "32b042f6e4629a7ae178ac456a97fdf1a2cf365210957ea8098ae62a7000c127");
}
const proof = { head: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID, sdk, release, config, link, files, patches,
  wrapper: sha(wrapper), muxer: sha(muxer), header: sha(header), heapBytes, publicAcceptance: false };
await writeFile(path.join(out, "build.json"), JSON.stringify(proof, null, 2) + "\n", { flag: "wx" });
// Reuse the same pinned libraries for the second link. Both variants
// must generate the same JS glue, so only one copy ships to the browser.
if (local && avcMp4) {
  const wideDir = path.join(dir, "wide");
  await mkdir(wideDir);
  await writeFile(path.join(ff, "specialist.c"), avcProbeSource(master, prefix));
  await run("emcc", [...link.slice(0,-1), "../wide/" + stem + ".mjs"], ff);
  const glue = await readFile(path.join(wideDir,stem+".mjs"));
  assert.equal(sha(glue),files[stem+".mjs"].sha256);
  checkBinary(await readFile(path.join(wideDir,stem+".wasm")),glue.toString());
}
console.log(JSON.stringify(proof));
