import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import test from "node:test";
import path from "node:path";
import { createOwnedRuntimeScratch } from "../scripts/lib/owned-runtime-scratch.mjs";
import { emitStaticWorker, pinStaticPaths } from "../build/static-worker-assets.ts";

const source = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
const allowed = ["/assets/converter-a1b2.js", "/engines/remux/within-remux.wasm"];
const origin = "http://127.0.0.1:3447";

function simulate(host = origin) {
  const events = new Map(), calls = [];
  const cache = { match: async (r, options) => {
    calls.push(["cache",r.url,options.cacheName]);
    return "static";
  }};
  runInNewContext(pinStaticPaths(source, allowed), {
    URL, Response, self: { location: { origin: host }, addEventListener(type, fn) { events.set(type, fn); } },
    caches: cache, fetch() { assert.fail("Unexpected fetch"); },
  });
  return { calls, send(route, method = "GET", mode = "cors") {
    const request = { method, mode, url: new URL(route,host).href,
      get body() { assert.fail("Should not read a request body"); } };
    let response;
    events.get("fetch")({ request, respondWith(result) { response = result; } });
    return response;
  } };
}

test("request bodies, invented asset names, foreign origins and query strings cannot reach cache or network", async () => {
  const { calls, send } = simulate();
  for (const method of ["POST","PUT","DELETE","PATCH","OPTIONS"]) {
    for (const route of ["/", "/icon.svg", "/?test=1", "/test-validator.html", ...allowed])
      assert.equal((await send(route, method)).type, "error");
  }
  for (const url of ["/?name=probe", "/?test=1", "/?timed-text-picker=1", "/assets/converter-a1b2.js?private",
    "/assets/not-in-the-build.js", "/engines/remux/not-in-the-build.wasm", "/engines%2fsvg/resvg.wasm",
    "https://elsewhere.invalid/icon.svg", "//localhost:3447/icon.svg", "/unknown", "/test-validator.html?q"]) {
    for (const verb of ["GET","HEAD"]) assert.equal((await send(url,verb)).type, "error");
  }
  assert.deepEqual(calls, []);
});

test("only named production assets are cacheable; loopback test navigations and the validator stay uncached", async () => {
  const { calls, send } = simulate();
  for (const url of ["/?test=1&directory=1", "/?timed-text-picker=1", "/test-validator.html"])
    assert.equal(send(url,"GET","navigate"), undefined);
  assert.equal(send("/icon.svg","HEAD"), undefined);
  assert.equal(send("/engines/svg/resvg.wasm"), undefined);
  assert.deepEqual(calls, []);
  for (const url of ["/", ...allowed]) assert.equal(await send(url), "static");
  assert.deepEqual(calls, ["/", ...allowed].map(url => ["cache",origin+url,"within-shell-v43"]));
  const remote = simulate("https://converter.invalid");
  assert.equal((await remote.send("/?test=1","GET","navigate")).type, "error");
});

test("worker inventory is deterministic and rejects ambiguous or private paths", () => {
  assert.equal(pinStaticPaths(source, allowed), pinStaticPaths(source, [...allowed].reverse()));
  for (const value of [[], [...allowed,...allowed], ["/assets/a?q"], ["/assets/../private"],
    ["/engines/SVG/resvg.wasm"], ["/assets/a%2fb.js"], ["/unexpected"], ["/assets//foo"]])
    assert.throws(() => pinStaticPaths(source,value));
  assert.throws(() => pinStaticPaths(source + source, allowed));
});

test("emission is confined to the generated worker and the private build alone includes its additional engine", async () => {
  const rt = await createOwnedRuntimeScratch("sw-inventory-");
  try {
    const root = rt.directory, dir = path.join(root,"dist","client"), target = path.join(dir,"sw.js");
    for (const rel of ["public","dist/client/assets","dist/client/engines/remux","dist/client/engines/svg"])
      await mkdir(path.join(root, rel), { recursive:true });
    await writeFile(path.join(root,"public/sw.js"),source,{flag:"wx"});
    for (const name of [...allowed, "/engines/svg/resvg.wasm"])
      await writeFile(path.join(dir, name),"fixture",{flag:"wx"});
    await writeFile(target,source,{flag:"wx"});
    await assert.rejects(emitStaticWorker(root,path.join(root,"public"),false));
    await emitStaticWorker(root,dir,false);
    assert.equal(await readFile(target,"utf8"), pinStaticPaths(source,allowed));
    await assert.rejects(emitStaticWorker(root,dir,true),/Unexpected service worker template/);
    await writeFile(target,source);
    await emitStaticWorker(root,dir,true);
    assert.match(await readFile(target,"utf8"), /remux-qualification\/mkv-header-41c4a075.wasm/);
    assert.equal(await readFile(path.join(root,"public/sw.js"),"utf8"),source);
  } finally { await rt.close(); }
});
