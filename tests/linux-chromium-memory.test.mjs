import assert from "node:assert/strict";
import test from "node:test";
import { descendants, linuxTreeSample, linuxTreeTick, linuxBurstTick, procStat, procMemory } from "../scripts/lib/linux-chromium-memory.mjs";

const stat = (pid, parentPid, startTicks, session = 12) =>
  procStat(pid + " (test ) xyz) S " + [parentPid, session, session, ...Array(15).fill(0), startTicks, 3].join(" "));
const root = stat(12, 8, 100);
const sample = "Rss: 80 kB\nPrivate_Clean: 17 kB\nPrivate_Dirty: 22 kB\nPrivate_Hugetlb: 4 kB\nShared_Hugetlb: 2 kB\nSwap: 5 kB\n";

test("Linux private memory, RSS and swap are distinct and missing rows are never zeros", () => {
  assert.deepEqual(procMemory(sample), { privateBytes: 43 * 1024, rssBytes: 86 * 1024, swapBytes: 5120 });
  for (const text of ["", sample.repeat(2), sample.replace("Swap:", "SwapPss:"), sample.replace("80", "20")])
    assert.throws(() => procMemory(text));
});

test("owned session includes orphans, separate child sessions and descendants but not reused unrelated PIDs", () => {
  const seen = new Set();
  const rows = [root, stat(14, 13, 102, 14), stat(13, 12, 101, 13), stat(16, 1, 104), stat(17, 1, 100, 17)];
  assert.deepEqual(descendants(root, rows, seen).map(p => p.pid), [12, 13, 14, 16]);
  const next = [root, stat(13, 1, 101, 13), stat(14, 1, 209, 14)];
  assert.deepEqual(descendants(root, next, seen).map(p => p.pid), [12, 13]);
  assert.throws(() => descendants(root, [stat(12, 8, 200)], seen));
});

test("birth changes between censuses, denied memory and missing roots invalidate the whole tree", async () => {
  const list = [root, stat(14, 12, 102)];
  const measure = (scan, memory = () => procMemory(sample.replace("5 kB", "0 kB"))) => linuxTreeSample(root, new Set(), 1, { scan, memory });
  const result = await measure(() => list);
  assert.equal(result.privateBytes, 86 * 1024);
  assert.equal(result.swapBytes, 0);
  const bad = await measure(() => list, () => procMemory("Rss: 512 kB\n"));
  assert.match(bad.sampleError, /^owned 12:100: Incomplete smaps_rollup, fields read: Rss/);
  let i = 0;
  for await (const row of [measure(() => []), measure(() => list, () => procMemory(sample)),
    measure(() => list, () => { throw new Error("denied"); }),
    measure(() => i++ ? [root, stat(14, 12, 111)] : list)]) {
    assert.ok(row.sampleError);
    assert.deepEqual([row.processes, row.privateBytes, row.rssBytes], [null, null, null]);
  }
});

test("an exited child requires a full new read within 100 ms, with the original null recorded", async () => {
  const replacement = stat(21, 12, 120);
  const memory = { rssBytes: 80, privateBytes: 30, swapBytes: 0 };
  const reads = [];
  let scans = 0;
  const row = await linuxTreeTick(root, new Set(), 3, {
    scan: () => [root, ++scans === 1 ? stat(14, 12, 102) : replacement],
    memory(pid) {
      reads.push(pid);
      if (pid === 14) throw Object.assign(new Error("Child gone"), { code: "ENOENT" });
      return { ...memory, privateBytes: scans === 1 ? 20 : 30 };
    },
  });
  assert.deepEqual(reads, [12, 14, 12, 21]);
  assert.equal(row.privateBytes, 60);
  assert.equal(row.failedAttempt.privateBytes, null);
  assert.match(row.failedAttempt.sampleError, /14:102: ENOENT/);
  assert.ok(row.totalReadMs < 100);
  for (const code of ["ENOENT", "ESRCH", "EACCES"]) {
    let count = 0;
    const bad = await linuxTreeTick(root, new Set(), 4, { scan: () => [root],
      memory() { count++; throw Object.assign(new Error("failed"), { code }); } });
    assert.equal(count, code === "EACCES" ? 1 : 2);
    assert.equal(bad.privateBytes, null);
  }
});

test("bounded concurrent reads drain every child; an exit cannot hide a denied reading", async () => {
  const gates = [Promise.withResolvers(), Promise.withResolvers(), Promise.withResolvers()];
  let scans = 0, issued = 0, settled = 0;
  const row = linuxTreeTick(root, new Set(), 5, {
    scan() { scans++; return [root, stat(14, 12, 102), stat(21, 12, 110)]; },
    async memory() {
      try { return await gates[issued++].promise; }
      finally { settled++; }
    },
  });
  assert.equal(issued, 3);
  gates[0].reject(Object.assign(new Error("gone"), { code: "ENOENT" }));
  gates[1].reject(Object.assign(new Error("denied"), { code: "EACCES" }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(settled, 2);
  gates[2].resolve({ rssBytes: 600, privateBytes: 420, swapBytes: 0 });
  const result = await row;
  assert.equal(scans, 1);
  assert.equal(settled, 3);
  assert.equal(result.sampleError, "owned 14:102: EACCES");
  assert.equal(result.privateBytes, null);
});

test("a diagnostic third scan is fresh and bounded and never replaces a valid peak or a permanent error", async () => {
  const memory = { privateBytes: 270 * 1048576, rssBytes: 300 * 1048576, swapBytes: 0 };
  for (const [errors, expected, value] of [
    [[], 1, memory.privateBytes], [["ENOENT"], 2, memory.privateBytes],
    [["ESRCH", "ENOENT"], 3, memory.privateBytes],
    [["ESRCH", "EACCES"], 2, null], [["ESRCH", "ENOENT", "ESRCH"], 3, null],
  ]) {
    let reads = 0;
    const row = await linuxBurstTick(root, new Set(), 1, {
      scan: () => [root],
      memory() {
        const code = errors[reads++];
        if (code) throw Object.assign(new Error(), { code });
        return memory;
      },
    });
    assert.equal(reads, expected);
    assert.equal(row.privateBytes, value);
    if (value && reads === 3) {
      assert.equal(row.failedAttempt.failedRetry.privateBytes, null);
      assert.equal(row.failedAttempt.privateBytes, null);
      assert.ok(row.monotonicMs < 100 && row.totalReadMs < 100);
    }
  }
});
