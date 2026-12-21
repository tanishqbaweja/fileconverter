// Linux diagnostics only. Private resident memory is not Windows Private Bytes.
// https://docs.kernel.org/filesystems/proc.html (stat + smaps_rollup).
import assert from "node:assert/strict";
import { closeSync, openSync, read, readFileSync, readSync, readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";

export function procStat(text, withFaults = false) {
  // comm can contain spaces, closing parentheses or newlines.
  const start = text.indexOf(" ("), end = text.lastIndexOf(") ");
  assert.ok(start > 0 && end > start);
  const fields = text.slice(end + 2).trim().split(/\s+/);
  const [pid, parentPid, group, session, startTicks] =
    [text.slice(0, start), fields[1], fields[2], fields[3], fields[19]].map(Number);
  for (const n of [pid, parentPid, group, session, startTicks]) assert.ok(Number.isSafeInteger(n) && n >= 0);
  assert.ok(pid > 0);
  const result = { pid, parentPid, group, session, startTicks, zombie: fields[0] === "Z" };
  if (withFaults) {
    // /proc/pid/stat fields 10 and 12, excluding cumulative child counts.
    // https://man7.org/linux/man-pages/man5/proc_pid_stat.5.html
    const counter = s => /^\d+$/.test(s) && Number.isSafeInteger(Number(s)) ? Number(s) : null;
    result.faults = { minor: counter(fields[7]), major: counter(fields[9]) };
  }
  return result;
}

export function procMemory(text, details = false) {
  const data = new Map();
  for (const [, key, count] of text.matchAll(/^(Rss|Private_Clean|Private_Dirty|Private_Hugetlb|Shared_Hugetlb|Swap):\s+(\d+) kB$/gm)) {
    const bytes = Number(count) * 1024;
    assert.ok(!data.has(key) && Number.isSafeInteger(bytes));
    data.set(key, bytes);
  }
  assert.equal(data.size, 6, "Incomplete smaps_rollup, fields read: " + [...data.keys()].join(","));
  const privateBytes = data.get("Private_Clean") + data.get("Private_Dirty") + data.get("Private_Hugetlb");
  const rssBytes = data.get("Rss") + data.get("Private_Hugetlb") + data.get("Shared_Hugetlb");
  assert.ok(rssBytes > 0 && privateBytes <= rssBytes, "Invalid private/RSS: " + privateBytes + "/" + rssBytes);
  return { privateBytes, rssBytes, swapBytes: data.get("Swap"),
    ...(details ? { privateCleanBytes: data.get("Private_Clean"), privateDirtyBytes: data.get("Private_Dirty"),
      privateHugeBytes: data.get("Private_Hugetlb") } : {}) };
}

const birth = p => p.pid + ":" + p.startTicks;

// Diagnostic only. These are overlapping fields (PSS is proportional,
// not private memory). Missing optional data cannot change the tree sum.
export function procBacking(text) {
  const fields = { Anonymous: null, Pss_Anon: null, Pss_File: null, Pss_Shmem: null, AnonHugePages: null };
  const seen = new Set();
  for (const [, key, count] of text.matchAll(/^(Anonymous|Pss_Anon|Pss_File|Pss_Shmem|AnonHugePages):[ \t]+(\d+) kB$/gm)) {
    const bytes = Number(count) * 1024;
    fields[key] = !seen.has(key) && Number.isSafeInteger(bytes) ? bytes : null;
    seen.add(key);
  }
  return fields;
}

export function descendants(root, census, seen) {
  const index = new Map(census.map(p => [p.pid, p]));
  assert.equal(index.size, census.length);
  const browser = index.get(root.pid);
  assert.ok(browser && birth(browser) === birth(root) && !browser.zombie, "Browser root absent or replaced");
  // Launch in an owned session. Count reparented processes too, regardless
  // of executable, role or type. Match previously seen PIDs only by birth.
  assert.ok(browser.session === root.pid && browser.group === root.pid && root.startTicks > 0);
  const selected = new Map([[browser.pid, browser]]);
  let count;
  do {
    count = selected.size;
    for (const p of census) {
      const parent = selected.get(p.parentPid);
      if (p.session === browser.session || seen.has(birth(p)) || (parent && p.startTicks >= parent.startTicks))
        selected.set(p.pid, p);
    }
  } while (selected.size !== count);
  assert.ok(count <= 128 && seen.size <= 4096);
  for (const p of selected.values()) seen.add(birth(p));
  return [...selected.values()].filter(p => !p.zombie).sort((a,b) => a.pid - b.pid);
}

export function linuxIdentity(pid, withFaults = false) {
  assert.ok(Number.isSafeInteger(pid) && pid > 0);
  const p = procStat(readFileSync("/proc/" + pid + "/stat", "utf8"), withFaults);
  assert.equal(p.pid, pid);
  return p;
}
export function census(withFaults = false) {
  const rows = [];
  for (const name of readdirSync("/proc")) {
    if (!/^\d+$/.test(name)) continue;
    try { rows.push(linuxIdentity(Number(name), withFaults)); }
    catch (e) { if (!["ENOENT", "ESRCH"].includes(e.code)) throw e; }
    assert.ok(rows.length < 16384);
  }
  return rows;
}

// Parse only the five integer identity fields and state. A command may
// itself contain a newline or ') '; the final closing parenthesis delimits it.
export function statIdentity(bytes) {
  const start = bytes.indexOf(32), end = bytes.lastIndexOf(41);
  assert.ok(start > 0 && bytes[start + 1] === 40 && end > start + 1 &&
    bytes[end + 1] === 32 && bytes[end + 2] > 32 && bytes[end + 3] === 32);
  const integer = (at, until) => {
    assert.ok(until > at);
    let n = 0;
    for (; at < until; at++) {
      const digit = bytes[at] - 48;
      if (digit < 0 || digit > 9) throw new Error("Malformed proc identity");
      n = n * 10 + digit;
    }
    assert.ok(Number.isSafeInteger(n));
    return n;
  };
  const pid = integer(0, start);
  assert.ok(pid > 0);
  let pos = end + 4;
  const next = () => {
    const from = pos;
    while (pos < bytes.length && bytes[pos] > 32) pos++;
    assert.ok(pos > from && pos < bytes.length);
    const value = integer(from, pos);
    pos++;
    return value;
  };
  const parentPid = next(), group = next(), session = next();
  for (let field = 7; field < 22; field++) {
    const from = pos;
    while (pos < bytes.length && bytes[pos] > 32) pos++;
    assert.ok(pos > from && bytes[pos] === 32);
    pos++;
  }
  return { pid, parentPid, group, session, startTicks: next(), zombie: bytes[end + 2] === 90 };
}

// Scan all numeric entries twice as before. Retain no paths, process
// names or samples in the reusable scratch. No descriptor survives a read.
export function createLinuxCensus(io = { readdirSync, openSync, readSync, closeSync }) {
  const buffer = Buffer.alloc(8192);
  return () => {
    const rows = [];
    for (const name of io.readdirSync("/proc")) {
      if (!/^\d+$/.test(name)) continue;
      const pid = Number(name);
      assert.ok(Number.isSafeInteger(pid) && pid > 0);
      let fd, length = 0;
      try {
        fd = io.openSync("/proc/" + pid + "/stat", "r");
        for (;;) {
          assert.ok(length < buffer.length, "Oversized proc stat");
          const n = io.readSync(fd, buffer, length, buffer.length - length, null);
          if (n === 0) break;
          length += n;
        }
        const p = statIdentity(buffer.subarray(0, length));
        assert.equal(p.pid, pid);
        rows.push(p);
        assert.ok(rows.length < 16384);
      } catch (e) {
        if (e.code !== "ENOENT" && e.code !== "ESRCH") throw e;
      } finally {
        buffer.fill(0, 0, length);
        if (fd !== undefined) io.closeSync(fd);
      }
    }
    return rows;
  };
}

// A procfs rollup reports no file size. Issue the expensive first reads
// directly on the file pool, without a separate async stat and buffer
// allocation for every process. Never retain a descriptor across samples.
// Each slot is exclusive until EOF, including when the first read is short.
export function scheduledRollups(io = { openSync, read, closeSync }, backing = false) {
  const pool = [];
  let allocated = 0;
  const priority = new Map();
  return {
    priority,
    async memory(pid) {
      assert.ok(Number.isSafeInteger(pid) && pid > 0);
      if (!pool.length) {
        assert.ok(allocated < 128, "Too many in-flight rollups");
        pool.push(Buffer.allocUnsafe(8192));
        allocated++;
      }
      const buffer = pool.pop();
      let fd;
      try {
        fd = io.openSync("/proc/" + pid + "/smaps_rollup", "r");
        let length = 0;
        for (;;) {
          assert.ok(length < buffer.length, "Oversized smaps_rollup");
          const n = await new Promise((resolve, reject) => {
            io.read(fd, buffer, length, buffer.length - length, null,
              (error, count) => error ? reject(error) : resolve(count));
          });
          if (!n) break;
          length += n;
        }
        const text = buffer.toString("utf8", 0, length);
        const values = procMemory(text, true);
        return backing ? { ...values, backing: procBacking(text) } : values;
      } finally {
        pool.push(buffer);
        if (fd !== undefined) io.closeSync(fd);
      }
    },
  };
}

// Full census on each side of the reads. PID churn is an unavailable
// sample, never a silently smaller total. Save no data on unrelated PIDs.
export async function linuxTreeSample(root, seen, sequence, sources = {}) {
  const started = Date.now(), timestamp = new Date(started).toISOString();
  const scan = sources.scan ?? census;
  const memory = sources.memory ?? (async pid => procMemory(await readFile("/proc/" + pid + "/smaps_rollup", "utf8"), true));
  let result, phase = "initial census";
  try {
    const before = descendants(root, scan(), seen);
    // Queue just this census (at most 128, normally 12–16) on Node's
    // bounded file pool. Drain all reads before a second census or retry.
    // Larger address spaces can take longer to walk. A previous reading
    // affects scheduling only: all current births still need fresh data.
    const hints = sources.priority;
    const order = hints ? before.slice().sort((a,b) =>
      (hints.get(birth(b)) ?? 0) - (hints.get(birth(a)) ?? 0)) : before;
    const reads = await Promise.allSettled(order.map(async p => {
      const values = await memory(p.pid);
      if (values.swapBytes !== 0) throw new Error("Swapped pages outside resident measurement");
      return { ...p, ...values };
    }));
    // A permanent error must not be obscured by a simultaneous exit.
    const failed = reads.findIndex(r => r.status === "rejected" && !["ENOENT", "ESRCH"].includes(r.reason?.code));
    const index = failed >= 0 ? failed : reads.findIndex(r => r.status === "rejected");
    if (index >= 0) {
      phase = "owned " + birth(order[index]);
      throw reads[index].reason;
    }
    const processes = reads.map(r => r.value);
    if (hints) processes.sort((a,b) => a.pid - b.pid);
    phase = "second census";
    const after = descendants(root, scan(), seen);
    if (before.map(birth).join() !== after.map(birth).join()) throw new Error("Tree changed");
    if (sources.faults) for (const [i,p] of processes.entries()) {
      // Same process and birth on both sides of this rollup, never a
      // substitute for the private memory total.
      assert.equal(birth(p), birth(after[i]));
      p.afterFaults = after[i].faults;
    }
    if (hints) {
      hints.clear();
      for (const p of processes) hints.set(birth(p), p.rssBytes);
    }
    const total = name => processes.reduce((s,p) => s + p[name], 0);
    result = { processes, privateBytes: total("privateBytes"), rssBytes: total("rssBytes"),
      swapBytes: total("swapBytes"), sampleError: null };
  } catch (e) {
    result = { processes: null, privateBytes: null, rssBytes: null, swapBytes: null,
      sampleError: (phase + ": " + (e.code && e.code !== "ERR_ASSERTION" ? e.code : e.message)).slice(0, 180) };
  }
  return { sequence, timestamp, elapsedMs: started, nativeElapsedMs: Date.now() - started, ...result };
}

// A child may exit between the /proc census and smaps_rollup. Never
// reuse partial observations or retry valid peaks, permission denials,
// swap, accounting or identity errors.
const changed = row => /^(?:second census: Tree changed|owned \d+:\d+: (?:ENOENT|ESRCH))$/.test(row.sampleError);
export async function linuxTreeTick(root, seen, sequence, sources) {
  const first = await linuxTreeSample(root, seen, sequence, sources);
  if (first.nativeElapsedMs >= 100 || !changed(first)) return first;
  const second = await linuxTreeSample(root, seen, sequence, sources);
  const span = second.elapsedMs + second.nativeElapsedMs - first.elapsedMs;
  if (!second.sampleError && span >= 0 && span < 100)
    return { ...second, failedAttempt: first, totalReadMs: span };
  return { ...first, failedRetry: second, totalReadMs: span };
}

// A blank control reproduced two consecutive invalid readings around
// 61 s. Use only the remaining part of that 100 ms tick. Retain both original
// failed censuses, count every child again and reject late replies.
export async function linuxBurstTick(root, seen, sequence, sources) {
  const start = performance.now();
  const row = await linuxTreeTick(root, seen, sequence, sources);
  if (!row.failedRetry || !changed(row) || !changed(row.failedRetry) ||
      row.totalReadMs >= 100 || row.totalReadMs < 0 || performance.now() - start >= 100) return row;
  const last = await linuxTreeSample(root, seen, sequence, sources);
  const span = last.elapsedMs + last.nativeElapsedMs - row.elapsedMs;
  const monotonicMs = performance.now() - start;
  if (!last.sampleError && span >= 0 && span < 100 && monotonicMs < 100)
    return { ...last, failedAttempt: row, totalReadMs: span, monotonicMs };
  return { ...row, finalAttempt: last, attemptSpanMs: span, monotonicMs };
}
