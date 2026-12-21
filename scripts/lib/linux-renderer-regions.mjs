// Diagnostic on the owned Chrome renderer only. No address, path, label or
// raw smaps row may leave the reader. No access to process memory contents.
import assert from "node:assert/strict";
import { closeSync, openSync, readSync } from "node:fs";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { linuxIdentity } from "./linux-chromium-memory.mjs";

const MiB = 1048576;
const maxBytes = 16 * MiB;
const limit = 16;
function category(name, permissions) {
  if (name.startsWith("[stack")) return "stack";
  if (name === "[heap]") return "heap";
  if (name.startsWith("[anon:")) {
    if (/partition.?alloc/i.test(name)) return "partition";
    if (/\bv8\b/i.test(name)) return "v8";
    if (/blink/i.test(name)) return "blink";
    return "named-anonymous";
  }
  if (permissions.endsWith("s") || /^(?:\/memfd:|\/dev\/shm\/|\[anon_shmem:)/.test(name))
    return "shared-mapping";
  if (name === "") return permissions.includes("x") ? "anonymous-executable" : "anonymous";
  return permissions.includes("x") ? "file-executable" : "other";
}

export function summarizeRegions(text) {
  assert.ok(text.length && text.length <= maxBytes && text.endsWith("\n"), "Invalid smaps extent");
  const groups = {};
  let kind, count = 0, privateBytes = 0, row = {};
  const finish = () => {
    if (!kind) return;
    const owned = row.Private_Clean + row.Private_Dirty + row.Private_Hugetlb;
    assert.ok(Number.isSafeInteger(owned) && Number.isSafeInteger(row.Rss) &&
      Number.isSafeInteger(row.Anonymous) && owned <= row.Rss + row.Private_Hugetlb, "Incomplete smaps region");
    const group = groups[kind] ??= { regions: 0, privateBytes: 0, dirtyBytes: 0, anonymousBytes: 0, largestPrivateBytes: 0 };
    group.regions++;
    group.privateBytes += owned;
    group.dirtyBytes += row.Private_Dirty;
    group.anonymousBytes += row.Anonymous;
    group.largestPrivateBytes = Math.max(group.largestPrivateBytes, owned);
    privateBytes += owned;
  };
  // Parse fields only; splitting all smaps lines into objects creates
  // substantial avoidable monitoring overhead in a large renderer.
  const fields = /^(?:[\da-f]+-[\da-f]+ ([-rwxps]{4}) [\da-f]+ [\da-f]+:[\da-f]+ \d+[ \t]*(.*)|(Rss|Private_Clean|Private_Dirty|Private_Hugetlb|Anonymous):[ \t]+(\d+) kB)$/gm;
  for (const [, permissions, name, field, value] of text.matchAll(fields)) {
    if (permissions) {
      finish();
      assert.ok(++count <= 32768);
      kind = category(name, permissions);
      row = {};
    } else {
      assert.ok(kind && !Object.hasOwn(row, field), "Unexpected smaps field");
      row[field] = Number(value) * 1024;
    }
  }
  finish();
  assert.ok(count && privateBytes > 0 && Number.isSafeInteger(privateBytes));
  return { count, privateBytes, groups };
}

function matches(id) {
  const p = linuxIdentity(id.pid);
  return !p.zombie && p.startTicks === id.startTicks && p.parentPid === id.parentPid;
}

// The role comes from the loaded-page CDP + /proc birth witness, never
// from the size of an arbitrary utility process. Do no synchronous I/O
// in the primary sampling worker or in the Playwright driver.
export function observeRegions(root, loaded, witness, factory = () =>
  new Worker(new URL(import.meta.url), { workerData: { kind: "owned-renderer-regions" } })) {
  const roles = witness?.roles ?? [];
  const renderer = loaded.processes.filter(p => roles.some(w => w.sameBirth && w.type === "renderer" &&
    w.pid === p.pid && w.startTicks === p.startTicks)).sort((a,b) => b.privateBytes - a.privateBytes)[0];
  assert.ok(renderer && witness.sequence === loaded.sequence, "No verified loaded renderer");
  const id = ({ pid, startTicks, parentPid }) => ({ pid, startTicks, parentPid });
  const worker = factory();
  const record = { renderer: id(renderer), observations: [], limit, busy: 0, capped: 0, error: false };
  let pending, previous, job, next = 0;
  const scheduled = [3500, 12000, 25000];
  const capture = (row, p, phase, riseBytes) => {
    if (pending) { record.busy++; return; }
    if (record.observations.length >= limit) { record.capped++; return; }
    pending = { sequence: row.sequence, phase, job: job?.index ?? null,
      tickMs: row.elapsedMs, triggerBytes: p.privateBytes, riseBytes, requested: Date.now(), summary: null };
    record.observations.push(pending);
    worker.postMessage({ renderer: record.renderer, root: id(root) });
  };
  worker.on("message", reply => {
    if (!pending) { record.error = true; return; }
    Object.assign(pending, reply);
    pending = undefined;
  });
  worker.on("error", () => { record.error = true; });
  capture(loaded, renderer, "loaded", null);
  return {
    record,
    observe(row, active) {
      if (record.error) return;
      if (active !== job) { job = active; next = 0; previous = undefined; }
      const p = row.processes?.find(x => x.pid === renderer.pid && x.startTicks === renderer.startTicks &&
        x.parentPid === renderer.parentPid);
      if (!p || !active?.start || row.elapsedMs < active.start || active.end) {
        previous = undefined; return;
      }
      const rise = previous && previous.sequence + 1 === row.sequence ? p.privateBytes - previous.bytes : null;
      previous = { sequence: row.sequence, bytes: p.privateBytes };
      if (rise !== null && rise >= 28 * MiB) capture(row, p, "rise", rise);
      else if (next < scheduled.length && row.elapsedMs - active.start >= scheduled[next]) {
        next++;
        capture(row, p, "active", rise);
      }
    },
    settled(row) {
      const p = row.processes.find(x => x.pid === renderer.pid && x.startTicks === renderer.startTicks &&
        x.parentPid === renderer.parentPid);
      if (p) capture(row, p, "cleanup", null);
    },
    async close() {
      await worker.terminate();
      if (pending) pending.reason = "ended";
      record.stopped = true;
    },
  };
}

if (!isMainThread && workerData?.kind === "owned-renderer-regions") {
  const buffer = Buffer.allocUnsafe(maxBytes);
  parentPort.on("message", ({ renderer, root }) => {
    const started = Date.now();
    let bytes = 0;
    try {
      assert.ok(matches(root) && matches(renderer), "birth");
      const fd = openSync("/proc/" + renderer.pid + "/smaps", "r");
      try {
        for (;;) {
          assert.ok(bytes < buffer.length, "limit");
          const n = readSync(fd, buffer, bytes, Math.min(65536, buffer.length - bytes), null);
          if (!n) break;
          bytes += n;
        }
      } finally { closeSync(fd); }
      const readEnd = Date.now();
      assert.ok(matches(renderer) && matches(root), "birth");
      const summary = summarizeRegions(buffer.toString("utf8", 0, bytes));
      parentPort.postMessage({ started, readEnd, completed: Date.now(), summary });
    } catch (error) {
      const reason = ["ENOENT", "ESRCH", "EACCES", "EPERM"].includes(error.code) ? error.code :
        ["birth", "limit"].includes(error.message) ? error.message : "unavailable";
      parentPort.postMessage({ started, completed: Date.now(), reason, summary: null });
    } finally { buffer.fill(0, 0, bytes); }
  });
}
