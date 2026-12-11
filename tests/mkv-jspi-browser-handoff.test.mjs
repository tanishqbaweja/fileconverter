import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { checkMkvJspiBuildEnvelope } from "../scripts/lib/mkv-jspi-build-artifact.mjs";

const here = name => readFile(new URL(`../${name}`, import.meta.url), "utf8");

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
});

test("the candidate test uses the real localhost-only stage and is never accepted as a public or scale proof", async () => {
  const runner = await here("scripts/qualify-mkv-direct-reuse.mjs"), packageCode = await here("scripts/lib/mkv-static-package.mjs");
  assert.match(runner, /if \(jspiArtifact\) assert\.ok\(braveQualification && headerProductionStaticSmall,/);
  assert.match(runner, /passed-private-brave-jspi-small-not-scale-or-public-acceptance/);
  assert.match(runner, /const packageLayout = headerProductionStatic \? await stagePrivateMkvStaticPackage\(\{ root, directory: runtime\.directory, jspiExperiment: baseline\.jspiExperiment \}\)/);
  assert.match(packageCode, /assertExactMkvHeaderArtifact\(bytes, selectedArtifacts\[name\], name\)/);
  assert.match(packageCode, /await assert.rejects\(lstat\(path.join\(client, "engines", "remux-qualification"\)\), \{ code: "ENOENT" \}\)/);
});
