import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { observeMkvWorkerLifetimes, workerRole } from "../scripts/lib/mkv-worker-lifetimes.mjs";

const origin = "http://127.0.0.1:4567";
const url = origin + "/assets/mkv-transfer.worker-wFx_e27.js";
async function setup(sample, passive = false) {
  const page = new EventEmitter(), session = new EventEmitter();
  page.workers = () => [];
  session.send = async method => assert.equal(method, "Target.setDiscoverTargets");
  session.detach = async () => { session.detached = true; };
  const browser = { newBrowserCDPSession: async () => session };
  const connect = async () => {
    assert.ok(!passive, "Passive tracking must not attach a worker debugger");
    return { sample, close: () => { session.closed = true; } };
  };
  const witness = await observeMkvWorkerLifetimes({ browser, page, origin, connect, passive });
  return { page, session, ...witness };
}
test("controller and nested writer target lifetimes are not Playwright handle counts", async () => {
  let targets = [{ type: "worker", url, targetId: "secret", usedJSHeapBytes: 1200, backingStorageBytes: 2048 }];
  const w = await setup(async () => ({ targets }));
  const worker = new EventEmitter();
  worker.url = () => origin + "/assets/conversion.worker-a93.js";
  w.page.emit("worker", worker);
  w.page.workers = () => [worker];
  const targetInfo = { type: "worker", url: "", targetId: "secret" };
  w.session.emit("Target.targetCreated", { targetInfo });
  w.session.emit("Target.targetInfoChanged", { targetInfo: { ...targetInfo, url } });
  const row = await w.capture("1-writing");
  assert.equal(row.realms[0].worker, 1);
  assert.equal(row.realms[0].role, "mkv-transfer");
  assert.equal(w.record.playwright[0].role, "conversion");
  assert.equal(w.record.targets.length, 1);
  w.session.emit("Target.targetDestroyed", { targetId: "secret" });
  targets = null;
  const after = await w.capture("1-terminal");
  assert.deepEqual(after.readers, [1]);
  assert.equal(after.realms, null);
  assert.ok(w.record.targets[0].closed);
  assert.equal(w.record.playwright[0].closed, null);
  worker.emit("close");
  assert.ok(w.record.playwright[0].closed);
  await w.close();
  assert.ok(w.session.detached && w.session.closed);
  assert.doesNotMatch(JSON.stringify(w.record), /secret|http:|\.js/);
  await assert.rejects(w.capture("2-writing"));
});
test("a five-job recovery sequence keeps the last cleanup and refuses any extra samples", async () => {
  const w = await setup(async () => ({ targets: [] }));
  await assert.rejects(w.capture("6-terminal"));
  await w.capture("loaded");
  for (let i=1;i<=5;i++) for (const phase of ["writing","terminal","cleanup"])
    await w.capture(i+"-"+phase);
  assert.equal(w.record.phases.length,16);
  assert.equal(w.record.phases.at(-1).phase,"5-cleanup");
  await assert.rejects(w.capture("5-cleanup"));
  await w.close();
});

test("a missing heap is not zero and unexpected target names never enter the receipt", async () => {
  const unknown = origin + "/private-input.mkv";
  const w = await setup(async () => ({ targets: [{ url: unknown, type: "worker", usedJSHeapBytes: null, error: "no reply" }] }));
  assert.equal(workerRole("https://other.invalid/assets/mkv-transfer.worker-b.js", origin), "other");
  const { realms } = await w.capture("loaded");
  assert.equal(realms[0].usedJSHeapBytes, null);
  assert.equal(realms[0].available, false);
  assert.equal(realms[0].worker, null);
  assert.doesNotMatch(JSON.stringify(w.record), /private-input/);
  for (let i = 0; i < 17; i++) w.session.emit("Target.targetCreated", { targetInfo: { type: "worker", url, targetId: i } });
  assert.equal(w.record.targets.length, 16);
  await assert.rejects(w.capture("1-cleanup"));
  await w.close();
});
test("large repeat uses passive discovery; unavailable heaps never become zero", async () => {
  const w = await setup(null, true);
  const t = { type: "worker", targetId: "private-id", url };
  w.session.send = async method => {
    assert.equal(method, "Target.getTargets");
    return { targetInfos: [t, { type: "page", url: origin + "/must-not-be-saved" }] };
  };
  w.session.emit("Target.targetCreated", { targetInfo: t });
  const { realms } = await w.capture("1-terminal");
  assert.deepEqual(realms.map(r => [r.worker, r.role, r.available, r.usedJSHeapBytes]), [[1, "mkv-transfer", false, null]]);
  assert.doesNotMatch(JSON.stringify(w.record), /private-id|must-not-be-saved/);
  await w.close();
  assert.ok(w.session.detached);
});
