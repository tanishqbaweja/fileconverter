// Hosted compile and static verification only; never selects or handles media.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFile, lstat, mkdir, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { createOwnedRuntimeScratch } from "./lib/owned-runtime-scratch.mjs";
import { deriveMkvJspiHostedBuilder, deriveMkvJspiLink, deriveMkvDualLinkRecipe } from "./lib/mkv-jspi-build-recipe.mjs";
import { deriveMkvEditListBuildRecipe } from "../media/ffmpeg/mkv-edit-list-build-recipe.mjs";
import { loadQualifiedHeaderNativeCache } from "./lib/mkv-header-native-cache.mjs";
import { assertExactMkvHeaderRebuild, assertExactMkvHeaderArtifact } from "./verify-mkv-hevc-header-reproduction.mjs";
import { readWasmMemoryLimits } from "./lib/wasm-memory-limits.mjs";
import { readEmscriptenExportAbi } from "./lib/wasm-export-abi.mjs";

const root = path.resolve(import.meta.dirname, ".."), work = path.join(root, "work");
const sha = value => createHash("sha256").update(value).digest("hex");
const bounded = async (directory, name, maximum) => {
  assert.match(name, /^[a-zA-Z0-9_.-]+$/); assert.ok(name !== "." && name !== "..");
  const file = path.join(directory, name), stat = await lstat(file);
  assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.size >= 1 && stat.size <= maximum);
  assert.equal(await realpath(file), file);
  const bytes = await readFile(file); assert.equal(bytes.length, stat.size); return bytes;
};

async function verifyOwner(env) {
  assert.equal(process.platform, "linux"); assert.equal(env.GITHUB_ACTIONS, "true");
  assert.equal(env.GITHUB_REF, "refs/heads/media-options"); assert.equal(env.GITHUB_JOB, "corrected-mkv-jspi");
  const file = env.WITHIN_CI_RUNTIME_OWNER, ci = path.dirname(file);
  assert.equal(path.dirname(ci), work); assert.equal(path.basename(file), "ci-runtime-owner.json");
  assert.match(path.basename(ci), /^ci-[a-zA-Z0-9]{6}$/); assert.equal(await realpath(ci), ci);
  const identity = await lstat(ci, { bigint: true }), record = JSON.parse(await bounded(ci, "ci-runtime-owner.json", 8192));
  const job = Object.fromEntries(["GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT", "GITHUB_JOB", "GITHUB_SHA"].map(key => [key, env[key]]));
  assert.deepEqual(record, { schemaVersion: 1, directory: ci, dev: String(identity.dev), ino: String(identity.ino), job });
  return { ci, job };
}

async function prepareLink(build, out) {
  const parent = process.env.WITHIN_MKV_TIMELINE_BUILD_ROOT;
  assert.equal(path.dirname(parent), work); assert.match(path.basename(parent), /^mkv-timeline-builder-[a-zA-Z0-9]{6}$/);
  assert.equal(build, path.join(parent, "build")); assert.equal(out, path.join(parent, "compiled"));
  assert.equal(await realpath(build), build); assert.equal(await realpath(out), out);
  const { generated, ...proof } = deriveMkvJspiLink((await bounded(build, "build-remux.sh", 65536)).toString("utf8"));
  const output = path.join(out, "jspi"); await mkdir(output);
  await writeFile(path.join(build, "build-remux-jspi.sh"), generated, { flag: "wx", mode: 0o700 });
  await writeFile(path.join(output, "link-proof.json"), JSON.stringify(proof), { flag: "wx" });
}

async function compile() {
  const runtime = await createOwnedRuntimeScratch("mkv-jspi-builder-");
  try {
    // reproduce-nondocker.sh intentionally puts the SDK Node on PATH for
    // Emscripten. The repository build helper must keep the workflow Node.
    const workflowNode = await realpath(process.execPath);
    assert.ok(path.isAbsolute(workflowNode));
    const original = await bounded(path.join(root, "media/ffmpeg"), "build-mkv-edit-list-candidate.mjs", 65536);
    const builder = deriveMkvJspiHostedBuilder(original.toString("utf8"));
    const file = path.join(runtime.directory, "builder.mjs"); await writeFile(file, builder.generated, { flag: "wx" });
    const child = spawn(process.execPath, [file, "--verify-hevc-header-reproduction"], { cwd: root, windowsHide: true,
      env: { ...runtime.env, WITHIN_MKV_JSPI_NODE: workflowNode, WITHIN_MKV_JSPI_LINK_HELPER: import.meta.filename }, stdio: "inherit" });
    await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", (code, signal) => code === 0 ? resolve() : reject(new Error(`Dual native linker exited ${code}/${signal}`)));
    });
  } finally { await runtime.close(); }
}

