import assert from "node:assert/strict";
import { build } from "esbuild";
import path from "node:path";
import test from "node:test";
const root = path.resolve(import.meta.dirname, "..");
const bundle = await build({ stdin: { contents: 'export { StagedWorkerCoordinator } from "./lib/staged-worker-coordinator.ts"; export { validateStagedCopyHandoff } from "./lib/staged-copy-protocol.ts"; export { createVpxCompiledCoreSlot } from "./lib/vpx-compiled-core.ts"; export { createMpeg2CompiledCoreSlot } from "./lib/mpeg2-compiled-core.ts";',
  loader: "ts", resolveDir: root }, bundle: true, format: "esm", platform: "node", write: false });
const { StagedWorkerCoordinator, validateStagedCopyHandoff, createVpxCompiledCoreSlot, createMpeg2CompiledCoreSlot } = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
if (!globalThis.ErrorEvent) globalThis.ErrorEvent = class extends Event { constructor(type, options) { super(type, options); this.message = options.message; } };
class FakeWorker {
  onmessage = null; onerror = null; onmessageerror = null; messages = []; terminated = false;
  postMessage(message) { if (this.terminated) throw new Error("Retired worker used"); this.messages.push(message); }
  terminate() { this.terminated = true; }
  emit(data) { this.onmessage?.(new MessageEvent("message", { data })); }
}
const metrics = () => ({ inputBytes: 100, outputBytes: 0, queuedBytes: 0, peakQueuedBytes: 65536, pendingOperations: 0,
  peakPendingOperations: 1, maxReadChunkBytes: 65536, maxWriteChunkBytes: 65536, elapsedMs: 100,
  scratchBytes: 5000000, peakScratchBytes: 5000000, wasmMemoryBytes: 50331648, peakWasmMemoryBytes: 50331648,
  wasmMemories: {}, sharedArrayBufferBytes: 50331652, activeWorkerCount: 1, imageWorkingBytes: 0 });
function start(jobId = "job-1", profileId = "mkv-to-mp4") {
  return { type: "start", jobId, profileId, file: { size: 100 },
    destination: { mode: "staged-handle", handle: { chosen: jobId }, stagingName: `within-stage-${profileId}-${jobId}` },
    cancellationBuffer: new SharedArrayBuffer(4) };
}
const handoff = request => ({ type: "staged-copy-handoff", jobId: request.jobId, profileId: request.profileId,
  stagingName: request.destination.stagingName, stageClosed: true, jobStartedEpochMs: performance.timeOrigin + performance.now() - 100, metrics: metrics() });

test("staged saves accept actual native timeline/reread metrics without accepting malformed or saver-only state", () => {
  const request = start("timeline", "mkv-to-mp4-mpeg2");
  const job = { ...request, sourceBytes: 100 };
  const row = handoff(request), timeline = { mediaReadBytes: 350, mediaDurationUs: 1000000, mediaProcessedUs: 900000 };
  Object.assign(row.metrics, timeline);
  const approved = validateStagedCopyHandoff(row, job, row.jobStartedEpochMs + 1000);
  for (const [key, value] of Object.entries(timeline)) assert.equal(approved.metrics[key], value);
  for (const mutate of [m => { delete m.mediaDurationUs; }, m => { m.mediaProcessedUs = m.mediaDurationUs + 1; },
    m => { m.mediaReadBytes = -1; }, m => { m.mediaDurationUs = Infinity; }, m => { m.stagedSave = { copiedBytes: 1 }; }]) {
    const wrong = structuredClone(row);
    mutate(wrong.metrics);
    assert.throws(() => validateStagedCopyHandoff(wrong, job, row.jobStartedEpochMs + 1000), /Invalid completed-stage handoff/);
  }
});
test("staged native MPEG-2 and VPX audio audits retain automatic copy policy only", () => {
  const automatic = { requested: "automatic", nativeCode: 0, automaticPolicy: null };
  for (const profile of ["mkv-to-mp4-mpeg2", "mkv-vp8-to-mp4-mpeg4", "mkv-vp9-to-mp4-mpeg4", "mkv-to-mp4"]) {
    const request = start("audio-audit", profile), row = handoff(request), job = { ...request, sourceBytes: 100 };
    const now = row.jobStartedEpochMs + 1000;
    row.metrics.audioQualityArgument = automatic;
    if (profile === "mkv-to-mp4") assert.throws(() => validateStagedCopyHandoff(row, job, now), /Invalid completed-stage handoff/);
    else {
      const result = validateStagedCopyHandoff(row, job, now);
      assert.deepEqual(result.metrics.audioQualityArgument, automatic);
      assert.notEqual(result.metrics.audioQualityArgument, automatic);
    }
    for (const patch of [{ requested: "higher" }, { nativeCode: 3 }, { automaticPolicy: "opus-to-vorbis-q7" },
      { hidden: new Uint8Array(16) }, { [Symbol("hidden")]: new Uint8Array(16) }]) {
      row.metrics.audioQualityArgument = { ...automatic, ...patch };
      assert.throws(() => validateStagedCopyHandoff(row, job, now), /Invalid completed-stage handoff/);
    }
  }
});
const staticCode = () => ({ module: new WebAssembly.Module(new Uint8Array([0,97,115,109,1,0,0,0])), sha256: "a".repeat(64), byteLength: 8 });
const mpeg2Code = () => ({ decoder: staticCode().module, encoder: staticCode().module,
  binding: "a".repeat(64) + ":" + "b".repeat(64), decoderBytes: 8, encoderBytes: 8 });
