// The separate Windows host must first pass three repeated writes and one
// fresh session on the same Chrome binaries. No inherited memory approval.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { checkSave, checkRetirement, checkWindow } from "./windows-mkv-gates.mjs";
import { linuxScalePlan } from "./linux-mkv-scale.mjs";

const base = "2026-12-21T07-56-21Z-windows-mkv-5gb";
const read = suffix => readFile(new URL("../../evidence/" + base + suffix, import.meta.url));
const sha = buffer => createHash("sha256").update(buffer).digest("hex");

export async function verifiedFive() {
  const [summary, raw, packed] = await Promise.all([".json", "-report.json", "-native.json.gz"].map(read));
  const hash = sha(summary);
  assert.equal(hash, "32617e669f0e264e8bab8de3e1c497333663ccd8932a0e3f397ddf0547516592");
  const { archive, rows, head } = JSON.parse(summary);
  assert.equal(sha(raw), archive.rawSha256);
  assert.equal(sha(packed), archive.packedSha256);
  const r = JSON.parse(raw), native = JSON.parse(gunzipSync(packed, { maxOutputLength: 96 * 1048576 }));
  assert.ok(r.passed && !r.publicAcceptance && !r.localFailureOverridden && r.headless &&
    !r.browserServicesDisabled && r.syntheticOnly && !r.nativeConversion &&
    r.scratchRemoved && r.serverClosed && r.head === head);
  assert.equal(r.nativeSha256, archive.packedSha256);
  assert.deepEqual(r.failures, []);
  assert.deepEqual(r.plan, await linuxScalePlan("5gb"));
  assert.deepEqual(r.sessions.map(s => s.jobs.length), [3,1]);
  assert.notDeepEqual(r.sessions[0].identity, r.sessions[1].identity);
  assert.deepEqual(rows.map(x => x.valid), [606,595,623,614]);
  for (const [n, s] of r.sessions.entries()) {
    assert.equal(s.denied, 0);
    assert.ok(s.closed && s.profileRemoved && s.birthCleanup.allObservedBirthsAbsent);
    for (const j of s.jobs) {
      const row = rows[3*n+j.index];
      assert.ok(j.outputRemoved && j.completeByteMatch && row.passed);
      checkSave(r.plan, j);
      checkRetirement(s.workers, j.index);
      assert.deepEqual(j.memory, checkWindow(native[n], j, s.blank));
      assert.equal(row.peakMiB, j.memory.incrementalPrivateMiB);
      assert.equal(row.cleanupMiB, (j.after.privateBytes - s.loaded.privateBytes) / 1048576);
      assert.ok(row.cleanupMiB <= 96);
    }
  }
  return { base, hash, head, browser: r.browser, page: r.page.sha256, workers: r.workers,
    generator: r.generator.revision, recovery: r.recovery, monitor: r.sessions[0].census.generatedSha256 };
}
