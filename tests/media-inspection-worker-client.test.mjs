import assert from "node:assert/strict";
import test from "node:test";
import { inspectMediaSelectionInWorker, inspectMediaSourceInWorker } from "../lib/media-source-inspection-client.ts";
import { inspectMediaSource } from "../lib/media-source-inspection.ts";
import { conversionProfiles, formats as registryFormats, isPublishedProfile } from "../lib/capability-registry.ts";

function createMockWorker(postFailure) {
  return {
    onmessage: null, onerror: null, onmessageerror: null, sent: [], terminated: 0,
    postMessage(message) { if (postFailure) throw postFailure; this.sent.push(message); },
    terminate() { this.terminated++; },
  };
}
function assertReleased(worker) {
  assert.equal(worker.terminated, 1);
  for (const event of ["onmessage", "onerror", "onmessageerror"]) assert.equal(worker[event], null);
}

test("a batch sends only one handle at a time to one disposable worker with real completion progress", async () => {
  const files = Array.from({ length: 256 }, () => new Blob(["not read on the page"]));
  const worker = createMockWorker(), progress = [];
  let workers = 0;
  const pending = inspectMediaSelectionInWorker(files, "mkv", new AbortController().signal, n => progress.push(n),
    () => { workers++; return worker; });
  for (const [batchIndex, file] of files.entries()) {
    assert.equal(worker.sent.length, batchIndex + 1);
    assert.equal(worker.sent.at(-1).file, file);
    assert.deepEqual(worker.sent.at(-1), { file, formatId: "mkv", batchIndex, batchSize: 256 });
    worker.onmessage({ data: { ok: true, batchIndex, inspection: { codec: String(batchIndex) } } });
    assert.equal(progress.at(-1), batchIndex + 1);
  }
  assert.deepEqual((await pending).map(i => i.codec), files.map((_, i) => String(i)));
  assert.equal(workers, 1);
  assertReleased(worker);
  await assert.rejects(inspectMediaSelectionInWorker([...files, files[0]], "mkv", new AbortController().signal,
    undefined, () => assert.fail("must not launch")), /selection size/);
});

test("batch cancellation, missing headers and stale responses cannot advance a partial batch", async () => {
  for (const failure of ["cancel", "stale", "null", "limit", "invalid"]) {
    const worker = createMockWorker(), lifetime = new AbortController();
    const pending = inspectMediaSelectionInWorker([new Blob(), new Blob(), new Blob()], "mkv",
      lifetime.signal, undefined, () => worker);
    worker.onmessage({ data: { ok: true, batchIndex: 0, inspection: { streams: [{ codec: "AAC" }] } } });
    const late = worker.onmessage;
    if (failure === "cancel") lifetime.abort();
    else late({ data: { ok: failure !== "invalid", batchIndex: failure === "stale" ? 0 : 1,
      error: "bad header", inspection: failure === "null" ? null : { streams: Array(failure === "limit" ? 2048 : 1) } } });
    await assert.rejects(pending, failure === "cancel" ? { name: "AbortError" } : /File 2 of 3/);
    late({ data: { ok: true, batchIndex: 1, inspection: { codec: "obsolete" } } });
    assert.equal(worker.sent.length, 2);
    assertReleased(worker);
  }
});

test("media source UI receives only the worker summary and never reads the input on the page", async () => {
  const worker = createMockWorker(), signal = new AbortController().signal;
  const file = new Blob([new Uint8Array(64)]);
  file.slice = () => assert.fail("page must not read media bytes");
  const pending = inspectMediaSourceInWorker(file, "mkv", signal, () => worker);
  assert.deepEqual(worker.sent, [{ file, formatId: "mkv" }]);
  const summary = { container: "Matroska", inspectedBytes: 64, maximumInspectionBytes: 65536 };
  worker.onmessage({ data: { ok: true, inspection: summary } });
  assert.equal(await pending, summary);
  assertReleased(worker);
});

test("reselection terminates an obsolete worker and a late reply cannot settle the new inspection", async () => {
  const stale = createMockWorker(), current = createMockWorker(), lifetime = new AbortController();
  const previous = inspectMediaSourceInWorker(new Blob(), "wav", lifetime.signal, () => stale);
  const late = stale.onmessage;
  const rejected = assert.rejects(previous, { name: "AbortError" });
  lifetime.abort(); await rejected;
  const next = inspectMediaSourceInWorker(new Blob(), "flv", new AbortController().signal, () => current);
  late({ data: { ok: true, inspection: { codec: "obsolete" } } });
  current.onmessage({ data: { ok: true, inspection: { codec: "new" } } });
  assert.deepEqual(await next, { codec: "new" });
  assertReleased(stale); assertReleased(current);
});

test("unsupported or already cancelled selections launch nothing, and terminal faults release ownership", async () => {
  const never = () => assert.fail("must not launch");
  assert.equal(await inspectMediaSourceInWorker(new Blob(), "csv", new AbortController().signal, never), null);
  await assert.rejects(inspectMediaSourceInWorker(new Blob(), "wma", AbortSignal.abort(), never), { name: "AbortError" });
  for (const [postFailure, finish, match] of [
    [new Error("post rejected"), () => {}, /post rejected/],
    [null, w => w.onerror({ preventDefault() {} }), /failed to load or run/],
    [null, w => w.onmessageerror(), /Unreadable/],
    [null, w => w.onmessage({ data: { ok: false, error: "Invalid bounded header" } }), /Invalid bounded header/],
  ]) {
    const worker = createMockWorker(postFailure);
    const checked = assert.rejects(inspectMediaSourceInWorker(new Blob(), "ogg", new AbortController().signal, () => worker), match);
    finish(worker); await checked;
    assertReleased(worker);
  }
});

test("worker activation covers the exact parser formats without starting for unrelated selections", async () => {
  const file = new Blob(), signal = new AbortController().signal;
  const publicMedia = new Set(conversionProfiles.filter(p => isPublishedProfile(p) && p.engine.startsWith("ffmpeg-")).map(p => p.input));
  assert.ok(publicMedia.size >= 25);
  for (const id of new Set([...registryFormats.map(format => format.id), "not-a-format"])) {
    // Empty media may be rejected as corrupt, but only supported formats are
    // routed to a parser at all. This also guards new registry additions.
    const supported = await inspectMediaSource(file, id).then(result => result !== null, () => true);
    if (publicMedia.has(id)) assert.ok(supported, "No media header parser for published input " + id);
    let launched = false;
    const worker = createMockWorker();
    const pending = inspectMediaSourceInWorker(file, id, signal, () => { launched = true; return worker; });
    if (launched) worker.onmessage({ data: { ok: true, inspection: null } });
    assert.equal(await pending, null);
    assert.equal(launched, supported, id);
  }
});