function fixture(options = {}) {
  const encoders = [], savers = [], events = [], errors = [];
  const owner = new StagedWorkerCoordinator(() => { const worker = new FakeWorker(); encoders.push(worker); return worker; }, () => {
    assert.equal(encoders.at(-1).terminated, true, "Retire codec before creating saver");
    if (options.failSaveFactory) throw new Error("Save startup failure");
    const worker = new FakeWorker(); savers.push(worker); return worker;
  }, options.staticCodeSlot, options.mpeg2CodeSlot, options.lifecycleTarget);
  owner.onmessage = ({ data }) => events.push(data); owner.onerror = event => errors.push(event.message);
  return { owner, encoders, savers, events, errors };
}

const transition = (target, type, persisted = true) => target.dispatchEvent(Object.assign(new Event(type), { persisted }));
test("idle restoration factory failure follows normal worker error handling instead of escaping its lifecycle event", () => {
  const lifecycleTarget = new EventTarget(); let attempts = 0; const failures = [];
  const owner = new StagedWorkerCoordinator(() => { if (++attempts === 2) throw new Error("Restore startup failure"); return new FakeWorker(); },
    () => new FakeWorker(), undefined, undefined, lifecycleTarget);
  owner.onerror = event => failures.push(event.message);
  transition(lifecycleTarget, "pagehide"); transition(lifecycleTarget, "pageshow");
  assert.deepEqual(failures, ["Restore startup failure"]); transition(lifecycleTarget, "pageshow"); assert.equal(attempts, 2);
  owner.terminate();
});
test("idle pagehide retires only its worker and cached code; persisted pageshow installs exactly one fresh worker", () => {
  const lifecycleTarget = new EventTarget(), vpxSlot = createVpxCompiledCoreSlot(), mpeg2Slot = createMpeg2CompiledCoreSlot();
  vpxSlot.set(staticCode()); mpeg2Slot.set(mpeg2Code());
  const f = fixture({ lifecycleTarget, staticCodeSlot: vpxSlot, mpeg2CodeSlot: mpeg2Slot }); f.encoders[0].emit({ type: "ready" });
  transition(lifecycleTarget, "pagehide"); assert.equal(f.encoders[0].terminated, true);
  assert.equal(vpxSlot.get(), null); assert.equal(mpeg2Slot.get(), null);
  transition(lifecycleTarget, "pagehide"); transition(lifecycleTarget, "pageshow", false); assert.equal(f.encoders.length, 1);
  transition(lifecycleTarget, "pageshow"); assert.equal(f.encoders.length, 2); assert.equal(f.encoders[1].terminated, false);
  transition(lifecycleTarget, "pageshow"); assert.equal(f.encoders.length, 2);
  f.encoders[1].emit({ type: "ready" }); f.owner.postMessage(start()); assert.equal(f.encoders[1].messages.length, 1);
  f.owner.terminate(); vpxSlot.dispose(); mpeg2Slot.dispose();
});
test("navigation never retires an active conversion, a queued start or an active staged destination copy", () => {
  for (const phase of ["queued", "encoding", "saving"]) {
    const lifecycleTarget = new EventTarget(), f = fixture({ lifecycleTarget }), job = start();
    if (phase !== "queued") f.encoders[0].emit({ type: "ready" });
    f.owner.postMessage(job);
    if (phase === "saving") { f.encoders[0].emit(handoff(job)); f.savers[0].emit({ type: "ready" }); }
    const active = phase === "saving" ? f.savers[0] : f.encoders[0];
    transition(lifecycleTarget, "pagehide"); transition(lifecycleTarget, "pageshow"); assert.equal(active.terminated, false, phase);
    assert.equal(f.encoders.length, 1); f.owner.terminate();
  }
});
test("a start while idle-suspended restarts one worker and retains bounded readiness/cancellation semantics", () => {
  const lifecycleTarget = new EventTarget(), f = fixture({ lifecycleTarget }), job = start();
  transition(lifecycleTarget, "pagehide"); f.owner.postMessage(job); assert.equal(f.encoders.length, 2);
  f.owner.postMessage({ type: "cancel", jobId: job.jobId }); assert.equal(f.encoders[1].messages.length, 0);
  transition(lifecycleTarget, "pageshow"); assert.equal(f.encoders.length, 2);
  f.encoders[1].emit({ type: "ready" }); assert.deepEqual(f.encoders[1].messages.map(value => value.type), ["start", "cancel"]);
  f.owner.terminate();
});
test("terminating a suspended owner removes its lifecycle listeners and cannot resurrect a worker", () => {
  class LifecycleTarget extends EventTarget {
    listeners = new Set();
    addEventListener(type, listener, options) { super.addEventListener(type, listener, options); this.listeners.add(listener); }
    removeEventListener(type, listener, options) { super.removeEventListener(type, listener, options); this.listeners.delete(listener); }
  }
  const lifecycleTarget = new LifecycleTarget(), f = fixture({ lifecycleTarget }); assert.equal(lifecycleTarget.listeners.size, 2);
  transition(lifecycleTarget, "pagehide"); f.owner.terminate(); assert.equal(lifecycleTarget.listeners.size, 0);
  transition(lifecycleTarget, "pageshow"); assert.equal(f.encoders.length, 1);
  assert.throws(() => f.owner.postMessage(start()), /closed/);
});

