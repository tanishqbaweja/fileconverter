import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { reconcileNativeBirthRole } from "./native-birth-role.mjs";
import { replayChromiumBurstRoles, sameChromiumBirth } from "./replay-chromium-burst-role.mjs";

const MiB = 1048576;
const read = file => readFile(new URL("../../" + file, import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const time = x => Date.parse(x);
const largest = (list, key) => list.reduce((a, b) => !a || key(a) < key(b) ? b : a, null);

// Evaluate a complete session and each original conversion window, not a
// hand-picked peak. Roles never propagate to a different PID, birth or run.
export function traceLateChildren(session, samples) {
  const root = session.browserBirth ?? session.identity;
  const blank = session.blank ?? session.earlyBlank;
  const jobs = session.cases ?? session.jobs ?? (session.fullJob ? [session.fullJob] : []);
  const windows = jobs.map(j => j.conversionWindow ?? { start: j.start, end: j.end });
  const valid = samples.filter(s => s.privateBytes !== null);
  assert.ok(blank.stable && Number.isSafeInteger(blank.privateBytes) && blank.privateBytes > 0);
  assert.ok(valid.some(s => s.timestamp === blank.lastTimestamp));
  assert.ok(root.pid > 0 && Number.isFinite(time(root.createdAt)));
  const seen = new Map();
  let previous = 0;
  const active = s => windows.findIndex(w => time(s.timestamp) >= w.start && time(s.timestamp) <= w.end);
  const delta = s => (s.privateBytes - blank.privateBytes) / MiB;
  const cdp = session.burstRoleWitness ? replayChromiumBurstRoles(session.burstRoleWitness, samples) : [];
  for (const s of samples) {
    assert.ok(s.sequence > previous && Number.isFinite(time(s.timestamp)));
    previous = s.sequence;
    if (s.privateBytes === null) continue;
    const roots = s.processes.filter(p => p.pid === root.pid);
    assert.equal(roots.length, 1);
    assert.equal(time(roots[0].createdAt), time(root.createdAt));
    assert.equal(new Set(s.processes.map(p => p.pid)).size, s.processes.length);
    assert.equal(s.privateBytes, s.processes.reduce((sum, p) => sum + p.privateBytes, 0));
    for (const p of s.processes) {
      assert.ok(p.privateBytes > 0);
      if (p.pid === root.pid || p.parentPid !== root.pid || time(p.createdAt) <= time(blank.lastTimestamp)) continue;
      const id = p.pid + ":" + p.creationFileTime;
      if (!seen.has(id)) seen.set(id, { p, largest: null, largestActive: null });
      const row = seen.get(id);
      assert.ok(sameChromiumBirth(row.p, p));
      const mark = { sequence: s.sequence, processMiB: p.privateBytes / MiB,
        treeAboveBlankMiB: delta(s), job: active(s) < 0 ? null : active(s) + 1 };
      if (!row.largest || row.largest.processMiB < mark.processMiB) row.largest = mark;
      if (mark.job && (!row.largestActive || row.largestActive.processMiB < mark.processMiB)) row.largestActive = mark;
    }
  }
  const jobsMeasured = windows.map(({ start, end }, index) => {
    assert.ok(start < end && start > time(blank.lastTimestamp));
    const actual = samples.filter(s => active(s) === index);
    const measured = actual.filter(s => s.privateBytes !== null);
    const peak = largest(measured, s => s.privateBytes);
    assert.ok(peak);
    const late = peak.processes.filter(p => p.parentPid === root.pid && time(p.createdAt) >= start)
      .sort((a, b) => b.privateBytes - a.privateBytes)[0];
    if (jobs[index].memory?.incrementalPrivateMiB !== undefined)
      assert.equal(delta(peak), jobs[index].memory.incrementalPrivateMiB);
    return { job: index + 1, valid: measured.length, unavailable: actual.length - measured.length,
      peakSequence: peak.sequence, incrementalMiB: delta(peak), overLimitSamples: measured.filter(s => delta(s) > 250).length,
      largestNewChildAtPeakMiB: late ? late.privateBytes / MiB : null };
  });
  const children = [];
  for (const { p, largest: high, largestActive } of seen.values()) {
    if (high.processMiB < 64) continue;
    const match = cdp.find(other => sameChromiumBirth(p, other));
    const native = reconcileNativeBirthRole(p, session.observer?.birthTypeCapture);
    const identified = native.utilitySubtype;
    if (match && identified) assert.equal(identified, match.role);
    children.push({
      pid: p.pid, creationFileTime: p.creationFileTime, ageAtBirthMs: time(p.createdAt) - time(root.createdAt),
      role: match?.role ?? identified ?? native.type ?? null,
      origin: match ? "bracketed CDP" : native.type ? "birth-matched CIM" : "unknown",
      peak: high, activePeak: largestActive,
    });
  }
  const peak = largest(valid.filter(s => time(s.timestamp) > time(blank.lastTimestamp)), s => s.privateBytes);
  return { runtimeMs: time(samples.at(-1).timestamp) - time(root.createdAt), valid: valid.length,
    missing: samples.length - valid.length, blankMiB: blank.privateBytes / MiB, peakAfterBlankMiB: delta(peak),
    jobs: jobsMeasured, children };
}

export async function replayLateChildren(file, pin) {
  const bytes = await read(file);
  assert.equal(sha(bytes), pin);
  const report = JSON.parse(bytes), results = [];
  for (const s of report.arms ?? [report]) {
    const packed = await read(s.archive.file);
    assert.equal(sha(packed), s.archive.sha256);
    const raw = gunzipSync(packed, { maxOutputLength: 48 * MiB });
    if (s.archive.rawSha256 || s.archive.decodedSha256)
      assert.equal(sha(raw), s.archive.rawSha256 ?? s.archive.decodedSha256);
    const rows = s.archive.file.endsWith(".ndjson.gz")
      ? raw.toString().trimEnd().split("\n").map(line => JSON.parse(line).sample)
      : JSON.parse(raw);
    assert.ok(Array.isArray(rows) && rows.length > 0 && rows.length <= 20000);
    results.push({ browser: s.browser.version, librarySha256: s.browser.library.sha256,
      archive: s.archive.file, ...traceLateChildren(s, rows) });
  }
  return results;
}