async function verify({ ci, job }) {
  const { proof: qualified } = await loadQualifiedHeaderNativeCache(root);
  const control = path.join(ci, "mkv-timeline-artifacts"), candidate = path.join(ci, "mkv-jspi-artifacts");
  for (const p of [control, candidate]) assert.equal(await realpath(p), p);
  const controlProof = JSON.parse(await bounded(control, "mkv-edit-list-build-proof.json", 32768));
  assertExactMkvHeaderRebuild(qualified, controlProof, job);
  for (const [name, expected] of Object.entries(qualified.build.artifacts))
    assertExactMkvHeaderArtifact(await bounded(control, name, 8 * 1048576), expected, name);
  assert.deepEqual((await readdir(candidate)).sort(), ["LICENSE.ffmpeg-lgpl3", "dual-recipe.sha256", "link-proof.json", "within-direct.mjs", "within-direct.wasm"]);
  const baseline = await bounded(path.join(root, "media/ffmpeg"), "build-remux.sh", 65536);
  const { generated, ...expectedLink } = deriveMkvJspiLink(baseline.toString("utf8"));
  assert.ok(generated.includes("-sJSPI=1"));
  const link = JSON.parse(await bounded(candidate, "link-proof.json", 4096)); assert.deepEqual(link, expectedLink);
  const recipeBytes = await bounded(path.join(root, "media/ffmpeg"), "reproduce-nondocker.sh", 65536);
  const recipe = deriveMkvDualLinkRecipe(deriveMkvEditListBuildRecipe(recipeBytes, { exactAac: true }).generated);
  assert.equal((await bounded(candidate, "dual-recipe.sha256", 128)).toString(), recipe.sha256 + "\n");
  const wasm = await bounded(candidate, "within-direct.wasm", 8 * 1048576), glue = await bounded(candidate, "within-direct.mjs", 256 * 1024);
  const license = await bounded(candidate, "LICENSE.ffmpeg-lgpl3", 32768);
  assertExactMkvHeaderArtifact(license, qualified.build.artifacts["LICENSE.ffmpeg-lgpl3"], "LICENSE.ffmpeg-lgpl3");
  assert.notEqual(sha(wasm), qualified.build.artifacts["within-direct.wasm"].sha256);
  assert.notEqual(sha(glue), qualified.build.artifacts["within-direct.mjs"].sha256);
  assert.ok(WebAssembly.validate(wasm));
  const text = glue.toString("utf8");
  assert.ok(text.includes("WebAssembly.Suspending") && text.includes("WebAssembly.promising"));
  assert.doesNotMatch(text, /asyncify_(?:start|stop)_(?:rewind|unwind)/);
  assert.match(text, /\bwithin-direct\.wasm\b/);
  const memory = readWasmMemoryLimits(wasm); assert.deepEqual(memory, qualified.build.wasmMemory);
  const abi = readEmscriptenExportAbi(text, wasm);
  const signature = ({ symbol, parameters, results, parameterCount }) => ({ symbol, parameters, results, parameterCount });
  assert.deepEqual(signature(abi), signature(qualified.abi));
  const packaged = Object.fromEntries(Object.entries({ "within-direct.mjs": glue, "within-direct.wasm": wasm, "LICENSE.ffmpeg-lgpl3": license })
    .map(([name, bytes]) => [name, { bytes: bytes.length, sha256: sha(bytes) }]));
  const receipt = { schemaVersion: 1, status: "verified-private-js-promise-integration-build-only", job,
    control: { originalQualifiedHead: qualified.head, originalQualifiedRun: qualified.runId, tenArtifactsByteIdentical: true,
      artifacts: qualified.build.artifacts }, candidate: packaged, wasmMemory: memory, abi, link, dualRecipeSha256: recipe.sha256,
    sameNativeSourcesAndLibraryConfiguration: true, engineManagedStackBytes: null, mediaInputs: 0, browserRun: false,
    memoryAcceptance: false, speedGainProven: false, publicAcceptance: false };
  const file = path.join(candidate, "mkv-jspi-receipt.json");
  await writeFile(file, JSON.stringify(receipt, null, 2) + "\n", { flag: "wx" });
  assert.doesNotMatch(candidate, /[\r\n]/);
  await appendFile(process.env.GITHUB_OUTPUT, `package=${candidate}\n`);
  console.log(JSON.stringify(receipt));
}

assert.equal(process.version, "v24.7.0", "The JSPI build helper needs the exact workflow Node, not the SDK PATH alias");
const args = process.argv.slice(2), owner = await verifyOwner(process.env);
if (args[0] === "--verify-node-pin" || args[0] === "--prepare-link") {
  assert.equal(await realpath(process.execPath), process.env.WITHIN_MKV_JSPI_NODE);
}
if (args[0] === "--prepare-link") { assert.equal(args.length, 3); await prepareLink(args[1], args[2]); }
else if (args[0] === "--verify-node-pin") {
  assert.equal(args.length, 1);
  console.log(JSON.stringify({ status: "workflow-node-verified-after-sdk-path-change", node: process.version }));
}
else if (args[0] === "--verify") { assert.equal(args.length, 1); await verify(owner); }
else { assert.deepEqual(args, []); await compile(); }