test("MPEG-2 pair survives worker/coordinator replacement, never reaches saver, and mixed routes evict the prior engine", () => {
  const vpxSlot = createVpxCompiledCoreSlot(), mpeg2Slot = createMpeg2CompiledCoreSlot(); vpxSlot.set(staticCode());
  const f = fixture({ staticCodeSlot: vpxSlot, mpeg2CodeSlot: mpeg2Slot }), job = start("mpeg-a", "mkv-to-mp4-mpeg2"), core = mpeg2Code();
  f.encoders[0].emit({ type: "ready" }); f.owner.postMessage(job); assert.equal(vpxSlot.get(), null);
  f.encoders[0].emit({ type: "mpeg2-compiled-core", jobId: job.jobId, core }); assert.equal(mpeg2Slot.get().binding, core.binding);
  assert.equal(f.events.some(row => row.type === "mpeg2-compiled-core"), false);
  f.encoders[0].emit(handoff(job)); f.savers[0].emit({ type: "ready" }); assert.equal(f.savers[0].messages[0].mpeg2CompiledCore, undefined);
  f.savers[0].emit({ type: "complete", jobId: job.jobId, metrics: metrics() }); f.owner.terminate();
  const next = fixture({ staticCodeSlot: vpxSlot, mpeg2CodeSlot: mpeg2Slot }), second = start("mpeg-b", "mkv-to-mp4-mpeg2");
  next.encoders[0].emit({ type: "ready" }); next.owner.postMessage(second);
  assert.equal(next.encoders[0].messages[0].mpeg2CompiledCore.binding, core.binding);
  next.encoders[0].emit({ type: "error", jobId: second.jobId, metrics: metrics(), message: "terminal test" });
  const vpx = start("vpx-next", "mkv-vp8-to-mp4-mpeg4"); next.owner.postMessage(vpx); assert.equal(mpeg2Slot.get(), null);
  next.owner.terminate(); vpxSlot.dispose(); mpeg2Slot.dispose();
});

