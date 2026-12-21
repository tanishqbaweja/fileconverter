import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("both orders on the same blank Chrome support scheduling; no stress credit", async () => {
  const bytes = await readFile("evidence/2026-12-21-linux-scheduled-rollups.json");
  assert.equal(createHash("sha256").update(bytes).digest("hex"), "f4bc003e7b81c9a978431a1b066ffc5d6326bee9b52b40f328102278f218b74a");
  const r = JSON.parse(bytes);
  assert.equal(r.job.head, "29988e1b5b55fafedb9ee72b52c1305d468e964b");
  assert.equal(r.job.conclusion, "success");
  assert.deepEqual(r.job.others, [["pilot", "skipped"]]);
  assert.ok(r.job.steps.some(([n,c]) => n === "Remove owned runtime" && c === "success"));
  const s = r.snapshot, c = s.comparison;
  assert.ok(s.cpuOnly && !s.conversion && s.rootAbsent && s.scratchRemoved && s.connected);
  assert.equal(c.order, "ABBA");
  assert.ok(s.census.afterWarmup >= 500 && s.census.elapsedMs >= 76000);
  assert.equal(s.census.unresolved, 0);
  assert.equal(c.controlMissing + c.candidateMissing, 0);
  const pairs = [...c.controlFirst, ...c.candidateFirst];
  assert.equal((pairs.length + c.changedOrRetriedPairs) * 2 + 2, s.census.afterWarmup);
  for (const [name, rows] of [["controlFirst", c.controlFirst], ["candidateFirst", c.candidateFirst], ["pooled", pairs]]) {
    assert.ok(rows.length >= 120);
    assert.equal(rows.length, r[name].pairs);
    assert.ok(rows.every(pair => pair.length === 2 && pair.every(n => Number.isSafeInteger(n) && n > 0)));
    const at = q => [0,1].map(i => rows.map(p => p[i]).sort((a,b) => a - b)[Math.ceil(q * rows.length) - 1]);
    assert.deepEqual(at(0.5), r[name].medians);
    assert.deepEqual(at(0.95), r[name].p95);
    const [control, scheduled] = at(0.5);
    assert.ok(scheduled * 100 <= control * 95);
    assert.equal(r[name].medianSavingsPercent, Math.round(10000 * (1 - scheduled / control)) / 100);
  }
  assert.ok(r.pooled.p95[1] <= r.pooled.p95[0] && r.eligible);
});

test("CPU Chrome identity census comparison includes both membership scans and complete smaps totals", async () => {
  const bytes = await readFile("evidence/2026-12-21-linux-census-pair.json");
  assert.equal(createHash("sha256").update(bytes).digest("hex"), "5e7601a4272e37dfec99294e346820f3fbfd0525ea28eb83ad9c969d41288967");
  const r = JSON.parse(bytes);
  assert.equal(r.job.head, "d419310bbd394c0ca76140aff161db24bcaa4aef");
  assert.equal(r.job.conclusion, "success");
  assert.deepEqual(r.job.others, [["pilot", "skipped"]]);
  assert.ok(r.job.steps.some(([n,c]) => n === "Remove owned runtime" && c === "success"));
  const s = r.snapshot, c = s.comparison;
  assert.ok(s.cpuOnly && !s.conversion && s.rootAbsent && s.scratchRemoved && s.connected);
  assert.deepEqual(s.censusPair, { sameRollupReader: true, scanIncludesBothMembershipChecks: true });
  assert.equal(c.order, "ABBA");
  assert.ok(s.census.afterWarmup >= 500 && s.census.elapsedMs >= 76000);
  assert.equal(s.census.missedAfterWarmup, 0);
  assert.equal(c.controlMissing + c.candidateMissing, 0);
  const pairs = [...c.controlFirst, ...c.candidateFirst];
  const excess = s.census.afterWarmup - 2 * (pairs.length + c.changedOrRetriedPairs);
  assert.ok(excess >= 0 && excess <= 2);
  for (const [name, rows] of [["controlFirst", c.controlFirst], ["candidateFirst", c.candidateFirst], ["pooled", pairs]]) {
    assert.ok(rows.length >= 120);
    assert.equal(rows.length, r[name].pairs);
    assert.ok(rows.every(p => p.length === 4 && p.every(n => Number.isSafeInteger(n) && n > 0) && p[0] >= p[2] && p[1] >= p[3]));
    const at = q => [0,1,2,3].map(i => rows.map(p => p[i]).sort((a,b) => a-b)[Math.ceil(q * rows.length) - 1]);
    assert.deepEqual(at(0.5), r[name].medians);
    assert.deepEqual(at(0.95), r[name].p95);
    const [control, candidate, scan, fast] = at(0.5);
    assert.equal(r[name].medianSavingsPercent, Math.round(10000 * (1 - candidate / control)) / 100);
    assert.equal(r[name].scanSavingsPercent, Math.round(10000 * (1 - fast / scan)) / 100);
  }
  assert.equal(r.eligible, [r.controlFirst, r.candidateFirst].every(x => x.medians[1]*100 <= x.medians[0]*95)
    && r.pooled.p95[1] <= r.pooled.p95[0]);
});
