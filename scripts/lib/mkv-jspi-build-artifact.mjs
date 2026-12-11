// Authenticate a completed hosted code build before any browser can select it.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { loadQualifiedHeaderNativeCache } from "./mkv-header-native-cache.mjs";
import { readEmscriptenExportAbi } from "./wasm-export-abi.mjs";
import { readWasmMemoryLimits } from "./wasm-memory-limits.mjs";
import { deriveMkvEditListBuildRecipe } from "../../media/ffmpeg/mkv-edit-list-build-recipe.mjs";
import { deriveMkvDualLinkRecipe, deriveMkvJspiLink } from "./mkv-jspi-build-recipe.mjs";

const root = path.resolve(import.meta.dirname, "../.."), repo = "tanishqbaweja/fileconverter";
const maxZip = 4 * 1048576, sha = value => createHash("sha256").update(value).digest("hex");
const receiptName = "mkv-jspi-receipt.json";
const limits = { "within-direct.mjs": 256 * 1024, "within-direct.wasm": 8 * 1048576, "LICENSE.ffmpeg-lgpl3": 32768, [receiptName]: 32768 };

export function checkMkvJspiBuildEnvelope(run, artifact, runId, head, zip) {
  assert.match(runId, /^[1-9]\d{1,14}$/); assert.match(head, /^[a-f0-9]{40}$/);
  assert.equal(String(run.id), runId); assert.equal(run.workflow_id, 449376907);
  assert.equal(run.path, ".github/workflows/mkv-jspi-candidate.yml");
  assert.equal(run.repository.full_name, repo); assert.equal(run.head_repository.full_name, repo);
  assert.equal(run.head_sha, head); assert.equal(run.head_branch, "media-options");
  assert.equal(run.event, "push"); assert.equal(run.status, "completed"); assert.equal(run.conclusion, "success");
  assert.ok(Number.isSafeInteger(run.run_attempt) && run.run_attempt >= 1);
  assert.ok(Number.isSafeInteger(artifact.id) && artifact.id > 0);
  assert.equal(artifact.name, `corrected-mkv-jspi-${runId}`); assert.equal(artifact.expired, false);
  assert.equal(String(artifact.workflow_run.id), runId); assert.equal(artifact.workflow_run.head_sha, head);
  assert.equal(artifact.workflow_run.head_branch, "media-options");
  assert.match(artifact.digest, /^sha256:[0-9a-f]{64}$/);
  assert.ok(Number.isSafeInteger(artifact.size_in_bytes) && artifact.size_in_bytes > 0 && artifact.size_in_bytes <= maxZip);
  if (zip) { assert.equal(zip.length, artifact.size_in_bytes); assert.equal(`sha256:${sha(zip)}`, artifact.digest); }
}

export async function loadMkvJspiBuildArtifact(runId, head, runtime) {
  assert.match(runId, /^[1-9]\d{1,14}$/); assert.match(head, /^[a-f0-9]{40}$/);
  assert.equal(path.dirname(runtime.directory), path.join(root, "work"));
  assert.match(path.basename(runtime.directory), /^mkv-jspi-artifact-[A-Za-z0-9]{6}$/);
  assert.equal(await realpath(runtime.directory), runtime.directory);
  const run = promisify(execFile), env = { ...runtime.env, GH_PROMPT_DISABLED: "true" };
  const external = async (app, args, maxBuffer) => (await run(app, args, { cwd: root, env, encoding: "buffer", windowsHide: true, timeout: 45000, maxBuffer })).stdout;
  const gh = (endpoint, cap = 131072) => external("gh", ["api", `repos/${repo}/actions/${endpoint}`], cap);
  const [details, listed] = await Promise.all([gh(`runs/${runId}`), gh(`runs/${runId}/artifacts?per_page=10`)]);
  const identity = JSON.parse(details), { total_count, artifacts } = JSON.parse(listed);
  assert.equal(total_count, 1); assert.equal(artifacts.length, 1); const artifact = artifacts[0];
  checkMkvJspiBuildEnvelope(identity, artifact, runId, head);
  const archive = await gh(`artifacts/${artifact.id}/zip`, maxZip);
  checkMkvJspiBuildEnvelope(identity, artifact, runId, head, archive);
  const file = path.join(runtime.directory, "corrected-mkv-jspi.zip"); await writeFile(file, archive, { flag: "wx" });
  const tar = process.platform === "win32" ? path.join(process.env.SystemRoot ?? "C:/Windows", "System32/tar.exe") : "tar";
  const entries = (await external(tar, ["-tf", file], 8192)).toString("utf8").trimEnd().split(/\r?\n/);
  assert.deepEqual(entries.sort(), Object.keys(limits).sort());
  const bodies = new Map();
  for (const name of entries) bodies.set(name, await external(tar, ["-xOf", file, name], limits[name]));
  const proof = JSON.parse(bodies.get(receiptName)); bodies.delete(receiptName);
  assert.equal(proof.schemaVersion, 1); assert.equal(proof.status, "verified-private-js-promise-integration-build-only");
  assert.deepEqual(proof.job, { GITHUB_RUN_ID: runId, GITHUB_RUN_ATTEMPT: String(identity.run_attempt), GITHUB_JOB: "corrected-mkv-jspi", GITHUB_SHA: head });
  assert.equal(proof.mediaInputs, 0);
  for (const claim of ["browserRun", "memoryAcceptance", "speedGainProven", "publicAcceptance"]) assert.equal(proof[claim], false);
  assert.equal(proof.engineManagedStackBytes, null); assert.equal(proof.sameNativeSourcesAndLibraryConfiguration, true);

  const { proof: control } = await loadQualifiedHeaderNativeCache(root);
  assert.deepEqual(proof.control, { originalQualifiedHead: control.head, originalQualifiedRun: control.runId, tenArtifactsByteIdentical: true, artifacts: control.build.artifacts });
  const { generated, ...link } = deriveMkvJspiLink(await readFile(path.join(root, "media/ffmpeg/build-remux.sh"), "utf8"));
  assert.ok(generated); assert.deepEqual(proof.link, link);
  const originalRecipe = deriveMkvEditListBuildRecipe(await readFile(path.join(root, "media/ffmpeg/reproduce-nondocker.sh")), { exactAac: true });
  assert.equal(proof.dualRecipeSha256, deriveMkvDualLinkRecipe(originalRecipe.generated).sha256);
  assert.deepEqual(proof.candidate, Object.fromEntries([...bodies].map(([name, body]) => [name, { bytes: body.length, sha256: sha(body) }])));
  assert.deepEqual(proof.candidate["LICENSE.ffmpeg-lgpl3"], control.build.artifacts["LICENSE.ffmpeg-lgpl3"]);
  const wasm = bodies.get("within-direct.wasm"), loader = bodies.get("within-direct.mjs").toString("utf8");
  assert.ok(loader.includes("WebAssembly.Suspending") && loader.includes("WebAssembly.promising") && WebAssembly.validate(wasm));
  assert.deepEqual(readWasmMemoryLimits(wasm), control.build.wasmMemory); assert.deepEqual(proof.wasmMemory, control.build.wasmMemory);
  assert.deepEqual(proof.abi, readEmscriptenExportAbi(loader, wasm));
  const { exportName: candidateName, ...candidateSignature } = proof.abi;
  const { exportName: controlName, ...controlSignature } = control.abi;
  assert.ok(candidateName && controlName); assert.deepEqual(candidateSignature, controlSignature);
  return { proof, bodies, archive: { artifactId: artifact.id, sha256: sha(archive), bytes: archive.length, workflowId: identity.workflow_id } };
}