test("MPEG-2 caller/foreign/duplicate or payload-bearing cache messages fail closed", () => {
  const f = fixture(); f.encoders[0].emit({ type: "ready" });
  assert.throws(() => f.owner.postMessage({ ...start("bad", "mkv-to-mp4-mpeg2"), mpeg2CompiledCore: mpeg2Code() }), /coordinator/); f.owner.terminate();
  for (const mutate of [row => { row.jobId = "other"; }, row => { row.extra = new Uint8Array(4); }, row => { row.core.decoder = new WebAssembly.Memory({ initial: 1 }); }]) {
    const slot = createMpeg2CompiledCoreSlot(), f = fixture({ mpeg2CodeSlot: slot }), job = start("m1", "mkv-to-mp4-mpeg2");
    f.encoders[0].emit({ type: "ready" }); f.owner.postMessage(job); const row = { type: "mpeg2-compiled-core", jobId: job.jobId, core: mpeg2Code() }; mutate(row);
    f.encoders[0].emit(row); assert.equal(f.errors.length, 1); assert.equal(slot.get(), null); f.owner.terminate();
  }
  const duplicate = fixture(), job = start("dup", "mkv-to-mp4-mpeg2"); duplicate.encoders[0].emit({ type: "ready" }); duplicate.owner.postMessage(job);
  const row = { type: "mpeg2-compiled-core", jobId: job.jobId, core: mpeg2Code() }; duplicate.encoders[0].emit(row); duplicate.encoders[0].emit(row);
  assert.equal(duplicate.errors.length, 1); duplicate.owner.terminate();
});
test("only closed stage transfers, original codec worker is retired first, no source File or heaps enter saver", () => {
  const f = fixture(), request = start(); f.encoders[0].emit({ type: "ready" }); f.owner.postMessage(request);
  const value = handoff(request); value.handle = { attacker: true }; f.encoders[0].emit(value);
  assert.equal(f.encoders[0].terminated, true); assert.equal(f.savers.length, 1); assert.deepEqual(f.savers[0].messages, []);
  f.savers[0].emit({ type: "ready" }); const copy = f.savers[0].messages[0];
  assert.equal(copy.type, "copy-staged"); assert.equal(copy.handle, request.destination.handle);
  assert.equal(copy.file, undefined); assert.equal(copy.cancellationBuffer.byteLength, 4);
  assert.equal(f.events.some(row => row.type === "complete"), false); assert.equal(f.events.some(row => row.type === "staged-copy-handoff"), false);
  f.savers[0].emit({ type: "complete", jobId: request.jobId, metrics: metrics() });
  assert.equal(f.events.at(-1).type, "complete"); f.owner.terminate(); assert.equal(f.savers[0].terminated, true);
});

test("MPEG-2 encoder audit handoff contains only sanitized bounded native scalars, never hidden media or cross-profile claims", () => {
  const request = start("audit", "mkv-to-mp4-mpeg2"), row = handoff(request), now = performance.timeOrigin + performance.now();
  const settings = { width: 320, height: 180, frameRateNumerator: 15, frameRateDenominator: 1, bitRateBps: 1000000, qmin: 2, qmax: 12 };
  row.metrics.mpeg2EncoderSettings = settings;
  const job = { ...request, sourceBytes: 100 };
  const valid = validateStagedCopyHandoff(row, job, now);
  assert.deepEqual(valid.metrics.mpeg2EncoderSettings, settings); assert.notEqual(valid.metrics.mpeg2EncoderSettings, settings);
  for (const change of [v => { v.output = new File(["hidden"], "payload"); }, v => { v.width = 321; }, v => { v.height = 2162; },
    v => { v.frameRateDenominator = 0; }, v => { v.frameRateNumerator = 2147483648; }, v => { v.bitRateBps = 123456; },
    v => { v.qmin = 3; }, v => { v.qmax = new WebAssembly.Memory({ initial: 1 }); }, v => { v[Symbol("hidden")] = new Uint8Array(8); }]) {
    const value = { ...settings }; change(value);
    assert.throws(() => validateStagedCopyHandoff({ ...row, metrics: { ...row.metrics, mpeg2EncoderSettings: value } }, job, now), /Invalid completed-stage/);
  }
  for (const profile of ["mkv-to-mp4", "mkv-vp8-to-mp4-mpeg4"]) {
    const other = start("audit", profile), foreign = handoff(other); foreign.metrics.mpeg2EncoderSettings = settings;
    assert.throws(() => validateStagedCopyHandoff(foreign, { ...other, sourceBytes: 100 }, now), /Invalid completed-stage/);
  }
  for (const hidden of ["metrics", "wasmMemories"]) {
    const value = handoff(request); value.metrics.mpeg2EncoderSettings = settings;
    (hidden === "metrics" ? value.metrics : value.metrics.wasmMemories)[Symbol("payload")] = new File(["x"], "must-not-transfer");
    assert.throws(() => validateStagedCopyHandoff(value, job, now), /Invalid completed-stage/);
  }
});

