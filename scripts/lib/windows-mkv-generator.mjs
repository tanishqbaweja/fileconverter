// Native FFmpeg is ONLY a deterministic synthetic input generator. Its only
// input is the tracked HEVC/AAC seed; the browser's output is never passed in.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { lstat, mkdir, realpath, statfs, unlink } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { inspectStressHostMemory } from "./host-memory-preflight.mjs";
import { mkvHevcRegressionFixture as seed } from "./mkv-exact-aac-staged-reference.mjs";
import { hashLocalFile, linuxScalePlan } from "./linux-mkv-scale.mjs";
import { largeScalingFixtureArguments } from "./mkv-large-scaling.mjs";
import { near10GbFixtureArguments } from "./mkv-near10gb-scaling.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const revision = "7e3781e3ca8a9f5cc6ba14e05cc5fd12498bbaa9";
const probeSha256 = "fe5f8d41d50faf86054455b7a97d47b754aaf39fbe6883f4c0496767224a2629";

export async function generateWindowsInput(runtime, size, receipt) {
  const { directory, env } = runtime;
  assert.equal(path.dirname(directory), path.join(root, "work"));
  assert.equal(await realpath(directory), directory);
  assert.match(path.basename(directory), /^mkv-static-delivery-[a-zA-Z0-9]{6}$/);
  const plan = await linuxScalePlan(size); // same byte reference, no imported memory verdict
  const input = path.join(root, seed.file);
  assert.equal(await hashLocalFile(input), seed.sha256);
  const cwd = path.join(directory, "generator");
  await mkdir(cwd);
  const run = async (program, args, timeout = 90000) => (await promisify(execFile)(program, args,
    { cwd, env, timeout, maxBuffer: 2 * 1048576, windowsHide: true })).stdout.trim();
  await run("git", ["init", "-q"]);
  await run("git", ["-c", "core.autocrlf=false", "fetch", "-q", "--depth=1", "--no-tags",
    "https://github.com/FFmpeg/FFmpeg.git", revision]);
  assert.equal(await run("git", ["rev-parse", "FETCH_HEAD"]), revision);
  await run("git", ["-c", "core.autocrlf=false", "checkout", "-q", "--detach", revision]);
  // Use Git Bash's POSIX tools and the preinstalled native x64 compiler.
  const bash = "C:/Program Files/Git/bin/bash.exe";
  const native = path.join(cwd, "ffmpeg.exe");
  receipt.revision = revision;
  receipt.compiler = await run("gcc", ["-dumpmachine"]);
  assert.equal(receipt.compiler, "x86_64-w64-mingw32");
  console.log("WIN_BUILD configure");
  await run(bash, ["--noprofile", "--norc", "./configure", "--target-os=mingw32", "--arch=x86_64",
    "--disable-doc", "--disable-debug", "--disable-asm", "--disable-network", "--disable-autodetect",
    "--disable-optimizations", "--disable-programs", "--disable-everything", "--enable-ffmpeg",
    "--enable-protocol=file", "--enable-demuxer=matroska", "--enable-muxer=matroska",
    "--enable-parser=hevc,aac", "--enable-decoder=hevc,aac", "--extra-cflags=-w"], 480000);
  console.log("WIN_BUILD make");
  await run(bash, ["--noprofile", "--norc", "-c", "make -s -j3 SHELL=sh.exe ffmpeg.exe"], 600000);
  assert.equal(await realpath(native), native);
  receipt.sha256 = await hashLocalFile(native);
  const probe = path.join(directory, "within-test-generator.mkv");
  const args = largeScalingFixtureArguments(input, probe);
  args[args.indexOf("-stream_loop") + 1] = "1";
  await run(native, args);
  receipt.probe = await hashLocalFile(probe);
  assert.equal(receipt.probe, probeSha256, "Wrong generator bytes; do not scale");
  await unlink(probe);
  console.log("WIN_BUILD verified", receipt.probe);

  const disk = await statfs(directory);
  receipt.freeBytes = disk.bavail * disk.bsize;
  assert.ok(receipt.freeBytes >= plan.requiredDiskBytes);
  receipt.memory = await inspectStressHostMemory();
  assert.ok(receipt.memory.safeToStart);
  const source = path.join(directory, "within-test-scaled-hevc.mkv");
  const parameters = size === "5gb" ? largeScalingFixtureArguments : near10GbFixtureArguments;
  const start = Date.now();
  await run(native, parameters(input, source), 600000);
  receipt.generationMs = Date.now() - start;
  const info = await lstat(source);
  assert.ok(info.isFile() && !info.isSymbolicLink() && info.size === plan.sourceBytes);
  receipt.sourceSha256 = await hashLocalFile(source);
  assert.equal(receipt.sourceSha256, plan.sourceSha256);
  console.log("WIN_INPUT verified", info.size, receipt.sourceSha256);
  return { source, plan };
}
