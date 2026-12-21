import assert from "node:assert/strict";
import { validateNativeBatch } from "./persistent-chromium-memory.mjs";

const key = p => [p.pid, p.parentPid, p.creationFileTime, p.executableName].join(":");
const members = s => new Map(s.processes?.map(p => [key(p), p]) ?? []);
export function compareCensus({ legacy, census }, rootPid, hold) {
  for (const rows of [legacy, census]) {
    assert.ok(rows.length > 0 && rows.length <= 1000);
    for (let i = 0; i < rows.length; i += 128) validateNativeBatch({
      samples: rows.slice(i, i + 128), observerCpuMs: 0, overflow: false,
    }, rootPid, i);
  }
  const valid = rows => rows.filter(s => s.processes);
  const gaps = rows => rows.filter(s => !s.processes).map(s => ({ sequence: s.sequence, error: s.sampleError }));
  const observed = valid(census);
  const index = new Map(observed.map(s => [s.sequence, members(s)]));
  const result = { legacySamples: legacy.length, censusSamples: census.length, legacyGaps: gaps(legacy),
    censusGaps: gaps(census), pairs: 0, compared: 0, exactPrivate: 0, exactRss: 0,
    identicalMembers: 0, largestDifferenceBytes: 0, bracketedMissing: [], holds: 0, holdBytes: 0,
    births: new Set(observed.flatMap(r => [...index.get(r.sequence).keys()])).size, departures: [] };
  for (let i = 1; i < observed.length; i++) {
    const next = index.get(observed[i].sequence);
    const departed = observed[i - 1].processes.filter(p => !next.has(key(p)));
    if (departed.length) result.departures.push({ at: observed[i].sequence, images: departed.map(p => p.executableName) });
  }
  for (const s of valid(legacy)) {
    const t = Date.parse(s.timestamp);
    const left = observed.findLast(r => Date.parse(r.completedAt) <= t);
    const right = observed.find(r => Date.parse(r.timestamp) >= Date.parse(s.completedAt));
    if (!left || !right || Date.parse(right.timestamp) - Date.parse(left.completedAt) > 350) continue;
    const earlier = index.get(left.sequence), later = index.get(right.sequence);
    const current = members(s);
    const same = current.size === earlier.size && current.size === later.size;
    let identical = same;
    for (const [id, old] of current) {
      const a = earlier.get(id), b = later.get(id);
      if (!a || !b) identical = false;
      if (!a && !b) result.bracketedMissing.push({ sequence: s.sequence, id });
      if (!a || !b) continue;
      result.compared++;
      if (old.privateBytes === a.privateBytes && old.privateBytes === b.privateBytes) result.exactPrivate++;
      if (old.rssBytes === a.rssBytes && old.rssBytes === b.rssBytes) result.exactRss++;
    }
    result.pairs++;
    if (identical) {
      result.identicalMembers++;
      result.largestDifferenceBytes = Math.max(result.largestDifferenceBytes,
        Math.abs(left.privateBytes - s.privateBytes), Math.abs(right.privateBytes - s.privateBytes));
      if (t >= hold.start && t <= hold.end) {
        result.holds++;
        result.holdBytes = Math.max(result.holdBytes, s.privateBytes);
      }
    }
  }
  return result;
}
