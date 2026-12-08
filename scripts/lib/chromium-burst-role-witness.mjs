// Supplemental CDP role only. Never replay CPU metrics, alter the native
// memory journal, gate cancellation, or exempt any browser process.
import assert from "node:assert/strict";

export const burstRoleLimits = Object.freeze({ minimumBytes: 64 * 1048576, maximumQueries: 4,
  maximumCandidatesPerQuery: 2, maximumCdpRows: 128, maximumQueryMs: 500, maximumBracketDelayMs: 750 });
const identityKeys = ["pid", "parentPid", "createdAt", "creationFileTime"];
const identity = row => Object.fromEntries(identityKeys.map(key => [key, row[key]]));
const sameBirth = (a, b) => identityKeys.every(key => a[key] === b[key]);
const isBirth = p => Number.isSafeInteger(p?.pid) && p.pid > 0 && Number.isSafeInteger(p.parentPid) && p.parentPid >= 0 &&
  /^\d{17,20}$/.test(p.creationFileTime ?? "") && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{7}Z$/.test(p.createdAt ?? "") && Number.isFinite(Date.parse(p.createdAt));
const present = (p, row) => row.processes.filter(x => x.pid === p.pid).length === 1 && row.processes.some(x => sameBirth(x, p));
const validRow = r => r?.privateBytes !== null && Array.isArray(r?.processes) && Number.isSafeInteger(r.sequence) && Number.isFinite(Date.parse(r.timestamp));
const label = value => typeof value === "string" && /^[A-Za-z0-9_. -]{1,128}$/.test(value) && value.trim() === value ? value : null;

export function createChromiumBurstRoleWitness({ rootPid, blankRow, query, minimumBytes = burstRoleLimits.minimumBytes, now = Date.now }) {
  assert.ok(Number.isSafeInteger(rootPid) && rootPid > 0 && validRow(blankRow));
  assert.ok(Number.isSafeInteger(minimumBytes) && minimumBytes > 0 && minimumBytes <= burstRoleLimits.minimumBytes);
  const root = blankRow.processes.find(p => p.pid === rootPid);
  assert.ok(isBirth(root) && present(root, blankRow));
  const blankAt = Date.parse(blankRow.timestamp), rows = [];
  let pending = null, closed = false;

  function observe(batch, eligible = () => false) {
    if (closed) return;
    const valid = batch.filter(validRow);
    for (const row of rows.filter(r => r.status === "awaiting-native-after")) {
      const after = valid.find(sample => sample.sequence > row.before.sequence && Date.parse(sample.timestamp) > row.repliedAt);
      if (!after) continue;
      if (Date.parse(after.timestamp) - row.repliedAt > burstRoleLimits.maximumBracketDelayMs || !present(root, after)) {
        row.status = "native-after-unavailable";
        continue;
      }
      row.after = { sequence: after.sequence, timestamp: after.timestamp };
      row.status = "finished";
      for (const c of row.candidates) {
        c.role = c.cdpType !== null && present(c.identity, after) ? c.cdpType : null;
      }
    }
    if (pending || rows.length >= burstRoleLimits.maximumQueries || rows.some(r => r.status === "awaiting-native-after")) return;
    const before = valid.at(-1);
    if (!before || Date.parse(before.timestamp) <= blankAt || !eligible(Date.parse(before.timestamp)) || !present(root, before)) return;
    const beforeMs = Date.parse(before.timestamp), requestedAt = now();
    if (requestedAt < beforeMs || requestedAt - beforeMs > burstRoleLimits.maximumBracketDelayMs) return;
    const candidates = before.processes.filter(p => p.pid !== rootPid && isBirth(p) && p.executableName?.toLowerCase() === "chrome.exe" &&
      Date.parse(p.createdAt) > blankAt && Date.parse(p.createdAt) <= beforeMs &&
      Number.isSafeInteger(p.privateBytes) && p.privateBytes >= minimumBytes && present(p, before) &&
      !rows.some(row => row.candidates.some(c => sameBirth(c.identity, p))))
      .sort((a, b) => b.privateBytes - a.privateBytes || a.pid - b.pid).slice(0, burstRoleLimits.maximumCandidatesPerQuery);
    if (!candidates.length) return;
    const row = { before: { sequence: before.sequence, timestamp: before.timestamp }, requestedAt,
      repliedAt: null, after: null, status: "query-pending", candidates: candidates.map(p => ({ identity: identity(p),
        triggerPrivateBytes: p.privateBytes, cdpType: null, role: null })) };
    rows.push(row);
    // A late transport reply cannot authorize another query while still in flight.
    pending = Promise.resolve().then(query).then(value => {
      if (closed) return;
      row.repliedAt = now();
      if (row.repliedAt < requestedAt || row.repliedAt - requestedAt > burstRoleLimits.maximumQueryMs) { row.status = "query-too-late"; return; }
      const processes = value?.processInfo;
      if (!Array.isArray(processes) || processes.length > burstRoleLimits.maximumCdpRows ||
          processes.filter(p => p?.id === rootPid).length !== 1 || !processes.some(p => p?.id === rootPid && p.type === "browser")) {
        row.status = "cdp-root-unverified"; return;
      }
      for (const c of row.candidates) {
        const types = processes.filter(p => p?.id === c.identity.pid);
        if (types.length === 1 && types[0].type !== "browser") c.cdpType = label(types[0].type);
      }
      row.status = "awaiting-native-after";
    }).catch(() => { if (!closed) row.status = "query-unavailable"; }).finally(() => { pending = null; });
  }

  return {
    observe,
    close() {
      closed = true;
      for (const row of rows) {
        if (row.status === "query-pending") row.status = "closed-while-pending";
        if (row.status === "awaiting-native-after") row.status = "native-after-unavailable";
      }
      return { scope: "bounded-cdp-role-witness-not-memory-acceptance", root: identity(root),
        blank: { sequence: blankRow.sequence, timestamp: blankRow.timestamp }, limits: { ...burstRoleLimits, minimumBytes },
        rows: structuredClone(rows), maximumPending: 1, queuedRequests: 0, acceptanceMetric: false,
        memoryFormulaChanged: false, processesExcluded: false };
    },
  };
}
