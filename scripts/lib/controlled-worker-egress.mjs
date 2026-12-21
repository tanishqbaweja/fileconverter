// Synthetic canaries only. No selected file, frame routing, request-body
// logging, uploaded assets, or host-side method filter in these controls.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { setTimeout as pause } from "node:timers/promises";

const shell = ["/", "/icon.svg", "/manifest.webmanifest", "/THIRD_PARTY_NOTICES.txt"];
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

async function listen(script) {
  const hits = { write: 0, query: 0, unlisted: 0, head: 0, script: 0 };
  const server = createServer((req, res) => {
    // Deliberately accept writes. A server refusal must not look like a
    // client-side block. Never parse, buffer, or record a request body.
    res.setHeader("Cache-Control", "no-store");
    if (!["GET", "HEAD"].includes(req.method)) {
      hits.write++;
      res.writeHead(204).end();
      return;
    }
    if (req.method === "HEAD") hits.head++;
    if (req.url === "/sw.js") {
      hits.script++;
      res.setHeader("Content-Type", "application/javascript");
      res.end(script);
      return;
    }
    if (req.url.includes("?")) hits.query++;
    else if (!shell.includes(req.url) && req.url !== "/favicon.ico") hits.unlisted++;
    res.setHeader("Content-Type", req.url === "/" ? "text/html" : "text/plain");
    res.end(req.url === "/" ? '<!doctype html><link rel="icon" href="data:,"><title>Local network control</title>' : "control");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { hits, base: "http://127.0.0.1:" + server.address().port,
    async close() {
      await new Promise((resolve,reject) => {
        server.close(error => error ? reject(error) : resolve());
        server.closeAllConnections();
      });
    } };
}

export async function checkControlledEgress(browser, report, drain) {
  const script = await readFile(new URL("../../dist/client/sw.js", import.meta.url));
  assert.ok(script.length < 131072 && !script.includes("/* STATIC_PATHS */ null"));
  const control = report.egress = { workerSha256: sha(script), hasSelectedFiles: false,
    playwrightRouting: false, pass: false };
  const local = await listen(script);
  let other, context;
  try {
    other = await listen(script);
    context = await browser.newContext({ serviceWorkers: "allow" });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    await page.goto(local.base);
    assert.equal(await page.evaluate(() => navigator.serviceWorker.controller === null), true);
    // Detect a blind or unreachable listener before enabling the worker.
    control.uncontrolled = await page.evaluate(async other => {
      const r = await fetch("/icon.svg", { method: "POST", body: "control" });
      const q = await fetch("/icon.svg?synthetic=1");
      const u = await fetch("/assets/not-in-the-build.js");
      await fetch(other+"/icon.svg", { method:"POST", mode:"no-cors", body:"control" });
      return [r.status,q.status,u.status];
    }, other.base);
    assert.deepEqual(control.uncontrolled, [204,200,200]);
    control.before = { ...local.hits, foreign: other.hits.write };
    assert.deepEqual(control.before, { write:1, query:1, unlisted:1, head:0, script:0, foreign:1 });
    await drain();
    await page.evaluate(() => navigator.serviceWorker.register("/sw.js").then(() => true));
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await drain();
    control.probes = await page.evaluate(async other => {
      const attempts = [
        ["/icon.svg", "POST"], ["/", "PUT"], ["/", "PATCH"], ["/", "DELETE"],
        ["/icon.svg?synthetic=1", "GET"], ["/assets/not-in-the-build.js", "GET"],
        ["/engines/remux/not-in-the-build.wasm", "GET"], ["/?test=1", "GET"],
        [other+"/icon.svg", "POST"],
      ];
      const blocked = [];
      for (const [url,method] of attempts) {
        try {
          await fetch(url, { method, body: method === "GET" ? undefined : "control",
            mode: url.startsWith("http") ? "no-cors" : "same-origin" });
          blocked.push(false);
        } catch (e) { blocked.push(e instanceof TypeError); }
      }
      const beaconQueued = navigator.sendBeacon("/icon.svg", "control");
      const head = await fetch("/icon.svg", { method:"HEAD" });
      const names = await caches.keys();
      const cache = await caches.open(names[0]);
      const entries = await cache.keys();
      return { blocked, beaconQueued, head: head.status, caches: names.length,
        clean: entries.every(x => x.method === "GET" && x.url === location.origin+new URL(x.url).pathname),
        keys: entries.map(x => new URL(x.url).pathname).sort() };
    }, other.base);
    await pause(600);
    await drain();
    control.after = { ...local.hits, foreign: other.hits.write };
    assert.deepEqual(control.after, { ...control.before, head: 1, script: 1 });
    assert.deepEqual(control.probes, { blocked: Array(9).fill(true), beaconQueued: true, head: 200,
      caches:1, clean:true, keys:[...shell].sort() });
    control.pass = true;
  } finally {
    try { await context?.close(); }
    finally { await Promise.all([local.close(), other?.close()]); control.listenersClosed = true; }
  }
}
