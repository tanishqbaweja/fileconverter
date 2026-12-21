import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const sha = bytes => createHash("sha256").update(bytes).digest("hex");
export const reviewedProfilerSha = "77292eb5a034859355fb8412adb5ced96f0fdb9a10fd403f646e2194e7be1b52";

// e96647d6 added precisely three route entries. Only invert those lines
// for receipts recorded before that commit. Live recipes use the new file.
export function before3gpM4v(source) {
  assert.equal(sha(source),reviewedProfilerSha,"Unreviewed profiler changes");
  let prior = source.toString();
  for (const line of ['    "3gp-to-m4v",','  profileId === "3gp-to-m4v" ||','    route === "3gp-to-m4v" ||']) {
    const entry = line+"\n";
    assert.equal(prior.split(entry).length,2);
    prior = prior.replace(entry,"");
  }
  assert.equal(sha(prior),"b4ab56636eb381df7eeae9f18a28db8a8301c4f20b0e0f9a106b7eb0bad1965c");
  return Buffer.from(prior);
}
