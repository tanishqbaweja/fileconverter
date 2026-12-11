import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { checkMkvJspiBuildEnvelope, verifyMkvUnsharedArtifact } from "../scripts/lib/mkv-jspi-build-artifact.mjs";
import { deriveMkvEditListBuildRecipe } from "../media/ffmpeg/mkv-edit-list-build-recipe.mjs";
import { makeH264ProbeDecoderLibraries } from "../media/ffmpeg/mkv-h264-probe-decoder-candidate.mjs";
import { deriveMkvDualLinkRecipe, deriveMkvJspiLink } from "../scripts/lib/mkv-jspi-build-recipe.mjs";
import { deriveMkvUnsharedLibraries, deriveMkvUnsharedLink } from "../scripts/lib/mkv-unshared-link.mjs";

const here = name => readFile(new URL(`../${name}`, import.meta.url), "utf8");
const facts = bytes => ({ bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });

test("the private code handoff requires an exact successful hosted job and authenticated archive", () => {
  const runId = "42", head = "a".repeat(40), zip = Buffer.from("small deterministic envelope test");
  const repo = { full_name: "tanishqbaweja/fileconverter" };
  const run = { id: 42, workflow_id: 449376907, path: ".github/workflows/mkv-jspi-candidate.yml", repository: repo, head_repository: repo,
    head_sha: head, head_branch: "media-options", event: "push", status: "completed", conclusion: "success", run_attempt: 1 };
  const artifact = { id: 43, name: "corrected-mkv-jspi-42", expired: false, size_in_bytes: zip.length,
    digest: `sha256:${createHash("sha256").update(zip).digest("hex")}`, workflow_run: { id: 42, head_sha: head, head_branch: "media-options" } };
  checkMkvJspiBuildEnvelope(run, artifact, runId, head, zip);
  for (const invalid of [{ ...run, status: "queued" }, { ...run, conclusion: "failure" }, { ...run, head_branch: "main" }, { ...run, workflow_id: 449376908 }])
    assert.throws(() => checkMkvJspiBuildEnvelope(invalid, artifact, runId, head));
  assert.throws(() => checkMkvJspiBuildEnvelope(run, { ...artifact, expired: true }, runId, head));
  assert.throws(() => checkMkvJspiBuildEnvelope(run, artifact, runId, head, Buffer.alloc(zip.length)));
  const unshared = { ...artifact, name: "corrected-mkv-unshared-jspi-42" };
  checkMkvJspiBuildEnvelope(run, unshared, runId, head, zip, { unshared: true });
  assert.throws(() => checkMkvJspiBuildEnvelope(run, unshared, runId, head, zip));
  assert.throws(() => checkMkvJspiBuildEnvelope(run, artifact, runId, head, zip, { unshared: true }));
});

