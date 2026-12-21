import assert from "node:assert/strict";
import { linuxIdentity } from "./linux-chromium-memory.mjs";

// Only attach a type to a PID if process birth & parent are unchanged on
// both sides of the browser-level CDP query. The OS total is never filtered.
function matches(p, read) {
  try {
    const now = read(p.pid);
    return now.pid === p.pid && now.startTicks === p.startTicks && now.parentPid === p.parentPid && !now.zombie;
  } catch { return false; }
}
export async function linuxRoleWitness(root, sample, query, read = linuxIdentity) {
  assert.ok(sample?.processes?.length > 0 && sample.processes.length <= 128);
  const before = sample.processes.filter(p => matches(p, read));
  assert.ok(before.some(p => p.pid === root.pid && p.startTicks === root.startTicks));
  const started = Date.now();
  const { processInfo: types } = await query();
  const durationMs = Date.now() - started;
  assert.ok(durationMs >= 0 && durationMs <= 1000 && Array.isArray(types) && types.length <= 128);
  assert.ok(matches(root, read));
  assert.equal(types.filter(t => t.id === root.pid).length, 1);
  assert.ok(types.some(t => t.id === root.pid && t.type === "browser"));
  const roles = sample.processes.map(p => {
    const rows = types.filter(t => t.id === p.pid);
    const sameBirth = before.includes(p) && matches(p, read);
    const type = sameBirth && rows.length === 1 && typeof rows[0].type === "string" &&
      /^[\w. -]{1,96}$/.test(rows[0].type) && (p.pid === root.pid) === (rows[0].type === "browser") ?
      rows[0].type : null;
    return { pid: p.pid, startTicks: p.startTicks, sameBirth, type };
  });
  return { sequence: sample.sequence, started, durationMs, roles };
}

export function medianObservation(samples, baseline) {
  const row = samples.find(s => s.timestamp >= baseline.firstTimestamp && s.timestamp <= baseline.lastTimestamp &&
    s.privateBytes === baseline.privateBytes);
  assert.ok(row);
  return row;
}
