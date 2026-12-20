import assert from "node:assert/strict";
import test from "node:test";
import { descendants, linuxTreeSample, procStat, procMemory } from "../scripts/lib/linux-chromium-memory.mjs";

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

test("birth changes between censuses, denied memory and missing roots invalidate the whole tree", () => {
  const list = [root, stat(14, 12, 102)];
  const measure = (scan, memory = () => procMemory(sample.replace("5 kB", "0 kB"))) => linuxTreeSample(root, new Set(), 1, { scan, memory });
  const result = measure(() => list);
  assert.equal(result.privateBytes, 86 * 1024);
  assert.equal(result.swapBytes, 0);
  const bad = measure(() => list, () => procMemory("Rss: 512 kB\n"));
  assert.match(bad.sampleError, /^owned 12:100: Incomplete smaps_rollup, fields read: Rss/);
  let i = 0;
  for (const row of [measure(() => []), measure(() => list, () => procMemory(sample)),
    measure(() => list, () => { throw new Error("denied"); }),
    measure(() => i++ ? [root, stat(14, 12, 111)] : list)]) {
    assert.ok(row.sampleError);
    assert.deepEqual([row.processes, row.privateBytes, row.rssBytes], [null, null, null]);
  }
});
