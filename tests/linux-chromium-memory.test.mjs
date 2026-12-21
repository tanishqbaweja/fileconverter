import assert from "node:assert/strict";
import test from "node:test";
import { descendants, linuxTreeSample, linuxTreeTick, linuxBurstTick, procStat, procMemory, scheduledRollups, census, createLinuxCensus } from "../scripts/lib/linux-chromium-memory.mjs";

test("fixed census reads full records including names with embedded delimiters; rejects stale tails", () => {
  const text = (id, state, ticks) => id + " (x ) é\n ) test) " + state + " 32 35 34 " +
    [...Array(15).fill(-2), ticks, 123, 0].join(" ") + "\n";
  let content = text(301, "Z", 1234567890), opens = 0, closes = 0;
  const buffers = new Set();
  const scan = createLinuxCensus({
    readdirSync: () => ["other", "300", "301"],
    openSync(name) {
      if (name === "/proc/300/stat") throw Object.assign(new Error(), { code: "ENOENT" });
      assert.equal(name, "/proc/301/stat");
      return ++opens;
    },
    readSync(fd, buf, offset, max) {
      buffers.add(buf);
      const src = Buffer.from(content);
      return src.copy(buf, offset, offset, Math.min(src.length, offset + Math.min(7, max)));
    },
    closeSync(fd) { assert.equal(fd, ++closes); },
  });
  assert.deepEqual(scan(), [procStat(content)]);
  content = text(301, "S", 789);
  assert.deepEqual(scan(), [procStat(content)]);
  for (content of ["", "301 (a) R 3 3 1 ", text(302, "Z", 2), text(301, "R", -1),
    text(301, "R", 9007199254740992), text(301, "R", 1).padEnd(8192, " ")]) assert.throws(scan);
  assert.equal(opens, closes);
  assert.equal(buffers.size, 1);
  for (const b of buffers) assert.ok(b.every(x => x === 0));
});

test("census refuses inaccessible processes and compares simultaneous identities on Linux", () => {
  const denied = createLinuxCensus({ readdirSync: () => ["2"],
    openSync() { throw Object.assign(new Error(), { code: "EACCES" }); } });
  assert.throws(denied, { code: "EACCES" });
  if (process.platform !== "linux") return;
  const before = census(), actual = createLinuxCensus()(), after = census();
  const own = rows => rows.find(r => r.pid === process.pid);
  assert.ok(own(actual));
  assert.deepEqual(own(actual), own(before));
  assert.deepEqual(own(actual), own(after));
});

const stat = (pid, parentPid, startTicks, session = 12) =>
  procStat(pid + " (test ) xyz) S " + [parentPid, session, session, ...Array(15).fill(0), startTicks, 3].join(" "));
const root = stat(12, 8, 100);

test("optional fault readings bracket the same birth and omit waited child counters", async () => {
  const record = (minor, major) => "12 (x) S 8 12 12 0 -1 4 " + minor + " 12000 " + major +
    " 15000 0 0 0 0 0 0 0 0 100 11";
  assert.deepEqual(procStat(record(31, 2)), root);
  assert.deepEqual(procStat(record(-1, "bad"), true).faults, { minor: null, major: null });
  let i = 0;
  const sample = await linuxTreeSample(root, new Set(), 1, {
    faults: true, scan: () => [procStat(record(30 + i++, 2), true)],
    memory: async () => ({ privateBytes: 8192, rssBytes: 16384, swapBytes: 0 }),
  });
  assert.equal(i, 2);
  assert.equal(sample.privateBytes, 8192);
  assert.deepEqual(sample.processes[0].faults, { minor: 30, major: 2 });
  assert.deepEqual(sample.processes[0].afterFaults, { minor: 31, major: 2 });
});
const sample = "Rss: 80 kB\nPrivate_Clean: 17 kB\nPrivate_Dirty: 22 kB\nPrivate_Hugetlb: 4 kB\nShared_Hugetlb: 2 kB\nSwap: 5 kB\n";

test("scheduled rollups read through short chunks, require EOF and never reuse old field data", async () => {
  const clean = sample.replace("Swap: 5", "Swap: 0");
  let content = clean, opens = 0, closes = 0, denied = false;
  const buffers = new Set();
  const { memory } = scheduledRollups({
    openSync(file, mode) {
      assert.deepEqual([file, mode], ["/proc/12/smaps_rollup", "r"]);
      return ++opens;
    },
    read(fd, buffer, offset, bytes, position, cb) {
      assert.equal(fd, opens);
      assert.equal(position, null);
      buffers.add(buffer);
      if (denied) return cb(Object.assign(new Error("denied"), { code: "EACCES" }));
      const part = content.slice(offset, offset + Math.min(bytes, 13));
      cb(null, buffer.write(part, offset));
    },
    closeSync(fd) { assert.equal(fd, ++closes); },
  });
  assert.deepEqual(await memory(12), procMemory(clean, true));
  content = "Rss: 80 kB\n";
  await assert.rejects(memory(12), /Incomplete/);
  content = clean.padEnd(8192, " ");
  await assert.rejects(memory(12), /Oversized/);
  denied = true;
  await assert.rejects(memory(12), { code: "EACCES" });
  assert.deepEqual([buffers.size, opens, closes], [1, 4, 4]);
});

test("scheduling changes order only, never substitutes or reassigns measurements after churn", async () => {
  const seen = new Set(), order = [], priority = new Map();
  let start = 102, size = 403;
  const reader = { priority, scan: () => [root, stat(14, 12, start)],
    memory(pid) {
      order.push(pid);
      if (size === 0) throw Object.assign(new Error(), { code: pid === 14 ? "ESRCH" : "EACCES" });
      return { privateBytes: pid === 14 ? size : 10, rssBytes: pid === 14 ? 500 : 30, swapBytes: 0 };
    } };
  const read = () => linuxBurstTick(root, seen, 1, reader);
  assert.equal((await read()).privateBytes, 413);
  size = 310;
  const next = await read();
  assert.equal(next.privateBytes, 320);
  assert.deepEqual(next.processes.map(p => p.pid), [12, 14]);
  size = 0;
  assert.equal((await read()).sampleError, "owned 12:100: EACCES");
  start++;
  size = 210;
  assert.equal((await read()).privateBytes, 220);
  assert.deepEqual(order, [12, 14, 14, 12, 14, 12, 12, 14]);
  assert.deepEqual([...priority.keys()], ["12:100", "14:103"]);
});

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
