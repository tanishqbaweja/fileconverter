// Non-Docker Emscripten build. All generated files live in a fresh owned
// work/ci-* or work/avc-rebuild-* directory.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { avcWebmSource, checkAvcWebmBinary, checkAvcWebmComponents, ffPin, vpxPin, modes, sha } from "./lib/avc-webm-build.mjs";

const root = path.resolve(import.meta.dirname, ".."), scratch = process.env.TMPDIR;
assert.equal(process.platform, "linux");
assert.equal(path.dirname(scratch), path.join(root, "work"));
assert.equal(await realpath(scratch), scratch);
assert.match(path.basename(scratch), /^(?:ci|avc-rebuild)-[A-Za-z0-9]{6}$/);
if (path.basename(scratch).startsWith("ci-"))
  assert.equal(process.env.WITHIN_CI_RUNTIME_OWNER, path.join(scratch, "ci-runtime-owner.json"));
const dir = path.join(scratch, "avc-webm"), out = path.join(dir, "package");
const ff = path.join(dir, "ffmpeg-8.1.2"), vpx = path.join(dir, "libvpx-1.16.0");
// libvpx embeds --prefix in vpx_codec_build_config(). Keep the logical
// prefix of the first browser-tested build, but relocate all actual writes
// into this run's private root. Never reuse the historical CI directory.
const logicalPrefix = "/home/runner/work/fileconverter/fileconverter/work/ci-Nv9NO8/avc-webm/install";
const sysroot = path.join(dir, "stage");
const prefix = path.join(sysroot, logicalPrefix);
assert.ok(prefix.startsWith(sysroot + path.sep));
await mkdir(dir);
await mkdir(out);

const run = async (cmd, args, cwd = dir) => {
  console.log(cmd, ...args);
  try {
    return (await promisify(execFile)(cmd, args, { cwd, windowsHide: true, maxBuffer: 16 * 1048576,
      env: { ...process.env, EMCC_CORES: "4", PKG_CONFIG_LIBDIR: path.join(prefix, "lib/pkgconfig"),
        PKG_CONFIG_PATH: "", PKG_CONFIG_SYSROOT_DIR: sysroot, WITHIN_VPX_DESTDIR: sysroot } })).stdout;
  } catch (error) {
    console.error(error.stderr?.slice(-3800));
    if (cmd === "emconfigure") console.error((await readFile(path.join(cwd, "ffbuild/config.log"), "utf8").catch(() => "")).slice(-3000));
    throw error;
  }
};
const sdk = await run("emcc", ["--version"]);
assert.match(sdk, /6\.0\.4 \(fe5be6afdff43ad58860d821fcc8572a23f92d19\)/);
async function fetchArchive(name, url, pin) {
  await run("curl", ["-fsSL", "--retry", "3", "--max-time", "180", url, "-o", name]);
  assert.equal(sha(await readFile(path.join(dir, name))), pin);
  await run("tar", ["-xf", name]);
}
await fetchArchive("vpx.tar.gz", "https://codeload.github.com/webmproject/libvpx/tar.gz/refs/tags/v1.16.0", vpxPin);
await fetchArchive("ffmpeg.tar.xz", "https://ffmpeg.org/releases/ffmpeg-8.1.2.tar.xz", ffPin);
const source = name => readFile(path.join(root, "media/ffmpeg", name), "utf8");
const vpxRecipe = await source("build-vpx.sh");
assert.equal(sha(vpxRecipe), "11bb4bb4d9650e82ec47a3b7ae4f6ca0c45b21261fc306e012594cd880a7dc7c");
const firstRecipe = vpxRecipe.replace("/src/libvpx", "./libvpx-1.16.0")
  .replace("/src/install", '"$PWD/install"').replace('make -j"$(nproc)"', "make -j4")
  .replace("--enable-multithread", "--disable-multithread")
  .replace('LDFLAGS="-pthread" ', "").replace(" -pthread", "");
assert.equal(sha(firstRecipe), "2f77cd453beaf28e1f9d54ab4debf5692111c4ab3f9f702b6329ecd628ef9241");
const localRecipe = firstRecipe.replace('"$PWD/install"', logicalPrefix)
  .replace("emmake make install", 'emmake make DESTDIR="$WITHIN_VPX_DESTDIR" install');
