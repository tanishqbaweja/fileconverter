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
