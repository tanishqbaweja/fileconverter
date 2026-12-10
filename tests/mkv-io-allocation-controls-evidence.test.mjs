import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { reconcileNativeBirthRole } from "../scripts/lib/native-birth-role.mjs";
import { sameChromiumBirth } from "../scripts/lib/replay-chromium-burst-role.mjs";

const read = file => readFile(new URL(`../${file}`, import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const mib = 1048576;

test("read, write and copy replay separately at the unchanged whole-tree limit", async () => {
  const bytes = await read("evidence/2026-12-10T21-48-34-810Z-mkv-io-allocation-controls.json");
  assert.equal(sha(bytes), "4cad4f482baae4d9fbec9052393e11f20033eb53fa5bd4c10b4e30d08ee1e6d4");
  const r = JSON.parse(bytes);
  assert.equal(r.status, "completed-io-controls-not-conversion-acceptance");
  assert.equal(r.unchangedLimitMiB, 250); assert.equal(r.cleanupLimitMiB, 96);
  assert.equal(r.fixture.bytes, 256 * mib); assert.equal(r.fixture.batchBytes, 4 * mib);
  assert.equal(r.fixture.batchIntervalMs, 125); assert.equal(r.fixture.syntheticNonMedia, true);
  assert.equal(r.ownedRemoved, true);
  assert.deepEqual(r.arms.map(a => a.mode), ["read", "write", "copy"]);
  assert.equal(new Set(r.arms.map(a => `${a.identity.pid}:${a.identity.createdAt}`)).size, 3);
  const table = [];
  for (const a of r.arms) {
    assert.equal(a.selection.method, "DOM.setFileInputFiles"); assert.equal(a.selection.contentPayloadsSent, 0);
    assert.equal(a.selection.diagnosticInputElementUsed, true);
    assert.equal(a.io.diskReadBytes, a.mode === "write" ? 0 : r.fixture.bytes);
    assert.equal(a.io.diskWrittenBytes, a.mode === "read" ? 0 : r.fixture.bytes);
    assert.equal(a.io.maxReadBytes, a.mode === "write" ? 0 : 256 * 1024);
    assert.equal(a.io.maxWriteBytes, a.mode === "read" ? 0 : mib);
    if (a.mode === "read") assert.equal(a.physicalOutput, undefined);
    else assert.deepEqual(a.physicalOutput, { bytes: r.fixture.bytes, sha256: r.fixture.sha256, independentlyReadAllBytes: true });
    assert.equal(a.deleted, a.mode === "read" ? 0 : 1);
    assert.deepEqual(a.network, { static: 2, refused: 0 });
    assert.equal(a.browserCleanup.status, "owned-observed-pids-absent");
    assert.equal(a.browserCleanup.rootKillAttempted, false); assert.equal(a.ownedRemoved, true);

    const packed = await read(a.archive.file); assert.equal(sha(packed), a.archive.sha256);
    const raw = gunzipSync(packed, { maxOutputLength: 8 * mib }); assert.equal(sha(raw), a.archive.rawSha256);
    const rows = JSON.parse(raw); assert.equal(rows.length, a.archive.sampleCount);
    const active = rows.filter(row => Date.parse(row.timestamp) >= a.io.start && Date.parse(row.timestamp) <= a.io.end);
    assert.equal(active.length, 73);
    for (const row of active) assert.equal(row.processes.reduce((n, p) => n + p.privateBytes, 0), row.privateBytes);
    const peak = active.reduce((x, y) => x.privateBytes >= y.privateBytes ? x : y);
    assert.deepEqual(peak, a.memory.peak);
    const idle = rows.find(row => row.timestamp === a.loaded.lastTimestamp);
    const rootAtPeak = peak.processes.find(p => p.pid === a.identity.pid);
    const rootAtIdle = idle.processes.find(p => sameChromiumBirth(p, rootAtPeak));
    assert.equal(reconcileNativeBirthRole(rootAtPeak, a.observer.birthTypeCapture).type, "browser");
    const renderers = active.flatMap(row => row.processes).filter(p => reconcileNativeBirthRole(p, a.observer.birthTypeCapture).type === "renderer");
    assert.ok(renderers.length > 0);
    table.push([(peak.privateBytes - a.blank.privateBytes) / mib, (peak.privateBytes - a.loaded.privateBytes) / mib,
      (rootAtPeak.privateBytes - rootAtIdle.privateBytes) / mib, Math.max(...renderers.map(p => p.privateBytes / mib)), a.cleanupDriftMiB]);
  }
  assert.deepEqual(table, [
    [92.921875, 66.51171875, 59.17578125, 32.9296875, 44.98828125],
    [35.1015625, 8.14453125, 1.90625, 29.41015625, 3.87109375],
    [58.80859375, 37.265625, 28.9609375, 33.64453125, 47.75],
  ]);
});

test("the first control failed before browser I/O because the remote-file adapter rejected the size", async () => {
  const bytes = await read("evidence/2026-12-10T21-46-55-719Z-mkv-io-allocation-controls.json");
  assert.equal(sha(bytes), "af6782c0798bc69d14bb45bfa5c82ce912ff594a60829c3fded71b03330aaa16");
  const r = JSON.parse(bytes), [a] = r.arms;
  assert.equal(r.status, "failed-io-control");
  assert.match(r.failures[0], /Cannot transfer files larger than 50Mb/);
  assert.equal(a.io, undefined); assert.equal(a.memory, undefined);
  assert.equal(r.ownedRemoved, true); assert.equal(a.ownedRemoved, true);
  assert.equal(a.browserCleanup.status, "owned-observed-pids-absent");
  const archive = await read(a.archive.file); assert.equal(sha(archive), a.archive.sha256);
});
