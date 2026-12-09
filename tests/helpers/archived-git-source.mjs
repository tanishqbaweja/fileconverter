// An archived run authenticates its own source, never the current worktree.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));

export function readArchivedGitSource(revision, file, expectedSha256) {
  assert.match(revision, /^[a-f0-9]{40}$/u);
  assert.ok(typeof file === "string" && file.split("/").every(part => /^[a-zA-Z0-9_][a-zA-Z0-9._-]*$/u.test(part)));
  const bytes = execFileSync("git", ["show", `${revision}:${file}`], {
    cwd: root, windowsHide: true, maxBuffer: 1_048_576, timeout: 10_000,
  });
  assert.ok(bytes.length > 0);
  if (expectedSha256 !== undefined) {
    assert.match(expectedSha256, /^[a-f0-9]{64}$/u);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), expectedSha256, `${revision}:${file}`);
  }
  return bytes;
}
