import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { setImmediate as settle } from "node:timers/promises";
import { gunzipSync } from "node:zlib";
import { burstRoleLimits, createChromiumBurstRoleWitness } from "../scripts/lib/chromium-burst-role-witness.mjs";
import { replayChromiumBurstRoles } from "../scripts/lib/replay-chromium-burst-role.mjs";

const mib = 1048576, time = Date.parse("2026-12-08T00:00:00Z");
const timestamp = ms => new Date(time + ms).toISOString().replace("Z", "0000Z");
const proc = (pid, born, memory, parentPid = 1) => ({ pid, parentPid, createdAt: timestamp(born),
  creationFileTime: String(134411000000000000n + BigInt(born) * 10000n), privateBytes: memory * mib, executableName: "chrome.exe" });
const root = proc(1, -100, 60, 50), child = proc(8, 10, 65), blank = { sequence: 1, timestamp: timestamp(0), privateBytes: 60 * mib, processes: [root] };
const row = (sequence, ms, ...processes) => ({ sequence, timestamp: timestamp(ms), privateBytes: 125 * mib, processes: [root, ...processes] });
const cdp = { processInfo: [{ id: 1, type: "browser" }, { id: 8, type: "renderer", cpuTime: 5 }] };
const willing = () => true;

test("a quick CDP role is accepted only between exact native births; samples remain immutable", async () => {
  const before = row(2, 100, child), after = row(3, 200, child);
  const witness = createChromiumBurstRoleWitness({ rootPid: 1, blankRow: blank, query: () => cdp, now: () => time + 110 });
  const unchanged = structuredClone([before, after]);
  witness.observe([before], willing); await settle();
  witness.observe([after]);
  const report = witness.close();
  assert.deepEqual([before, after], unchanged);
  assert.equal(report.rows[0].candidates[0].role, "renderer");
  assert.equal(report.rows[0].after.sequence, 3);
  assert.equal(report.maximumPending, 1); assert.equal(report.queuedRequests, 0);
  assert.equal(report.acceptanceMetric, false); assert.equal(report.processesExcluded, false);
  assert.ok(!JSON.stringify(report).includes("cpuTime"));
});

test("a PID alone, reused PID, lost root, absent child or duplicate reply cannot authorize a role", async () => {
  const before = row(2, 100, child), wrongCdp = [
    { processInfo: [{ id: 999, type: "browser" }, cdp.processInfo[1]] },
    { processInfo: [...cdp.processInfo, cdp.processInfo[1]] },
  ];
  const runs = [[cdp, row(3, 200)], [cdp, row(3, 200, proc(8, 199, 65))],
    [cdp, { ...row(3, 200, child), processes: [proc(1, 50, 30), child] }],
    ...wrongCdp.map(q => [q, row(3, 200, child)]), [cdp, row(3, 1000, child)]];
  for (const [response, after] of runs) {
    const w = createChromiumBurstRoleWitness({ rootPid: 1, blankRow: blank, query: () => response, now: () => time + 110 });
    w.observe([before], willing); await settle(); w.observe([after]);
    assert.equal(w.close().rows[0].candidates[0].role, null);
  }
});

test("an outstanding or timed-out query does not queue or retry the same birth", async () => {
  const deferred = Promise.withResolvers(); let calls = 0, clock = time + 110;
  const w = createChromiumBurstRoleWitness({ rootPid: 1, blankRow: blank, query: () => { calls++; return deferred.promise; }, now: () => clock });
  w.observe([row(2, 100, child)], willing);
  w.observe([row(3, 101, proc(9, 11, 512))], willing);
  await settle(); assert.equal(calls, 1);
  clock += burstRoleLimits.maximumQueryMs + 1;
  deferred.resolve(cdp); await settle();
  w.observe([row(4, 610, child)], willing); await settle();
  assert.equal(calls, 1);
  assert.equal(w.close().rows[0].status, "query-too-late");
});