test("one private static module survives codec retirement, never reaches saver/UI and is cleared on disposal", () => {
  const f = fixture(), first = start("vpx1", "mkv-vp8-to-mp4-mpeg4"), core = staticCode();
  f.encoders[0].emit({ type: "ready" }); f.owner.postMessage(first);
  f.encoders[0].emit({ type: "vpx-compiled-core", jobId: first.jobId, core });
  assert.equal(f.events.some(x => x.type === "vpx-compiled-core"), false);
  f.encoders[0].emit(handoff(first)); f.savers[0].emit({ type: "ready" });
  assert.equal(f.savers[0].messages[0].vpxCompiledCore, undefined);
  f.savers[0].emit({ type: "complete", jobId: first.jobId, metrics: metrics() });
  const second = start("vpx2", "mkv-vp9-to-mp4-mpeg4"); f.owner.postMessage(second); f.encoders[1].emit({ type: "ready" });
  const forwarded = f.encoders[1].messages[0]; assert.equal(forwarded.vpxCompiledCore.sha256, core.sha256);
  assert.ok(forwarded.vpxCompiledCore.module instanceof WebAssembly.Module);
  f.owner.terminate(); assert.equal(f.owner.vpxCompiledCore, null);
});

test("caller-owned, foreign, duplicated and payload-bearing static code handoffs fail closed", () => {
  for (const mutate of [v => { v.jobId = "foreign"; }, v => { v.file = new File(["x"], "not-code"); },
    v => { v.core = { ...v.core, output: new Uint8Array(1) }; }, v => { v.core.module = new WebAssembly.Memory({ initial: 1 }); }]) {
    const f = fixture(), job = start("vpx", "mkv-vp8-to-mp4-mpeg4"); f.encoders[0].emit({ type: "ready" }); f.owner.postMessage(job);
    const value = { type: "vpx-compiled-core", jobId: job.jobId, core: staticCode() }; mutate(value); f.encoders[0].emit(value);
    assert.equal(f.errors.length, 1); assert.equal(f.encoders[0].terminated, true); f.owner.terminate();
  }
  const f = fixture(), job = start("vpx", "mkv-vp8-to-mp4-mpeg4"); f.encoders[0].emit({ type: "ready" });
  assert.throws(() => f.owner.postMessage({ ...job, vpxCompiledCore: staticCode() }), /owned by the coordinator/);
  f.owner.postMessage(job); const value = { type: "vpx-compiled-core", jobId: job.jobId, core: staticCode() };
  f.encoders[0].emit(value); f.encoders[0].emit(value); assert.equal(f.errors.length, 1); f.owner.terminate();
});

