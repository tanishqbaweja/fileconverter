import assert from "node:assert/strict";
import test from "node:test";
import { auditStaticKeys } from "../scripts/lib/iso-clock-offline.mjs";
import { replay } from "../scripts/lib/mkv-iso-clock-replay.mjs";
import { checkDeliveredEngine } from "../scripts/lib/mkv-iso-release-evidence.mjs";

test("offline cache is constrained to real app GETs and the selected engine pair", () => {
  const origin = "http://127.0.0.1:4567";
  const engines = ["/engines/mkv-iso/within-mkv-iso-clock.mjs",
    "/engines/mkv-iso/within-mkv-iso-clock.wasm"];
  const allowed = new Set(["/icon.svg", "/assets/ui.js", "/engines/remux/other.wasm", ...engines]);
  const shell = ["/", "/icon.svg", "/assets/ui.js"];
  const check = (paths, expected = engines) => auditStaticKeys(paths.map(item => typeof item === "string"
    ? { url: origin + item, method: "GET" } : item), allowed, origin, expected);
  assert.deepEqual(check(shell, []), [...shell].sort());
  assert.deepEqual(check([...shell, ...engines]), [...shell, ...engines].sort());
  assert.throws(() => check([...shell, ...engines], []));
  assert.throws(() => check([...shell, engines[0]]));
  for (const invalid of ["/engines/remux/other.wasm", "/input.mkv", "/save.mov", "/?test=1", "/icon.svg?name=private",
    "/", { url: "https://example.org/icon.svg", method: "GET" }, { url: origin + "/assets/ui.js", method: "POST" }])
    assert.throws(() => check([...shell, ...engines, invalid]));
});

async function assertFilePairs(file, pin) {
  const r = await replay(file, pin);
  assert.equal(r.conversions, 4);
  assert.ok(r.offline.offline && r.offline.serverStopped && r.offline.serverClosure.ownedRootAbsent);
  assert.equal(r.requests, r.offline.onlineRequests);
  assert.deepEqual(r.jobs.map(j => j.action), ["online", "online", "offline", "offline"]);
  assert.ok(r.offline.shell.every(s => !s.startsWith("/engines/")));
  assert.equal(r.offline.cacheBodies.length, 2);
  for (const c of r.offline.cacheBodies) {
    assert.ok(c.maxRead <= 65536 && c.bytes > 0);
    assert.deepEqual(r.staged.build.files[c.relative.split("/").at(-1)], { sha256: c.sha256, bytes: c.bytes });
    assert.ok(r.offline.warm.includes("/" + c.relative));
  }
  for (const [index, j] of r.jobs.entries()) {
    assert.equal(j.state, "complete");
    assert.equal(j.extension, index % 2 ? "3gp" : "mov");
    const v = j.validation;
    assert.deepEqual(v.errors, []);
    assert.equal(v.sha256, r.jobs[index % 2].validation.sha256);
    assert.ok(j.selection.productionInputElementUsed && !j.selection.contentPayloadsSent);
    assert.deepEqual(v.streams.map(s => s.decoded), r.inputs[0].facts.streams.map(s => s.decoded));
    assert.deepEqual(v.streams.map(s => s.packetProof.packets), [96, 189]);
    assert.equal(v.streams[1].packetProof.initialSkipSamples, 1024);
  }
  return r;
}

test("first server-stop experiment remains failed despite matching offline output", async () => {
  const r = await assertFilePairs("evidence/2026-12-20T20-22-24-136Z-mkv-iso-aac.json",
    "bec66afe755198b82fe0cf1b4768f595c88d9a815d1fa8c8cc22f378adeaa860");
  assert.equal(r.status, "failed-mkv-iso-aac");
  assert.match(r.failures[0], /true !== false/);
});

test("same MOV and 3GP conversions with a fresh worker, unreachable server and Chrome offline", async () => {
  const r = await assertFilePairs("evidence/2026-12-20T20-25-16-590Z-mkv-iso-aac.json",
    "7a36ec02d058fb217b13d340bffee25ca34897f76ee050536ef67d635130581d");
  assert.equal(r.status, "passed-private-mkv-iso-offline");
  assert.deepEqual(r.failures, []);
  assert.ok(r.offline.pickerDetached);
  assert.deepEqual(r.offline.warm, r.offline.after);
  assert.equal(r.offline.checkpoints.length, 8);
  for (const point of r.offline.checkpoints) {
    assert.equal(point.online, false);
    assert.deepEqual(point.events, ["offline"]);
  }
  assert.equal(Math.max(...r.jobs.map(j => j.memory.incrementalPrivateMiB)), 179.171875);
});

test("production MOV and 3GP load the pinned public writer with the server stopped", async () => {
  const r = await assertFilePairs("evidence/2026-12-20T20-43-41-142Z-mkv-iso-aac.json",
    "2abb8e04afa64a02d14ae66d889e62d1ffdd81b9899eb663bfc66c01a4002169");
  await checkDeliveredEngine(r);
  assert.equal(r.status, "passed-release-mkv-iso-offline");
  assert.ok(r.offline.pickerDetached);
  assert.equal(r.offline.checkpoints.length, 8);
  assert.deepEqual(r.offline.warm, r.offline.after);
  assert.ok(!r.offline.after.some(p => p.includes("qualification")));
  for (const point of r.offline.checkpoints) {
    assert.equal(point.online, false);
    assert.deepEqual(point.events, ["offline"]);
  }
});