assert.ok(localRecipe.includes("--disable-multithread") && !localRecipe.includes("-pthread"));
await writeFile(path.join(dir, "vpx.sh"), localRecipe, { flag: "wx" });
await run("bash", ["vpx.sh"]);
assert.equal(await realpath(prefix), prefix);
await mkdir(path.join(dir, "install/lib"), { recursive: true });
await copyFile(path.join(prefix, "lib/libvpx.a"), path.join(dir, "install/lib/libvpx.a"));
const wrapper = avcWebmSource(await source("within_remux.c"));
await writeFile(path.join(ff, "specialist.c"), wrapper, { flag: "wx" });
const config = [
  "--cc=emcc", "--cxx=em++", "--ar=emar", "--ranlib=emranlib", "--nm=emnm", "--arch=wasm", "--target-os=none",
  "--enable-cross-compile", "--disable-everything", "--disable-autodetect", "--disable-programs", "--disable-doc",
  "--disable-debug", "--disable-network", "--disable-devices", "--disable-avdevice", "--disable-avfilter",
  "--disable-asm", "--disable-runtime-cpudetect", "--disable-iconv", "--disable-zlib", "--disable-bzlib", "--disable-lzma",
  "--pkg-config=/usr/bin/pkg-config", "--pkg-config-flags=--static", "--enable-libvpx",
  "--disable-pthreads", "--disable-w32threads", "--disable-os2threads",
  "--enable-avformat", "--enable-avcodec", "--enable-avutil", "--enable-swscale", "--enable-swresample",
  "--enable-demuxer=h264", "--enable-parser=h264", "--enable-decoder=h264", "--enable-encoder=libvpx_vp8,libvpx_vp9",
  "--enable-muxer=webm", "--enable-bsf=extract_extradata,vp9_superframe", "--extra-cflags=-O3 -fno-math-errno -msimd128 -I" + prefix + "/include",
  "--extra-ldflags=-O3 -L" + prefix + "/lib",
];
await run("emconfigure", ["./configure", ...config], ff);
checkAvcWebmComponents(await readFile(path.join(ff, "config_components.h"), "utf8"));
const libraries = ["avformat", "avcodec", "swresample", "swscale", "avutil"].map(n => "lib" + n + "/lib" + n + ".a");
await run("emmake", ["make", "-j4", ...libraries], ff);
const links = {}, files = {};
async function record(name) {
  const bytes = await readFile(path.join(out, name));
  files[name] = { bytes: bytes.length, sha256: sha(bytes) };
  return bytes;
}
for (const [mode, threads] of Object.entries(modes)) {
  const stem = "within-avc-webm-" + mode;
  const link = ["specialist.c", "-I.", "-DWITHIN_VIDEO_THREADS=" + threads, ...libraries, "../install/lib/libvpx.a",
    "-O3", "-flto", "-msimd128", "-sJSPI=1", '-sJSPI_EXPORTS=["within_remux"]',
    "-sIMPORTED_MEMORY=1", "-sALLOW_MEMORY_GROWTH=1", "-sINITIAL_MEMORY=33554432",
    "-sMAXIMUM_MEMORY=100663296", "-sMEMORY_GROWTH_LINEAR_STEP=8388608", "-sSTACK_SIZE=1048576",
    "-sMALLOC=emmalloc", "-sMODULARIZE=1", "-sEXPORT_ES6=1", "-sENVIRONMENT=worker", "-sFILESYSTEM=0", "-sASSERTIONS=0",
    "-sWASM_BIGINT=1", '-sEXPORTED_FUNCTIONS=["_within_remux"]', '-sEXPORTED_RUNTIME_METHODS=["ccall"]',
    '-sJSPI_IMPORTS=["within_input_read","within_output_write","within_output_truncate","within_output_flush","within_output_rotate"]',
    "-Wl,--no-entry", "-o", "../package/" + stem + ".mjs"];
  await run("emcc", link, ff);
  checkAvcWebmBinary(await record(stem + ".wasm"), (await record(stem + ".mjs")).toString());
  links[mode] = link;
}
for (const [base, name, dest] of [[vpx, "LICENSE", "LICENSE.libvpx"], [vpx, "PATENTS", "PATENTS.libvpx"],
  [ff, "COPYING.LGPLv2.1", "LICENSE.ffmpeg"], [ff, "config_components.h", "config_components.h"]]) {
  await copyFile(path.join(base, name), path.join(out, dest));
  await record(dest);
}
const proof = { head: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID, sdk, ffPin, vpxPin,
  wrapper: sha(wrapper), vpxRecipe: sha(localRecipe), config: config.map(flag => flag.replace(prefix, "$PREFIX")),
  links, files, publicAcceptance: false };
await writeFile(path.join(out, "build.json"), JSON.stringify(proof, null, 2) + "\n", { flag: "wx" });
console.log(JSON.stringify(proof));