test("the candidate test uses the real localhost-only stage and is never accepted as a public or scale proof", async () => {
  const runner = await here("scripts/qualify-mkv-direct-reuse.mjs"), packageCode = await here("scripts/lib/mkv-static-package.mjs");
  assert.match(runner, /if \(borrowedSmall\) assert\.ok\(unsharedJspi && headerProductionStaticSmall,/);
  assert.match(runner, /if \(borrowWriteAb\) assert\.ok\(unsharedJspi && headerProductionStaticSuspensionAb,/);
  assert.match(runner, /if \(jspiArtifact\) assert\.ok\(braveQualification && inspectStaticMedia,/);
  assert.match(runner, /sharedArrayBufferBytes, \(unsharedJspi \? 0 : row\.metrics\.peakWasmMemoryBytes\) \+ 4/);
  assert.match(runner, /passed-private-brave-jspi-small-not-scale-or-public-acceptance/);
  assert.match(runner, /const packageLayout = headerProductionStatic \? await stagePrivateMkvStaticPackage\(\{ root, directory: runtime\.directory, jspiExperiment: baseline\.jspiExperiment \}\)/);
  assert.match(packageCode, /assertExactMkvHeaderArtifact\(bytes, selectedArtifacts\[name\], name\)/);
  assert.match(packageCode, /await assert.rejects\(lstat\(path.join\(client, "engines", "remux-qualification"\)\), \{ code: "ENOENT" \}\)/);
});

test("unshared handoff reads the actual Wasm declaration and ABI rather than trusting receipt labels", async () => {
  // Minimal import/export module for the validator unit test. It never runs
  // and is not a replacement for a native build or for a browser conversion.
  const fixture = shared => Buffer.from([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 11, 1, 1, 101, 1, 109, 2, shared ? 3 : 1, 128, 3, 128, 8,
    3, 2, 1, 0, 7, 5, 1, 1, 102, 0, 0, 10, 6, 1, 4, 0, 65, 0, 11,
  ]);
  const buildRemux = await here("media/ffmpeg/build-remux.sh");
  const buildLibraries = Buffer.from(await here("media/ffmpeg/build-libraries.sh"));
  const reproduce = Buffer.from(await here("media/ffmpeg/reproduce-nondocker.sh"));
  const inputs = { buildRemux, buildLibraries, reproduce };
  const { generated: config, ...configureProof } = deriveMkvUnsharedLibraries(makeH264ProbeDecoderLibraries(buildLibraries).generated);
  const { generated: link, ...linkProof } = deriveMkvUnsharedLink(deriveMkvJspiLink(buildRemux).generated);
  assert.ok(config && link);
  const abi = { exportName: "f", symbol: "_within_remux", parameters: [], results: [127], parameterCount: 0 };
  const wasmMemory = [{ imported: true, initialPages: 384, maximumPages: 1024, shared: true }];
  const bodies = new Map([["within-direct.wasm", fixture(false)],
    ["within-direct.mjs", Buffer.from('Module["_within_remux"]=wasmExports["f"];WebAssembly.Suspending;WebAssembly.promising;')],
    ["LICENSE.ffmpeg-lgpl3", Buffer.from("test License bytes")]]);
  const manifest = files => Object.fromEntries([...files].map(([name, bytes]) => [name, facts(bytes)]));
  const artifacts = { ...manifest(bodies), "within_remux.c": facts(Buffer.from("wrapper")), "config-components.h": facts(Buffer.from("inventory")) };
  const control = { head: "golden-head", runId: "golden-run", build: { artifacts, wasmMemory }, abi };
  const proof = {
    status: "verified-private-unshared-jspi-build-only", artifacts: manifest(bodies), abi,
    wasmMemory: wasmMemory.map(spec => ({ ...spec, shared: false })),
    recipeSha256: deriveMkvDualLinkRecipe(deriveMkvEditListBuildRecipe(reproduce, { exactAac: true }).generated, { unshared: true }).sha256,
    control: { originalQualifiedHead: control.head, originalQualifiedRun: control.runId, tenArtifactsByteIdentical: true, artifacts, wasmMemory,
      sharedJspiArtifacts: manifest(new Map(bodies).set("within-direct.wasm", fixture(true))) },
    buildProof: { configureProof, linkProof, componentsSha256: artifacts["config-components.h"].sha256,
      wrapperSha256: artifacts["within_remux.c"].sha256, exactComponentConfiguration: true, configuredWithoutThreads: true },
  };
  verifyMkvUnsharedArtifact(proof, bodies, control, inputs);
  const actualShared = new Map(bodies).set("within-direct.wasm", fixture(true));
  assert.throws(() => verifyMkvUnsharedArtifact({ ...proof, artifacts: manifest(actualShared) }, actualShared, control, inputs), /actually declare unshared/);
  assert.throws(() => verifyMkvUnsharedArtifact({ ...proof, abi: { ...abi, results: [] } }, bodies, control, inputs));
  assert.throws(() => verifyMkvUnsharedArtifact({ ...proof, recipeSha256: "wrong" }, bodies, control, inputs));
  assert.throws(() => verifyMkvUnsharedArtifact({ ...proof, buildProof: { ...proof.buildProof, exactComponentConfiguration: false } }, bodies, control, inputs));
});