test("app-owned static code survives complete coordinator replacement but not owner disposal", () => {
  const slot = createVpxCompiledCoreSlot(), first = fixture({ staticCodeSlot: slot }), job = start("vpx1", "mkv-vp8-to-mp4-mpeg4");
  first.encoders[0].emit({ type: "ready" }); first.owner.postMessage(job);
  first.encoders[0].emit({ type: "vpx-compiled-core", jobId: job.jobId, core: staticCode() }); first.owner.terminate();
  assert.ok(slot.get().module instanceof WebAssembly.Module);
  const second = fixture({ staticCodeSlot: slot }); second.encoders[0].emit({ type: "ready" });
  second.owner.postMessage(start("vpx2", "mkv-vp9-to-mp4-mpeg4"));
  assert.equal(second.encoders[0].messages[0].vpxCompiledCore.sha256, "a".repeat(64)); second.owner.terminate();
  slot.dispose(); assert.equal(slot.get(), null); assert.throws(() => slot.set(staticCode()), /disposed/);
});
test("handoff queue is one descriptor; cancellation during save startup is forwarded before normal work advances", () => {
  const f = fixture(), request = start(); f.encoders[0].emit({ type: "ready" }); f.owner.postMessage(request); f.encoders[0].emit(handoff(request));
  Atomics.store(new Int32Array(request.cancellationBuffer), 0, 1); f.owner.postMessage({ type: "cancel", jobId: request.jobId });
  assert.throws(() => f.owner.postMessage(start("other")), /Only one/);
  f.savers[0].emit({ type: "ready" }); assert.deepEqual(f.savers[0].messages.map(m => m.type), ["copy-staged", "cancel"]);
  assert.equal(Atomics.load(new Int32Array(f.savers[0].messages[0].cancellationBuffer), 0), 1); f.owner.terminate();
});
test("direct media batches retire the first codec, ignore stale output and preserve a cancellation during restart", () => {
  const f = fixture(), first = start("a", "mkv-to-mpeg-ts"), second = start("b", "mkv-to-mpeg-ts");
  first.destination = { mode: "handle", handle: { chosen: "a" } };
  second.destination = { mode: "handle", handle: { chosen: "b" } };
  const old = f.encoders[0];
  old.emit({ type: "ready" });
  f.owner.postMessage(first);
  assert.throws(() => f.owner.retireCompletedItem(), /active/);
  const stale = old.onmessage;
  old.emit({ type: "complete", jobId: "a", metrics: metrics() });
  f.owner.retireCompletedItem();
  assert.ok(old.terminated);
  assert.equal(f.encoders.length, 1);
  f.owner.postMessage(second);
  stale({ data: { type: "complete", jobId: "b", metrics: metrics() } });
  assert.throws(() => f.owner.retireCompletedItem(), /active/);
  f.owner.postMessage({ type: "cancel", jobId: "b" });
  assert.deepEqual(f.encoders[1].messages, []);
  f.encoders[1].emit({ type: "ready" });
  assert.deepEqual(f.encoders[1].messages.map(m => [m.type, m.jobId]), [["start", "b"], ["cancel", "b"]]);
  assert.equal(f.events.filter(e => e.type === "complete").length, 1);
  f.owner.terminate();
});

