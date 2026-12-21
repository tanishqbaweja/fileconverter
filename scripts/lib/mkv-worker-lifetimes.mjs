import assert from "node:assert/strict";
import { connectRealmSampler } from "./cdp-realm-memory.mjs";

// Playwright and Chromium have different worker identities and may see
// closes at different times. Keep their observations separate; no URLs,
// document names, worker handles or user data go into the receipt.
const maximumWorkers = 16;
export function workerRole(url, origin) {
  if (!url.startsWith(origin + "/")) return "other";
  const match = /^\/assets\/(conversion|media-source-inspection|mkv-transfer)\.worker-[\w-]+\.js$/.exec(url.slice(origin.length));
  return match ? match[1] : "other";
}

export async function observeMkvWorkerLifetimes({ browser, page, origin, socketUrl, connect = connectRealmSampler, passive = false }) {
  const session = await browser.newBrowserCDPSession();
  const targets = new Map(), handles = new WeakMap();
  const record = { diagnosticOnly: true, forcedGc: false, maximumWorkers, passive,
    targets: [], playwright: [], phases: [], overflow: false, stopped: false };
  let realms, busy = false;
  const track = (rows, role) => {
    if (rows.length >= maximumWorkers) { record.overflow = true; return null; }
    const row = { id: rows.length + 1, role, born: Date.now(), closed: null };
    rows.push(row);
    return row;
  };
  const seen = ({ targetInfo: t }) => {
    if (t.type !== "worker") return;
    const role = workerRole(t.url, origin), previous = targets.get(t.targetId);
    if (previous) {
      if (previous.role === "other") previous.role = role;
      return;
    }
    const row = track(record.targets, role);
    if (row) targets.set(t.targetId, row);
  };
  const destroyed = ({ targetId }) => {
    const row = targets.get(targetId);
    if (row) row.closed ??= Date.now();
  };
  const created = worker => {
    const row = track(record.playwright, workerRole(worker.url(), origin));
    if (!row) return;
    handles.set(worker, row.id);
    worker.once("close", () => { if (!record.stopped) row.closed = Date.now(); });
  };
  async function close() {
    if (record.stopped) return;
    record.stopped = true;
    page.off("worker", created);
    session.off("Target.targetCreated", seen);
    session.off("Target.targetInfoChanged", seen);
    session.off("Target.targetDestroyed", destroyed);
    realms?.close();
    await session.detach();
  }
  page.on("worker", created);
  session.on("Target.targetCreated", seen);
  session.on("Target.targetInfoChanged", seen);
  session.on("Target.targetDestroyed", destroyed);
  try {
    await session.send("Target.setDiscoverTargets", { discover: true, filter: [{ type: "worker" }] });
    if (!passive) realms = await connect(socketUrl, origin);
  } catch (error) {
    await close();
    throw error;
  }
  return { record, close, async capture(phase) {
    // One loaded snapshot plus three snapshots per job, up to five
    // jobs for fresh / interrupt / save / interrupt / save.
    assert.ok(!busy && !record.stopped && !record.overflow && record.phases.length < 16);
    assert.match(phase, /^(loaded|[1-5]-(writing|terminal|cleanup))$/);
    busy = true;
    try {
      const snapshot = { phase, startedAt: Date.now(), readers: page.workers().map(w => handles.get(w) ?? null) };
      // Never attach the worker heap debugger during the large-file repeat.
      // Query the same browser target list, marking every heap unavailable.
      const value = passive ? {
        targets: (await session.send("Target.getTargets")).targetInfos.filter(t => t.type === "worker")
          .map(t => ({ type: t.type, url: t.url, targetId: t.targetId, usedJSHeapBytes: null,
            allocatedJSHeapBytes: null, embedderHeapUsedBytes: null, backingStorageBytes: null })),
      } : await realms.sample();
      assert.ok((value.targets?.length ?? 0) <= maximumWorkers && snapshot.readers.length <= maximumWorkers);
      snapshot.realms = value.targets?.map(({ type, url, targetId, error, usedJSHeapBytes,
        allocatedJSHeapBytes, embedderHeapUsedBytes, backingStorageBytes }) => ({
        type, role: type === "worker" ? workerRole(url, origin) : type,
        worker: type === "worker" ? targets.get(targetId)?.id ?? null : null,
        available: !error && usedJSHeapBytes !== null, usedJSHeapBytes, allocatedJSHeapBytes,
        embedderHeapUsedBytes, backingStorageBytes,
      })) ?? null;
      snapshot.completedAt = Date.now();
      record.phases.push(snapshot);
      return snapshot;
    } finally { busy = false; }
  } };
}
