// Service worker check against the real packaged app. Never inspect or cache
// a media response. Rehash only the two independently pinned static assets.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { decodeBoundedValidationChunk } from "./bounded-validation-chunk.mjs";

export function auditStaticKeys(entries, assets, origin, allowedEngines) {
  assert.ok(entries.length > 0 && entries.length < 256);
  const paths = entries.map(({ url, method }) => {
    const u = new URL(url);
    assert.ok(method === "GET" && u.origin === origin && !u.search && !u.hash && !u.username && !u.password,
      "Nonstatic or foreign cache key");
    assert.ok(u.pathname === "/" || assets.has(u.pathname), "Non-application cache key");
    if (u.pathname.startsWith("/engines/")) assert.ok(allowedEngines.includes(u.pathname), "Unexpected engine");
    return u.pathname;
  }).sort();
  assert.equal(paths.length, new Set(paths).size);
  assert.ok(paths.includes("/"));
  for (const item of allowedEngines) assert.ok(paths.includes(item), "Missing cached timing engine");
  return paths;
}

export async function staticKeys(page, assets, origin, expected) {
  const entries = await page.evaluate(async () => {
    const keys = await caches.keys();
    if (keys.length !== 1 || !keys[0].startsWith("within-shell-")) throw new Error("Unexpected cache inventory");
    const requests = await (await caches.open(keys[0])).keys();
    if (requests.length > 256) throw new Error("Cache key limit");
    return requests.map(({ url, method }) => ({ url, method }));
  });
  return auditStaticKeys(entries, assets, origin, expected);
}

export async function verifyCacheBody(page, asset, origin) {
  const avc = /^engines\/avc-webm\/within-avc-webm-solo\.(mjs|wasm)$/.test(asset.relative);
  if (!avc) assert.match(asset.relative, /^engines\/(?:(?:mkv-iso\/within-mkv-iso-clock|mkv-aac\/within-mkv-aac|mkv-avc-mp4\/within-mkv-avc-mp4|remux-qualification\/within-mkv-hevc-mp4)\.(?:mjs|wasm)|mkv-avc-mp4\/within-mkv-avc-mp4-wide\.wasm)$/);
  assert.ok(asset.bytes > 0 && asset.bytes <= (avc ? 4 : 2) * 1048576);
  const reader = await page.evaluateHandle(async url => {
    const response = await caches.match(url);
    if (!response?.ok || response.url !== url || !response.body) throw new Error("Static cache mismatch");
    return response.body.getReader({ mode: "byob" });
  }, origin + "/" + asset.relative);
  const hash = createHash("sha256");
  let bytes = 0, maxRead = 0;
  try {
    for (;;) {
      const encoded = await reader.evaluate(async r => {
        const { done, value } = await r.read(new Uint8Array(65536));
        return done ? null : window.__WITHIN_AUDIO_VALIDATION_CHUNK__(value);
      });
      if (encoded === null) break;
      const block = decodeBoundedValidationChunk(encoded);
      bytes += block.length;
      assert.ok(bytes <= asset.bytes);
      maxRead = Math.max(maxRead, block.length);
      hash.update(block);
    }
  } finally {
    try { await reader.evaluate(async r => { try { await r.cancel(); } finally { r.releaseLock(); } }); }
    finally { await reader.dispose(); }
  }
  const sha256 = hash.digest("hex");
  assert.equal(bytes, asset.bytes);
  assert.equal(sha256, asset.sha256);
  return { relative: asset.relative, bytes, sha256, maxRead };
}

export async function prepareOfflineClock({ page, server, assets, report }) {
  const origin = server.baseURL;
  const details = report.offline = { offline: false, cacheBodies: [], serverStopped: false };
  await page.goto(origin + "/");
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: 15000 });
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: 15000 });
  details.shell = await staticKeys(page, assets, origin, []);
  const expected = report.served.map(a => "/" + a.relative);
  let picker;
  return {
    get picker() { return picker; },
    async close() {
      if (!picker) return;
      await picker.detach();
      details.pickerDetached = true;
    },
    async checkPhase(stage) {
      const snapshot = await page.evaluate(() => ({ online: navigator.onLine, events: window.__offlineEvents }));
      details.checkpoints.push({ stage, ...snapshot });
      assert.equal(snapshot.online, false, "Unexpected network status at " + stage);
      assert.ok(!snapshot.events.includes("online"), "Chrome reported a transient return online");
    },
    async disconnect() {
      // Reload the test-only picker while online. Neither a preloaded worker nor
      // an external HTTP server can supply the engine to the next conversion.
      await page.reload();
      await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready");
      assert.equal(await page.evaluate(() => !!navigator.serviceWorker.controller), true);
      details.warm = await staticKeys(page, assets, origin, expected);
      for (const asset of report.served) details.cacheBodies.push(await verifyCacheBody(page, asset, origin));
      details.serverClosure = await server.close();
      assert.equal(details.serverClosure.ownedRootAbsent, true);
      await assert.rejects(fetch(origin, { signal: AbortSignal.timeout(2000) }),
        error => error.cause?.code === "ECONNREFUSED");
      details.serverStopped = true;
      picker = await page.context().newCDPSession(page);
      details.checkpoints = [];
      await page.evaluate(() => {
        const events = window.__offlineEvents = [];
        const record = e => { if (events.length < 16) events.push(e.type); };
        window.addEventListener("offline", record);
        window.addEventListener("online", record);
      });
      await page.context().setOffline(true);
      await page.waitForFunction(() => navigator.onLine === false, undefined, { timeout: 10000 });
      details.offline = true;
      details.onlineRequests = report.requests;
      await this.checkPhase("server stopped");
    },
    async verify() {
      await this.checkPhase("after cleanup");
      details.after = await staticKeys(page, assets, origin, expected);
      assert.deepEqual(details.after, details.warm);
      assert.equal(report.requests, details.onlineRequests, "Unexpected network request during offline conversion");
      assert.deepEqual(report.forbiddenRequests, []);
      assert.deepEqual(report.jobs.map(j => j.action), ["online", "online", "offline", "offline"]);
      assert.ok(details.serverStopped && details.offline);
    },
  };
}