test("batch next input gets a fresh codec worker after save completion, with a cloned bounded startup message", () => {
  const f = fixture(), first = start(); f.encoders[0].emit({ type: "ready" }); f.owner.postMessage(first); f.encoders[0].emit(handoff(first)); f.savers[0].emit({ type: "ready" });
  f.savers[0].emit({ type: "complete", jobId: first.jobId, metrics: metrics() });
  const second = start("job-2"); f.owner.postMessage(second); second.destination.stagingName = "changed-after-post";
  assert.equal(f.savers[0].terminated, true); assert.equal(f.encoders.length, 2); assert.equal(f.encoders[1].messages.length, 0);
  f.encoders[1].emit({ type: "ready" }); assert.equal(f.encoders[1].messages[0].destination.stagingName, "within-stage-mkv-to-mp4-job-2"); f.owner.terminate();
});
test("late messages from retired codec worker cannot prematurely finish or mutate current save", () => {
  const f = fixture(), request = start(); f.encoders[0].emit({ type: "ready" }); f.owner.postMessage(request);
  const stale = f.encoders[0].onmessage; f.encoders[0].emit(handoff(request));
  stale(new MessageEvent("message", { data: { type: "complete", jobId: request.jobId, metrics: metrics() } }));
  assert.equal(f.events.some(row => row.type === "complete"), false); assert.equal(f.errors.length, 0); f.owner.terminate();
});
test("unclosed, mismatched, traversal, queued-byte or hidden-payload handoffs are rejected before a saver opens", () => {
  for (const mutate of [v => { v.stageClosed = false; }, v => { v.jobId = "other"; }, v => { v.profileId = "other"; },
    v => { v.stagingName = "../test.mkv"; }, v => { v.metrics.queuedBytes = 1; }, v => { v.metrics.scratchBytes = 0; },
    v => { v.metrics.extra = new Uint8Array(8); }, v => { v.metrics.elapsedMs = NaN; }]) {
    const f = fixture(), request = start(); f.encoders[0].emit({ type: "ready" }); f.owner.postMessage(request);
    const changed = handoff(request); mutate(changed); f.encoders[0].emit(changed);
    assert.equal(f.savers.length, 0); assert.equal(f.errors.length, 1); assert.equal(f.encoders[0].terminated, true); f.owner.terminate();
  }
});
test("save startup failure is surfaced and all active worker/queued references are released", () => {
  const f = fixture({ failSaveFactory: true }), request = start(); f.encoders[0].emit({ type: "ready" }); f.owner.postMessage(request); f.encoders[0].emit(handoff(request));
  assert.deepEqual(f.errors, ["Save startup failure"]); assert.equal(f.events.some(row => row.type === "complete"), false); f.owner.terminate(); f.owner.terminate();
  assert.throws(() => f.owner.postMessage(start()), /closed/);
});
test("non-staged routes pass through unchanged and a malformed pending start does not reserve the lifecycle", () => {
  const f = fixture(), bad = start(); bad.destination.handle.uncloneable = () => {};
  assert.throws(() => f.owner.postMessage(bad), { name: "DataCloneError" });
  const request = start(); request.destination = { mode: "opfs-test", name: "owned-output" };
  f.owner.postMessage(request); f.encoders[0].emit({ type: "ready" }); assert.equal(f.encoders[0].messages.length, 1);
  f.encoders[0].emit({ type: "complete", jobId: request.jobId, metrics: metrics() }); assert.equal(f.savers.length, 0); f.owner.terminate();
});
test("handoff validation preserves exact selected handle and rejects invalid cancellation backing", () => {
  const request = start(), job = { ...request, sourceBytes: request.file.size };
  assert.equal(validateStagedCopyHandoff(handoff(request), job, performance.timeOrigin + performance.now()).handle, request.destination.handle);
  assert.throws(() => validateStagedCopyHandoff(handoff(request), { ...job, cancellationBuffer: new SharedArrayBuffer(8) }, performance.timeOrigin + performance.now()));
});

test("MPEG-2 owns the exact closed stage and retires the encoder before save; cross-profile and cross-job handoffs fail", () => {
  for (const terminal of ["complete", "cancelled", "error"]) {
    const f = fixture(), request = start("mpeg-job", "mkv-to-mp4-mpeg2");
    f.encoders[0].emit({ type: "ready" }); f.owner.postMessage(request); f.encoders[0].emit(handoff(request));
    assert.equal(f.encoders[0].terminated, true); f.savers[0].emit({ type: "ready" });
    assert.equal(f.savers[0].messages[0].profileId, request.profileId);
    assert.equal(f.savers[0].messages[0].file, undefined);
    f.savers[0].emit({ type: terminal, jobId: request.jobId, metrics: metrics() });
    assert.equal(f.events.at(-1).type, terminal); f.owner.terminate();
  }
  for (const change of [v => { v.profileId = "mkv-to-mp4"; }, v => { v.stagingName += "-other"; },
    v => { v.jobId = "other"; }, v => { v.stageClosed = false; }]) {
    const f = fixture(), request = start("mpeg-job", "mkv-to-mp4-mpeg2");
    f.encoders[0].emit({ type: "ready" }); f.owner.postMessage(request);
    const value = handoff(request); change(value); f.encoders[0].emit(value);
    assert.equal(f.savers.length, 0); assert.equal(f.errors.length, 1); f.owner.terminate();
  }
});

test("both private VPX profiles retain exact stage ownership and retire codec before a Wasm-free saver", () => {
  for (const profileId of ["mkv-vp8-to-mp4-mpeg4", "mkv-vp9-to-mp4-mpeg4"]) {
    const f = fixture(), request = start("vpx-job", profileId);
    f.encoders[0].emit({ type: "ready" }); f.owner.postMessage(request); f.encoders[0].emit(handoff(request));
    assert.equal(f.encoders[0].terminated, true); assert.equal(f.savers.length, 1);
    f.savers[0].emit({ type: "ready" }); assert.equal(f.savers[0].messages[0].profileId, profileId);
    assert.equal(f.savers[0].messages[0].file, undefined); f.owner.terminate();
  }
});
