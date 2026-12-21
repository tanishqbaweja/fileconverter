// A byte-bound rebuild: neither a new runner ID nor its timestamps belong
// in the shipped tree. The compiler, recipe, libraries and outputs must agree.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { createOwnedRuntimeScratch } from "./lib/owned-runtime-scratch.mjs";
import { assembleAacCopy, fetchAacCopy } from "./lib/stage-mkv-aac.mjs";

const root = path.resolve(import.meta.dirname, "..");
const published = path.join(root, "public", "engines", "mkv-aac");
const rebuilt = path.join(root, "work", "mkv-aac-nondocker-output");
const [mode] = process.argv.slice(2);
assert.equal(process.argv.length, 3);
if (mode === "--install-verified") {
  const temp = await createOwnedRuntimeScratch("aac-install-");
  try { await assembleAacCopy(root, await fetchAacCopy(root, temp), published, true); }
  finally { await temp.close(); }
} else if (mode === "--ci-output") {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(path.dirname(process.env.TMPDIR), path.join(root, "work"));
  await assembleAacCopy(root, path.join(process.env.TMPDIR, "aac-copy/package"), rebuilt, false);
} else {
  assert.equal(mode, "--rebuild");
  assert.equal(process.platform, "linux");
  const temp = await createOwnedRuntimeScratch("aac-rebuild-");
  try {
    await promisify(execFile)(process.execPath, ["scripts/build-mkv-aac.mjs", "--local"], {
      cwd: root, env: temp.env, windowsHide: true, timeout: 1500000, maxBuffer: 1048576,
    });
    await assembleAacCopy(root, path.join(temp.directory, "aac-copy/package"), rebuilt, false);
  } finally { await temp.close(); }
}
