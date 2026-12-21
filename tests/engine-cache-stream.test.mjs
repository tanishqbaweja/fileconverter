import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { pinStaticPaths } from "../build/static-worker-assets.ts";

const code = pinStaticPaths(await readFile("public/sw.js", "utf8"), ["/engines/remux/within-remux.wasm"]);
const origin = "https://converter.invalid";

function setup(fault) {
  const handlers = new Map();
  const request = { method: "GET", url: origin + "/engines/remux/within-remux.wasm" };
  const counts = { fetched: 0, stored: 0, cloned: 0 };
  let stored;
  const cache = {
    async match(req) { assert.equal(req, request); return stored; },
    async put(req, response) {
      assert.equal(req, request);
      assert.equal(response.bodyUsed, false);
      counts.stored++;
      if (fault === "before") throw new Error("cache unavailable");
      response.bodyUsed = true;
      if (fault === "during") throw new Error("quota");
      if (fault !== "evicted") stored = { cached: true, bodyUsed: false };
    },
  };
  runInNewContext(code, {
    URL, self: { location: { origin }, addEventListener: (type, listener) => handlers.set(type, listener) },
    caches: { match: cache.match, open: async () => cache },
    fetch: async req => {
      assert.equal(req, request);
      counts.fetched++;
      return { ok: true, bodyUsed: false, clone() { counts.cloned++; throw new Error("Unexpected tee"); } };
    },
  });
  return { counts, load() {
    let result;
    handlers.get("fetch")({ request, respondWith(promise) { result = promise; } });
    return result;
  } };
}

test("cold engine delivery consumes one stream and warm delivery makes no network request", async () => {
  const { counts, load } = setup();
  assert.equal((await load()).cached, true);
  assert.equal((await load()).cached, true);
  assert.deepEqual(counts, { fetched: 1, stored: 1, cloned: 0 });
});

test("uncached online fallback never returns a consumed Wasm body or retries indefinitely", async () => {
  for (const failure of ["before", "during", "evicted"]) {
    const { counts, load } = setup(failure);
    assert.equal((await load()).bodyUsed, false);
    assert.deepEqual(counts, { fetched: failure === "before" ? 1 : 2, stored: 1, cloned: 0 });
  }
});
