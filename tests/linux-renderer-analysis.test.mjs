import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import test from "node:test";
import { regionAnalysis, regionTable } from "../scripts/lib/linux-renderer-analysis.mjs";

const MiB = 1048576;
const renderer = { pid: 12, startTicks: 21, parentPid: 10 };
const labels = new Map([["12:21", "renderer"]]);
const sample = (sequence, n) => ({ sequence, elapsedMs: sequence * 100,
  processes: n === null ? null : [{ ...renderer, privateBytes: n*MiB, privateDirtyBytes: n*MiB, rssBytes: (n+10)*MiB,
    backing: { Anonymous: n*MiB, Pss_Anon: n*MiB, Pss_File: 0, Pss_Shmem: null, AnonHugePages: 0 } }] });
const probe = (sequence, n, phase) => ({
  sequence, phase, job: phase === "loaded" ? null : 0, requested: sequence*100+8, tickMs: sequence*100,
  started: sequence*100+10, readEnd: sequence*100+104, riseBytes: 60*MiB, triggerBytes: n*MiB,
  summary: { count: 2, privateBytes: 30*MiB, groups: {
    anonymous: { privateBytes: 30*MiB, dirtyBytes: 29*MiB, regions: 2, largestPrivateBytes: 26*MiB },
  } },
});

function fixture() {
  const observations = [probe(1,12,"loaded"), probe(15,90,"rise")];
  const job = { index: 0, start: 200, rendererRegions: { renderer, observations, limit: 16, stopped: true } };
  const rows = [sample(3,5),sample(4,70),sample(12,1),sample(13,null),sample(14,30),sample(15,90),sample(16,32)];
  const replay = () => regionAnalysis(job, rows, sample(1,12), labels, rows[5]);
  return { observations, rows, replay };
}
test("the later mapping snapshot cannot replace a transient peak or fill a missing counter", () => {
  const r = fixture().replay();
  assert.equal(r.valid, 6);
  assert.equal(r.largest.privateMiB, 65);
  assert.equal(r.largestAfterFirstSecond.privateMiB, 60);
  assert.equal(r.largestAfterFirstSecond.nextMiB, -58);
  assert.equal(r.largestAfterFirstSecond.Pss_Shmem, null);
  assert.equal(r.peak.privateMiB, 90);
  assert.equal(r.probes[1].mapMiB, 30);
  assert.equal(r.probes[1].readEndMs, 104);
  assert.match(regionTable([{ writer: "save-1", regions: r }]), /90\.000.*30\.000.*104/);
});

test("replay rejects wrong births, inconsistent triggers and inconsistent group accounting", () => {
  for (const alter of [
    f => { f.rows[5].processes[0].startTicks++; },
    f => { f.observations[1].triggerBytes++; },
    f => { f.observations[1].riseBytes++; },
    f => { f.observations[1].summary.groups.anonymous.privateBytes++; },
  ]) {
    const f = fixture();
    alter(f);
    assert.throws(f.replay);
  }
});

test("two exact Linux saves with six retired targets still fail the original cleanup gate", async () => {
  const bytes = await readFile("evidence/2026-12-21T03-58-05Z-mkv-renderer-regions.json");
  assert.equal(createHash("sha256").update(bytes).digest("hex"), "d2ff5c36634eadee37f53744ebcdc536e3e6f60dfc08516d3e2ef31933a9f30b");
  const receipt = JSON.parse(bytes);
  assert.ok(receipt.privateOnly && !receipt.publicAcceptance && !receipt.windowsAcceptance);
  assert.equal(receipt.archive.conclusion, "failure");
  const rows = JSON.parse(execFileSync(process.execPath, ["scripts/report-linux-mkv-writer-pair.mjs", "--check", "--regions"],
    { windowsHide: true, encoding: "utf8", timeout: 30000, maxBuffer: 65536 }));
  assert.deepEqual(receipt.rows, rows);
  assert.deepEqual(rows.map(x => x.passed), [true,false]);
  assert.deepEqual(rows.map(x => x.cleanupMiB), [72.83984375,100.10546875]);
  assert.equal(rows.reduce((n,x) => n + x.active,0), 692);
  assert.ok(rows.every(x => !x.missing && x.outputBytes === 9512261399 && x.outputRemoved && x.peakMiB <= 250));
  const [a,b] = receipt.details;
  assert.equal(a.outputSha256, b.outputSha256);
  assert.equal(a.regions.renderer, b.regions.renderer);
  assert.deepEqual(b.retirement.browser, { active: ["conversion"], retired: 6 });
  for (const d of [a,b]) {
    assert.equal(d.regions.valid, rows[receipt.details.indexOf(d)].active);
    assert.ok(!d.regions.error && !d.regions.busy && !d.regions.capped);
    assert.equal(d.regions.probes.filter(p => p.phase === "rise").length, 0);
    assert.ok(d.regions.probes.every(p => p.mapMiB !== null));
    assert.equal(d.regions.probes.at(-1).mapMiB, d.regions.probes.at(-1).triggerMiB);
  }
  const amount = (d,key) => d.regions.probes.at(-1).groups.find(g => g.key === key).privateMiB;
  assert.deepEqual([amount(a,"v8"),amount(b,"v8")],[17.87890625,43.49609375]);
  assert.deepEqual([amount(a,"shared-mapping"),amount(b,"shared-mapping")],[3.9921875,3.9453125]);
});

test("standby interruption before first save cannot establish a new cleanup or speed result", async () => {
  const base = "evidence/2026-12-21T04-14-59Z-mkv-standby-series";
  const bytes = await readFile(base + ".json");
  assert.equal(createHash("sha256").update(bytes).digest("hex"), "4c7aeb6b209cd5e0ac7fa5e0c7963e9edeec1f1542d379dc13a233aa43eafb97");
  const receipt = JSON.parse(bytes);
  const raw = JSON.parse(await readFile(base + "-transfer.json"));
  const rows = JSON.parse(execFileSync(process.execPath, ["scripts/report-linux-mkv-writer-pair.mjs", "--check", "--standby"],
    { windowsHide: true, encoding: "utf8", timeout: 30000, maxBuffer: 65536 }));
  assert.deepEqual(rows, receipt.rows);
  assert.equal(receipt.archive.conclusion, "failure");
  assert.ok(receipt.privateOnly && !receipt.publicAcceptance && !receipt.windowsAcceptance);
  assert.equal(rows.length, 1);
  const [row] = rows, [job] = raw.jobs;
  assert.deepEqual([row.passed,row.active,row.missing,row.writes], [false,547,1,9378]);
  assert.deepEqual([row.outputBytes,row.workerMs,row.cleanupMiB,receipt.details[0].retirement], [null,null,null,null]);
  assert.equal(job.metrics.outputBytes, 9290948013);
  assert.equal(job.cleanup.terminalState, "cancelled");
  assert.ok(job.outputRemoved && raw.profileRemoved && raw.ownedBrowserClosed && raw.ownedScratchRemoved && raw.serverClosed);
  assert.ok(raw.workerLifetimes.targets.every(t => t.closed >= t.born));
  const tick = job.cutoff;
  assert.equal(tick.sequence, 708);
  for (const invalid of [tick,tick.failedRetry]) {
    assert.equal(invalid.sampleError, "second census: Tree changed");
    assert.deepEqual([invalid.privateBytes,invalid.processes], [null,null]);
  }
  assert.equal(tick.attemptSpanMs, 102);
  assert.ok(tick.monotonicMs >= 100 && tick.finalAttempt.privateBytes > 0);
});
