import assert from "node:assert/strict";
import test from "node:test";
import { cleanupOwnedChromium } from "../scripts/lib/owned-chromium-cleanup.mjs";
import { cleanupOwnedEdgeChromium, gracefulCdpExit } from "../scripts/lib/graceful-owned-chromium-cleanup.mjs";
import { reconcileChromiumBirths } from "../scripts/lib/reconcile-chromium-births.mjs";
const identity = { pid: 42, parentPid: 1, createdAt: "2026-11-07T00:00:00.000123Z" };
const base = { identity, observedPids: [42, 43], disconnect: async () => {}, queryIdentity: async () => identity,
  census: async () => [], pause: async () => {} };
test("CDP requests clean exit only for the recorded live root, not a reused PID or late session", async () => {
  const calls = [];
  const session = { send: async method => calls.push(method) };
  const browser = { isConnected: () => true, newBrowserCDPSession: async () => session };
  assert.equal(gracefulCdpExit(null), undefined);
  const requestGracefulClose = gracefulCdpExit(browser);
  const options = { ...base, requestGracefulClose, kill: async () => calls.push("kill") };
  await cleanupOwnedEdgeChromium({ ...options, queryIdentity: async () => ({ ...identity, parentPid: 123 }) });
  assert.deepEqual(calls, []);
  let first = true;
  const r = await cleanupOwnedEdgeChromium({ ...options, queryIdentity: async () => {
    if (!first) return null;
    first = false;
    return identity;
  } });
  assert.ok(r.gracefulClose.allObservedPidsAbsent);
  assert.deepEqual(calls, ["Browser.close"]);
  let resolve;
  const delayed = new Promise(done => { resolve = done; });
  await assert.rejects(gracefulCdpExit({ ...browser, newBrowserCDPSession: () => delayed }, 5), /timed out/);
  resolve(session);
  await delayed;
  assert.deepEqual(calls, ["Browser.close"]);
});
test("taskkill255 is preserved and independently reconciled only when ALL observed PIDs are absent", async () => {
  const r = await cleanupOwnedChromium({ ...base, kill: async pid => { assert.equal(pid, 42); throw Object.assign(new Error("child operation not supported"), { code: 255 }); } });
  assert.equal(r.status, "owned-observed-pids-absent"); assert.equal(r.commandErrors[0].code, 255);
  assert.equal(r.rootIdentityMatched, true); assert.equal(r.individualChildKills, false);
  assert.deepEqual(r.observedPids, [42, 43]); assert.deepEqual(r.observations[0].current, []);
});
test("live child or unavailable census fails closed even if root exited or taskkill returned success", async () => {
  for (const census of [async () => [{ ...identity, pid: 43 }], async () => { throw new Error("CIM unavailable"); }, async () => undefined]) {
    let killed = 0;
    const r = await cleanupOwnedChromium({ ...base, queryIdentity: async () => null, census, kill: async () => { killed++; } });
    assert.equal(r.status, "owned-observed-pids-not-proven-absent"); assert.equal(r.observations.length, 4); assert.equal(killed, 0);
  }
});
test("changed parent or submillisecond birth never authorizes root/child termination", async () => {
  for (const current of [{ ...identity, parentPid: 2 }, { ...identity, createdAt: "2026-11-07T00:00:00.000124Z" }]) {
    let killed = 0;
    const r = await cleanupOwnedChromium({ ...base, queryIdentity: async () => current, census: async () => [current], kill: async () => { killed++; } });
    assert.equal(killed, 0); assert.equal(r.rootIdentityMatched, false); assert.ok(r.identityErrors);
    assert.equal(r.status, "owned-observed-pids-not-proven-absent");
  }
});
test("disconnect failure cannot skip owned teardown; census retries keep unavailable distinct from empty", async () => {
  let calls = 0, kills = 0;
  const r = await cleanupOwnedChromium({ ...base, disconnect: async () => { throw new Error("transport already closed"); },
    kill: async () => { kills++; }, census: async () => { if (++calls === 1) throw new Error("unavailable"); return []; } });
  assert.equal(kills, 1); assert.equal(r.status, "owned-observed-pids-absent"); assert.ok(r.disconnectErrors);
  assert.equal(r.observations[0].current, null); assert.deepEqual(r.observations[1].current, []);
});

test("Edge teardown lets the root and lagging child exit before force even if CDP closes without an acknowledgement", async () => {
  const child = { ...identity, pid: 43, parentPid: 42 };
  const snapshots = [[identity, child], [child], [], []];
  const calls = [];
  const r = await cleanupOwnedEdgeChromium({ ...base,
    queryIdentity: async pid => { calls.push("identity"); assert.equal(pid, 42); return snapshots.length < 2 ? null : identity; },
    requestGracefulClose: async () => { calls.push("request"); throw new Error("CDP already disconnected"); },
    census: async pids => { calls.push("census"); assert.deepEqual(pids, [42, 43]); return snapshots.shift(); },
    disconnect: async () => { calls.push("disconnect"); },
    pause: async ms => { calls.push(ms); },
    kill: async () => { calls.push("kill"); } });
  assert.deepEqual(calls, ["identity", "request", "census", 2000, "census", 2000, "census", "disconnect", "identity", "census"]);
  assert.equal(r.status, "owned-observed-pids-absent");
  assert.ok(r.gracefulClose.requestErrors);
  assert.equal(r.gracefulClose.allObservedPidsAbsent, true);
  assert.equal(r.rootKillAttempted, false);
});

