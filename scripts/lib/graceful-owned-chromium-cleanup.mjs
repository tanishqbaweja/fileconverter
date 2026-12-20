import assert from "node:assert/strict";
import { boundedErrorDetails } from "./bounded-error-details.mjs";
import { cleanupOwnedChromium, queryObservedPidCensus } from "./owned-chromium-cleanup.mjs";
import { queryReliableProcessIdentity } from "./reliable-owned-identity.mjs";

// Playwright's connectOverCDP.close disconnects the client. Request a
// graceful browser exit first, only after the root birth check below.
export function gracefulCdpExit(browser, deadlineMs = 2500) {
  if (!browser?.isConnected()) return undefined;
  return async () => {
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(new Error("Owned browser close timed out")), deadlineMs);
    try {
      await Promise.race([(async () => {
        const session = await browser.newBrowserCDPSession();
        controller.signal.throwIfAborted();
        await session.send("Browser.close");
      })(), new Promise((_, reject) => controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true }))]);
    } finally { clearTimeout(deadline); }
  };
}

// An owned browser can disconnect CDP before its children finish exiting.
// Give those processes a bounded grace period, then use the normal independent
// post-disconnect census and birth-checked root fallback. Never kill a child
// individually or from a process name/list of PIDs.
export async function cleanupOwnedEdgeChromium({
  identity, observedPids, requestGracefulClose, disconnect, kill,
  census = queryObservedPidCensus, queryIdentity = queryReliableProcessIdentity,
  pause = ms => new Promise(resolve => setTimeout(resolve, ms)),
}) {
  const maxGraceCensuses = 4, intervalMs = 2000;
  const grace = { rootIdentityMatched: false, requestAttempted: false, maximumCensusQueries: maxGraceCensuses,
    observations: [], allObservedPidsAbsent: false };
  async function checkedCensus(pids) {
    const rows = await census(pids);
    assert.ok(Array.isArray(rows) && rows.length <= pids.length);
    assert.ok(rows.every(row => pids.includes(row.pid) && Number.isSafeInteger(row.parentPid) && Number.isFinite(Date.parse(row.createdAt))));
    assert.equal(new Set(rows.map(row => row.pid)).size, rows.length);
    return rows;
  }
  async function gracefulClose() {
    if (!requestGracefulClose) return;
    const root = await queryIdentity(identity.pid);
    if (root === null) return;
    assert.deepEqual(root, identity, "Never request close on a changed/reused owned root identity");
    grace.rootIdentityMatched = true;
    grace.requestAttempted = true;
    try { await requestGracefulClose(); } catch (error) { grace.requestErrors = boundedErrorDetails(error); }
    const pids = [...new Set([...observedPids, identity.pid])];
    for (let round = 0; round < maxGraceCensuses; round++) {
      const observation = { acquiredAt: new Date().toISOString(), current: null, unavailable: null };
      grace.observations.push(observation);
      try {
        observation.current = await checkedCensus(pids);
        if (!observation.current.length) { grace.allObservedPidsAbsent = true; return; }
      } catch (error) { observation.unavailable = boundedErrorDetails(error); }
      if (round + 1 < maxGraceCensuses) await pause(intervalMs);
    }
  }
  const result = await cleanupOwnedChromium({ identity, observedPids, kill,
    census: checkedCensus, pause: () => pause(intervalMs),
    queryIdentity: async pid => {
      const root = await queryIdentity(pid);
      assert.notEqual(root, undefined, "Unavailable root identity is not absence");
      if (grace.allObservedPidsAbsent && root !== null) {
        // A contradiction after independently observing a clean exit is
        // never grounds for a forced stop; continue to the final census.
        assert.notDeepEqual(root, identity, "Root identity contradicted the observed graceful exit");
      }
      return root;
    },
    disconnect: async () => {
      try { await gracefulClose(); } catch (error) { grace.identityOrObservationErrors = boundedErrorDetails(error); }
      finally { await disconnect(); }
    },
  });
  return { ...result, gracefulClose: grace };
}
