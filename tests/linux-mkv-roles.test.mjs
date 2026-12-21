import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { linuxRoleWitness, medianObservation } from "../scripts/lib/linux-mkv-roles.mjs";
import { procMemory } from "../scripts/lib/linux-chromium-memory.mjs";

const root = { pid: 33, startTicks: 90, parentPid: 1 };
const child = { pid: 34, startTicks: 91, parentPid: 33 };
const sample = { sequence: 2, processes: [root, child], privateBytes: 70, timestamp: "b" };
const types = [{ id: 33, type: "browser" }, { id: 34, type: "renderer" }];
const read = pid => pid === 33 ? root : child;
const capture = (processInfo, lookup = read) => linuxRoleWitness(root, sample, async () => ({ processInfo }), lookup);
test("process types require the same root and child on both sides of CDP", async () => {
  assert.deepEqual((await capture(types)).roles.map(p => p.type), ["browser", "renderer"]);
  let reads = 0;
  for (const next of [{ ...child, startTicks: 92 }, { ...child, zombie: true }, { ...child, parentPid: 1 }]) {
    reads = 0;
    const result = await capture(types, pid => pid === 33 ? root : ++reads === 1 ? child : next);
    assert.equal(result.roles[1].type, null);
  }
  await assert.rejects(capture([types[1]]));
  for (const t of [[...types, types[1]], [types[0]], [types[0], { id: 34, type: "browser" }]])
    assert.equal((await capture(t)).roles[1].type, null);
  assert.equal(medianObservation([sample], { privateBytes: 70, firstTimestamp: "a", lastTimestamp: "c" }), sample);
  assert.throws(() => medianObservation([sample], { privateBytes: 77, firstTimestamp: "a", lastTimestamp: "c" }));
});

test("private components sum to the unchanged tree metric, never a replacement for it", () => {
  const r = procMemory("Rss: 50 kB\nPrivate_Clean: 5 kB\nPrivate_Dirty: 40 kB\nPrivate_Hugetlb: 4 kB\nShared_Hugetlb: 2 kB\nSwap: 0 kB", true);
  assert.equal(r.privateBytes, 49 * 1024);
  assert.equal(r.privateBytes, r.privateCleanBytes + r.privateDirtyBytes + r.privateHugeBytes);
});

test("small Chrome transfer has real selected-handle writes and returns ownership on all five jobs", async () => {
  const hash = b => createHash("sha256").update(b).digest("hex");
  const data = await readFile("evidence/2026-12-21T00-43-09-536Z-mkv-transfer-small.json");
  assert.equal(hash(data), "58dad14e9f241036470bc2b6e9d8d4a076c811628b61da5f02b91ccd4e3bcc53");
  const r = JSON.parse(data), [a] = r.arms;
  assert.equal(hash(await readFile(a.archive.file)), a.archive.sha256);
  assert.ok(r.fixtureRuntimeRemoved && a.ownedRuntimeRemoved && a.serverCleanup.ownedRootAbsent);
  assert.equal(a.browserCleanup.status, "owned-observed-pids-absent");
  assert.deepEqual(a.forbiddenRequests, []);
  assert.ok(a.memory.incrementalPrivateMiB <= 250 && a.memory.cleanupAboveIdleMiB <= 96);
  assert.deepEqual(a.cases.map(c => c.state), ["complete", "cancelled", "complete", "error", "complete"]);
  for (const c of a.cases) {
    assert.ok(c.destination.slotTransfer && c.destination.realFileHandle && c.outputRemoved);
    assert.equal(c.metrics.activeWorkerCount, 2);
    const { pipeline, slotWorker } = c.metrics.mkvOutputTransfer;
    assert.deepEqual(slotWorker, { sent: pipeline.submitted, returned: pipeline.submitted, stopped: true, slotBytes: 1048576 });
    if (c.state !== "complete") assert.ok(c.onlyEmptyPlaceholders);
    else {
      assert.ok(c.validation.candidateGate.passed);
      assert.equal(c.validation.outputSha256, "19adadcc74ba2a2acde01de262303ba2dcc43035de371999160c115eb7d750e9");
    }
  }
});