test("a full grace window precedes a fresh birth check and any forced root termination", async () => {
  let censuses = 0, identities = 0, killed = false, disconnected = false, closeRequests = 0;
  const r = await cleanupOwnedEdgeChromium({ ...base,
    requestGracefulClose: async () => { assert.equal(identities, 1); closeRequests++; },
    queryIdentity: async () => { if (identities++) assert.ok(disconnected); return identity; },
    disconnect: async () => { assert.equal(censuses, 4); disconnected = true; },
    kill: async pid => { assert.equal(pid, 42); assert.equal(identities, 2); killed = true; },
    census: async () => { censuses++; return killed ? [] : [identity]; } });
  assert.equal(censuses, 5);
  assert.equal(closeRequests, 1);
  assert.equal(r.gracefulClose.allObservedPidsAbsent, false);
  assert.equal(r.rootKillAttempted, true);
  assert.equal(r.status, "owned-observed-pids-absent");
});

test("Edge never requests close or force against a reused PID and rechecks ownership before force", async () => {
  const reused = { ...identity, createdAt: "2026-11-07T00:00:00.000124Z" };
  for (const reuseBeforeClose of [true, false]) {
    let identities = 0, requested = 0, killed = 0;
    const r = await cleanupOwnedEdgeChromium({ ...base,
      queryIdentity: async () => (!identities++ && !reuseBeforeClose ? identity : reused),
      requestGracefulClose: async () => { requested++; },
      kill: async () => { killed++; }, census: async () => [reused] });
    assert.equal(requested, Number(!reuseBeforeClose));
    assert.equal(killed, 0);
    assert.ok(r.identityErrors);
    assert.equal(r.status, "owned-observed-pids-not-proven-absent");
  }
});

test("Edge still requires post-disconnect census proof, preserving unavailable and duplicate rows as errors", async () => {
  const snapshots = [[], undefined, [identity, identity], undefined, undefined];
  const r = await cleanupOwnedEdgeChromium({ ...base, requestGracefulClose: async () => {},
    census: async () => snapshots.shift(), kill: async () => assert.fail("graceful absence must not trigger force") });
  assert.equal(r.gracefulClose.allObservedPidsAbsent, true);
  assert.equal(r.observations.length, 4);
  assert.ok(r.observations.every(row => row.current === null && row.unavailable));
  assert.equal(r.status, "owned-observed-pids-not-proven-absent");
});

test("birth-aware reconciliation proves reuse only when the current birth is later than every sampled birth", () => {
  const child = { pid: 43, parentPid: 42, createdAt: "2026-11-07T00:00:00.0001249Z" };
  const args = { identity, observedPids: [42, 43], samples: [{ processes: [child] }] };
  const unrelated = { pid: 43, parentPid: 7, createdAt: "2026-11-07T00:00:00.000125Z" };
  const outcome = reconcileChromiumBirths({ ...args, current: [unrelated] });
  assert.equal(outcome.allObservedBirthsAbsent, true); assert.equal(outcome.noProcessesKilled, true);
  assert.deepEqual(outcome.reused.map(row => row.pid), [43]);
  for (const createdAt of ["2026-11-07T00:00:00.000124Z", "2026-11-07T00:00:00.000122Z"]) {
    const uncertain = reconcileChromiumBirths({ ...args, current: [{ ...unrelated, createdAt }] });
    assert.equal(uncertain.allObservedBirthsAbsent, false); assert.deepEqual(uncertain.reused, []);
  }
  const multiple = { ...args, samples: [...args.samples, { processes: [{ ...child, createdAt: "2026-11-07T00:00:00.000126Z" }] }] };
  assert.equal(reconcileChromiumBirths({ ...multiple, current: [unrelated] }).allObservedBirthsAbsent, false);
});

test("long conversions reconcile the final birth without trimming the census or allowing unbounded input", () => {
  const child = { pid: 43, parentPid: 42, createdAt: "2026-11-07T00:00:00.0001249Z" };
  const samples = Array(30000).fill({ processes: [identity] });
  samples[29999] = { processes: [child] };
  const args = { identity, observedPids: [42,43], samples, current: [child] };
  assert.equal(reconcileChromiumBirths(args).allObservedBirthsAbsent, false);
  assert.equal(reconcileChromiumBirths({ ...args, current: [] }).allObservedBirthsAbsent, true);
  assert.throws(() => reconcileChromiumBirths({ ...args, samples: [...samples, {}] }));
});

test("birth-aware reconciliation fails closed on missing or contradictory ownership evidence", () => {
  const args = { identity, observedPids: [42, 43], samples: [{ processes: [{ ...identity, pid: 43 }] }], current: [] };
  assert.throws(() => reconcileChromiumBirths({ ...args, samples: [{}] }), /Missing sampled birth/);
  assert.throws(() => reconcileChromiumBirths({ ...args, current: undefined }));
  assert.throws(() => reconcileChromiumBirths({ ...args, current: [identity, identity] }));
  assert.throws(() => reconcileChromiumBirths({ ...args, current: [{ ...identity, pid: 51 }] }));
  assert.throws(() => reconcileChromiumBirths({ ...args, samples: [...args.samples, { processes: [{ ...identity, createdAt: "2026-11-07T00:00:00.000124Z" }] }] }), /root identity changed/);
});
