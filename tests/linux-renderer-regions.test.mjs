import { faultBounds } from "../scripts/lib/linux-renderer-analysis.mjs";
import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { Worker } from "node:worker_threads";
import test from "node:test";
import { observeRegions, summarizeRegions } from "../scripts/lib/linux-renderer-regions.mjs";
import { linuxIdentity, procBacking, procMemory, scheduledRollups } from "../scripts/lib/linux-chromium-memory.mjs";

const KiB = 1024, MiB = 1024 * KiB;
const raw = "Rss: 80 kB\nPrivate_Clean: 17 kB\nPrivate_Dirty: 22 kB\nPrivate_Hugetlb: 4 kB\nShared_Hugetlb: 2 kB\nSwap: 0 kB\n";
const backing = "Anonymous: 20 kB\nPss_Anon: 19 kB\nPss_File: 30 kB\nPss_Shmem: 0 kB\nAnonHugePages: 0 kB\n";
const area = (name, mode = "rw-p") => "a33cf000-b0ffb000 " + mode + " 00000000 00:00 0     " + name + "\n" + raw + backing;
test("optional backing counters never alter the private sum and missing counters are not zeros", () => {
  assert.deepEqual(procMemory(raw + backing, true), procMemory(raw, true));
  assert.deepEqual(procBacking(raw + backing), { Anonymous: 20*KiB, Pss_Anon: 19*KiB, Pss_File: 30*KiB,
    Pss_Shmem: 0, AnonHugePages: 0 });
  assert.equal(procBacking(raw).Pss_File, null);
  assert.equal(procBacking(raw + backing + backing).Anonymous, null);
  assert.equal(procBacking("Pss_File: -1 kB\n").Pss_File, null);
});

test("metadata only: classification drops paths, heap names and addresses and rejects incomplete input", () => {
  const source = area("[anon:partition_alloc]") + area("[anon:v8]") + area("/memfd:secret") +
    area("/tmp/secret", "rw-s") + area("") + area("[anon:secret]") + area("/private/secret");
  const summary = summarizeRegions(source);
  assert.deepEqual(Object.keys(summary.groups), ["partition", "v8", "shared-mapping", "anonymous", "named-anonymous", "other"]);
  assert.equal(summary.privateBytes, 7 * 43 * KiB);
  assert.equal(summary.groups["shared-mapping"].regions, 2);
  assert.equal(summary.groups["shared-mapping"].largestPrivateBytes, 43 * KiB);
  assert.doesNotMatch(JSON.stringify(summary), /secret|private\/|a33cf000|b0ffb000/);
  for (const bad of [source.slice(0,-1), source.replace("Anonymous:", "omitted:"), raw, "", source + "Rss: 15 kB\n"])
    assert.throws(() => summarizeRegions(bad));
});

const row = (sequence, mb, startTicks = 9) => ({ sequence, elapsedMs: 100 * sequence,
  processes: [{ pid: 21, parentPid: 12, startTicks, privateBytes: mb * MiB }] });
const proof = { sequence: 1, roles: [{ pid: 21, startTicks: 9, sameBirth: true, type: "renderer" }] };
test("trigger is consecutive and birth-bound; a slow or missing scan cannot add queued probes", async () => {
  const worker = new EventEmitter(), calls = [];
  worker.postMessage = req => calls.push(req);
  worker.terminate = () => {};
  const trace = observeRegions({ pid: 12 }, row(1,40), proof, () => worker);
  assert.equal(calls.length, 1);
  const active = { start: 100, index: 0 };
  trace.observe(row(2,50), active);
  trace.observe(row(3,90), active);
  assert.equal(trace.record.busy, 1);
  worker.emit("message", { summary: null, reason: "limit" });
  trace.observe(row(4,130,10), active);
  trace.observe(row(5,175), active);
  trace.observe({ sequence: 6, elapsedMs: 600, processes: null }, active);
  trace.observe(row(7,250), active);
  trace.observe(row(8,277), active);
  assert.equal(calls.length, 1);
  trace.observe(row(9,305), active);
  assert.equal(trace.record.observations[1].riseBytes, 28 * MiB);
  assert.equal(calls.length, 2);
  await trace.close();
  assert.equal(trace.record.observations[1].reason, "ended");
  assert.equal(trace.record.observations[1].summary, null);
  assert.throws(() => observeRegions({}, row(1,40,10), proof, () => worker));
});

test("kernel control: read only this Node process's mapping totals", { skip: process.platform !== "linux" }, async () => {
  const p = linuxIdentity(process.pid);
  const memory = await scheduledRollups(undefined, true).memory(p.pid);
  assert.ok(memory.privateBytes > 0 && memory.backing.Anonymous > 0);
  const worker = new Worker(new URL("../scripts/lib/linux-renderer-regions.mjs", import.meta.url),
    { workerData: { kind: "owned-renderer-regions" } });
  try {
    const send = async renderer => {
      const result = once(worker, "message", { signal: AbortSignal.timeout(10000) });
      worker.postMessage({ root: p, renderer });
      return (await result)[0];
    };
    const ok = await send(p);
    assert.ok(ok.summary?.privateBytes > 0 && ok.summary.count > 0, ok.reason);
    const other = await send({ ...p, startTicks: p.startTicks + 1 });
    assert.equal(other.reason, "birth");
    assert.equal(other.summary, null);
  } finally { await worker.terminate(); }
});
test("page faults only bound same-birth activity; missing or reset fields do not become zero", () => {
  const a = { before: { minor: 3, major: 2 }, after: { minor: 6, major: 2 } };
  const b = { before: { minor: 8, major: 2 }, after: { minor: 14, major: 3 } };
  assert.deepEqual(faultBounds(a,b), { minor: { min: 2, max: 11 }, major: { min: 0, max: 1 } });
  assert.deepEqual(faultBounds(b,a), { minor: null, major: null });
  assert.deepEqual(faultBounds(a,null), { minor: null, major: null });
  b.after.major = null;
  assert.deepEqual(faultBounds(a,b), { minor: { min: 2, max: 11 }, major: null });
});
