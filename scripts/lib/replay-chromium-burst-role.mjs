// Offline diagnostic proof. Keep the native memory rows authoritative.
import assert from "node:assert/strict";
import { burstRoleLimits } from "./chromium-burst-role-witness.mjs";

export const sameChromiumBirth = (a, b) => ["pid", "parentPid", "createdAt", "creationFileTime"].every(key => a[key] === b[key]);
const nativeBirth = (sample, expected) => {
  const matches = sample.processes.filter(p => p.pid === expected.pid);
  return matches.length === 1 && sameChromiumBirth(matches[0], expected) ? matches[0] : null;
};

export function replayChromiumBurstRoles(witness, samples) {
  assert.equal(witness.scope, "bounded-cdp-role-witness-not-memory-acceptance");
  for (const key of ["acceptanceMetric", "memoryFormulaChanged", "processesExcluded"]) assert.equal(witness[key], false);
  assert.equal(witness.maximumPending, 1); assert.equal(witness.queuedRequests, 0);
  const { minimumBytes, ...limits } = witness.limits;
  assert.ok(Number.isSafeInteger(minimumBytes) && minimumBytes > 0 && minimumBytes <= burstRoleLimits.minimumBytes);
  assert.deepEqual({ minimumBytes: burstRoleLimits.minimumBytes, ...limits }, burstRoleLimits);
  assert.ok(Array.isArray(witness.rows) && witness.rows.length <= limits.maximumQueries);
  const bySequence = new Map(samples.map(row => [row.sequence, row]));
  assert.equal(bySequence.size, samples.length);
  const native = reference => {
    const row = bySequence.get(reference.sequence);
    assert.equal(row?.timestamp, reference.timestamp);
    assert.ok(Array.isArray(row.processes) && Number.isSafeInteger(row.privateBytes));
    assert.equal(row.processes.reduce((sum, p) => sum + p.privateBytes, 0), row.privateBytes);
    assert.ok(nativeBirth(row, witness.root));
    return row;
  };
  const blank = native(witness.blank), classified = [], seen = [];
  for (const row of witness.rows) {
    const before = native(row.before), beforeMs = Date.parse(before.timestamp);
    assert.ok(before.sequence > blank.sequence && beforeMs <= row.requestedAt && row.requestedAt - beforeMs <= limits.maximumBracketDelayMs);
    const after = row.status === "finished" ? native(row.after) : null;
    if (after) {
      assert.ok(after.sequence > before.sequence && row.repliedAt >= row.requestedAt && row.repliedAt - row.requestedAt <= limits.maximumQueryMs);
      assert.ok(Date.parse(after.timestamp) > row.repliedAt && Date.parse(after.timestamp) - row.repliedAt <= limits.maximumBracketDelayMs);
    }
    assert.ok(row.candidates.length > 0 && row.candidates.length <= limits.maximumCandidatesPerQuery);
    for (const c of row.candidates) {
      assert.ok(!seen.some(x => sameChromiumBirth(x, c.identity)));
      seen.push(c.identity);
      const first = nativeBirth(before, c.identity);
      assert.ok(first && first.pid !== witness.root.pid && first.executableName.toLowerCase() === "chrome.exe");
      assert.ok(Date.parse(first.createdAt) > Date.parse(blank.timestamp) && Date.parse(first.createdAt) <= beforeMs);
      assert.equal(first.privateBytes, c.triggerPrivateBytes); assert.ok(c.triggerPrivateBytes >= minimumBytes);
      assert.ok(c.cdpType === null || /^[A-Za-z0-9_. -]{1,128}$/.test(c.cdpType) && c.cdpType.trim() === c.cdpType && c.cdpType !== "browser");
      assert.equal(c.role, after && nativeBirth(after, c.identity) ? c.cdpType : null);
      if (c.role !== null) classified.push({ ...c.identity, role: c.role, nativeBefore: before.sequence, nativeAfter: after.sequence });
    }
  }
  return classified;
}