test("production trigger prioritizes a fresh high-memory birth in the retained failing window, without attributing its real role", async () => {
  const result = JSON.parse(await readFile("evidence/2026-12-08T00-07-17-047Z-mkv-hevc-header-core-production-static-scale-5gb-repeats.json"));
  const [arm] = result.arms, raw = gunzipSync(await readFile(arm.archive.file), { maxOutputLength: 32 * mib });
  const rows = JSON.parse(raw), blankRow = rows.find(s => s.timestamp === arm.blank.lastTimestamp);
  const live = rows.filter(s => s.processes?.some(p => p.pid === 32484 && p.creationFileTime === "134411622979981638"));
  const before = live[3], after = live[4];
  const w = createChromiumBurstRoleWitness({ rootPid: arm.identity.pid, blankRow, now: () => Date.parse(before.timestamp) + 20,
    query: () => ({ processInfo: [{ id: arm.identity.pid, type: "browser" }, { id: 32484, type: "synthetic-test-only" }] }) });
  w.observe(live.slice(0, 4), willing); await settle(); w.observe([after]);
  const [attempt] = w.close().rows;
  assert.equal(attempt.candidates[0].identity.pid, 32484);
  assert.equal(attempt.candidates[0].role, "synthetic-test-only");
  assert.equal(arm.observer.birthTypeCapture.records.find(p => p.pid === 32484).type, null);
});

test("live Chrome role control independently matches exact native before and after samples", async () => {
  const sha = data => createHash("sha256").update(data).digest("hex");
  const receipt = await readFile("evidence/2026-12-08T00-18-35-771Z-chromium-live-burst-role.json");
  assert.equal(sha(receipt), "c0bafe748ce503ed2d3912ec44e790b5855b7b91a6f0a5a49cc64e3ee6c5c121");
  const r = JSON.parse(receipt); assert.equal(r.status, "passed-live-role-control-not-memory-acceptance");
  assert.equal(r.conversions, 0); assert.equal(r.protectedFileRead, false); assert.equal(r.acceptanceMetric, false);
  assert.ok(r.detached && r.ownedRuntimeRemoved);
  assert.equal(r.browserCleanup.status, "owned-observed-pids-absent");
  const blob = await readFile(r.archive.file); assert.equal(sha(blob), r.archive.sha256);
  const decoded = gunzipSync(blob, { maxOutputLength: 1048576 }); assert.equal(sha(decoded), r.archive.decodedSha256);
  const raw = JSON.parse(decoded); assert.equal(raw.length, r.archive.samples);
  const w = r.witness;
  assert.equal(w.limits.minimumBytes, 4 * mib); assert.equal(burstRoleLimits.minimumBytes, 64 * mib);
  assert.deepEqual(w.rows.filter(d => d.status === "finished").map(d => d.repliedAt - d.requestedAt), [3, 2, 2]);
  const same = (a, b) => ["pid", "parentPid", "createdAt", "creationFileTime"].every(k => a[k] === b[k]);
  const roles = [];
  for (const d of w.rows.filter(row => row.status === "finished")) {
    const before = raw.find(s => s.sequence === d.before.sequence), after = raw.find(s => s.sequence === d.after.sequence);
    assert.ok(Date.parse(before.timestamp) <= d.requestedAt && d.repliedAt < Date.parse(after.timestamp));
    for (const s of [before, after]) {
      assert.ok(s.processes.some(p => same(p, w.root)));
      assert.equal(s.processes.reduce((n, p) => n + p.privateBytes, 0), s.privateBytes);
    }
    for (const c of d.candidates) {
      assert.ok(before.processes.some(p => same(p, c.identity)) && after.processes.some(p => same(p, c.identity)));
      roles.push(c.role);
    }
  }
  assert.deepEqual(roles, ["renderer", "renderer", "renderer", "renderer", "chrome.mojom.ProcessorMetrics"]);
  assert.deepEqual(replayChromiumBurstRoles(w, raw).map(c => c.role), roles);
  const altered = structuredClone(raw);
  const first = w.rows[0];
  altered.find(s => s.sequence === first.after.sequence).processes.find(p => p.pid === first.candidates[0].identity.pid).creationFileTime = "134411627189511700";
  assert.throws(() => replayChromiumBurstRoles(w, altered));
  assert.ok(w.rows.find(d => d.status === "closed-while-pending").candidates.every(c => c.role === null));
});
