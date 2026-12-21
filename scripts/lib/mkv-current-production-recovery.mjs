import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { assertSameMkvNativeBuild } from "./mkv-protected-repeat-contract.mjs";
import { productionDirectSmallReference, readProductionDirectSmallReference } from "./mkv-production-direct-small-reference.mjs";
import { assertTimedTextBrowserPinsEqual } from "./timed-text-browser-pins.mjs";

export const preWorkerMkvProductionRecovery = Object.freeze({
  file: "evidence/2026-11-22T08-27-44-808Z-mkv-hevc-header-core-production-static-small.json",
  sha256: "704a5869f93e7c9b0bcb87f022a918389037c8a3e39746f86b5054eefef424b0",
});
export const currentMkvProductionRecovery = Object.freeze({
  file: "evidence/2026-12-08T00-03-25-859Z-mkv-hevc-header-core-production-static-small.json",
  sha256: "458dc7ccda23fb05bcec6f5387f6f21cfd2bcedf7c4f9664cfe331acec083e20",
});
export const currentEdgeMkvProductionRecovery = Object.freeze({
  file: "evidence/2026-12-10T06-11-01-454Z-mkv-hevc-header-core-production-static-small.json",
  sha256: "26ebc694e8e6af4f104fb2bdf9904beb0914466207902bc1f46c96185e7677e5",
});
export const currentBraveMkvProductionRecovery = Object.freeze({
  file: "evidence/2026-12-10T21-17-05-337Z-mkv-hevc-header-core-production-static-small.json",
  sha256: "f60bc776876ab98825a1f6da114b07d37357cb7e1aa4d51a94fc1d38128be5f0",
});

const hashPattern = /^[a-f0-9]{64}$/;
function readServedMkvProductionRecovery(bytes, currentTools, currentSourcePins, reference) {
  assert.equal(createHash("sha256").update(bytes).digest("hex"), reference.sha256);
  const r = JSON.parse(bytes), [a] = r.arms;
  assert.equal(r.arms.length, 1);
  assert.equal(r.status, "passed-production-static-small-not-public-or-scale-acceptance");
  for (const key of ["headed", "browserServicesDisabled", "productionFilesReplaced", "nativeConversionUsed", "publicAcceptance"])
    assert.equal(r[key], false);
  assert.equal(r.peakLimitMiB, 250); assert.equal(r.cleanupLimitMiB, 96);
  assertSameMkvNativeBuild(r.candidateBuild, currentTools);
  const files = ["app/converter/ConverterApp.tsx", "lib/opfs-activity.ts", "lib/mkv-corrected-direct-qualification.ts",
    "workers/conversion.worker.ts", "workers/media-remux.ts", "workers/mkv-corrected-direct-output.ts", "workers/random-access-destination.ts"];
  const needsInspector = reference !== preWorkerMkvProductionRecovery;
  if (needsInspector) files.push("lib/media-source-inspection.ts", "lib/media-source-inspection-client.ts", "workers/media-source-inspection.worker.ts");
  for (const file of files) {
    assert.match(currentSourcePins[file] ?? "", hashPattern);
    assert.equal(currentSourcePins[file], r.sourcePins[file], `Small browser evidence does not cover changed production source: ${file}`);
  }
  const page = a.productionPageBinding;
  assert.equal(page.securityHeadersVerified, true); assert.ok(page.browserResponses > 0);
  assert.match(page.relative, /^assets\/ConverterApp-[\w-]+\.js$/);
  assert.match(page.sha256, hashPattern);
  assert.ok(Number.isSafeInteger(page.bytes) && page.bytes > 0 && page.bytes <= 1048576);
  assert.equal(a.workerResponses, 0); assert.equal(a.releaseWorker.overrides, false);
  assert.equal(a.productionWorkerBinding.browserWorkerResponseOverridden, false);
  assert.match(a.releaseWorker.sha256, hashPattern);
  assert.equal(a.productionWorkerBinding.sha256, a.releaseWorker.sha256);
  assert.equal(a.productionWorkerBinding.applicationSourcesPatched, false);
  assert.equal(r.staticDelivery.responseBodiesOverridden, false);
  assert.equal(a.staticPackage.browserResponseBodiesOverridden, 0);
  assert.deepEqual(a.engineResponses, { module: 5, wasm: 5 });
  assert.deepEqual(a.engineResponses, a.directEngineRequests);
  assert.deepEqual(a.cases.map(c => c.state), ["complete", "cancelled", "complete", "error", "complete"]);
  const completed = a.cases.filter(c => c.state === "complete");
  for (const c of completed) assert.ok(c.validation.candidateGate.passed && c.validation.outputSha256 === completed[0].validation.outputSha256);
  assert.ok(a.cases[1].cancellationBefore.outputBytes >= 65536);
  assert.match(a.cases[3].error, /destination rejected a bounded write/);
  assert.ok(a.memory.validSamples > 0 && a.memory.incrementalPrivateMiB <= 250 && Number.isFinite(a.memory.cleanupAboveIdleMiB) && a.memory.cleanupAboveIdleMiB <= 96);
  assert.deepEqual(a.forbiddenRequests, []);
  assert.deepEqual(r.originalAfter, r.originalBefore);
  assert.ok(a.ownedRuntimeRemoved && a.serverCleanup.ownedRootAbsent && r.fixtureRuntimeRemoved && a.cases.every(c => c.outputRemoved));
  let inspector;
  if (needsInspector) {
    const { asset, sha256, created, closed } = a.mediaInspection;
    assert.match(asset, /^\/assets\/media-source-inspection\.worker-[\w-]+\.js$/);
    assert.match(sha256, hashPattern);
    assert.equal(created, a.cases.length); assert.equal(closed, created);
    assert.ok(a.cases.every(c => c.mediaInspectionRendered));
    inspector = { asset, sha256 };
  }
  return { ...reference, workerSha256: a.releaseWorker.sha256,
    page: { relative: page.relative, sha256: page.sha256, bytes: page.bytes },
    ...(inspector ? { inspector } : {}),
    sameProductionSourcesAndNativeCore: true, sameStaticCoreAndWorker: true,
    recoveryScope: "small real served-code handles, positive-payload cancellation and injected write rejection; not full-original adverse cases" };
}

export function readCurrentMkvProductionRecovery(bytes, currentTools, currentSourcePins) {
  return readServedMkvProductionRecovery(bytes, currentTools, currentSourcePins, currentMkvProductionRecovery);
}

export function assertPipelineProgress(arm, pins) {
  const sheet = Object.keys(pins).filter(file => /^dist\/client\/assets\/[\w-]+\.css$/.test(file));
  assert.equal(sheet.length, 1);
  assert.match(pins[sheet[0]], hashPattern);
  assert.match(pins["app/globals.css"], hashPattern);
  assert.deepEqual(arm.progressDisplay, {
    sheet: sheet[0].slice("dist/client".length), percent: "100", fill: "scaleX(1)",
    transition: "transform", fullWidth: true, isolation: ["inline-size", "layout"],
  });
}

const pipelineReference = /^evidence\/\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-mkv-(pipeline|transfer)-small\.json$/;

export function assertTransferredWriter(arm, expected, snapshot = false) {
  const writer = arm.fileWorker;
  assert.match(writer.asset, /^\/assets\/mkv-transfer\.worker-[\w-]+\.js$/);
  assert.match(writer.sha256, hashPattern);
  if (expected) assert.deepEqual(writer, expected);
  assert.ok(Number.isSafeInteger(writer.bytes) && writer.bytes > 0 && writer.bytes <= 1048576);
  const binding = arm.fileWorkerBinding;
  assert.equal(binding.sha256, writer.sha256);
  assert.equal(binding.bytes, writer.bytes);
  assert.equal(binding.browserWorkerResponseOverridden, false);
  assert.equal(binding.applicationSourcesPatched, false);
  assert.equal(binding.status, "verified-exact-built-production-worker-served-with-security-headers");
  assert.deepEqual(arm.fileWorkerEvents, { created: arm.cases.length, closed: arm.cases.length });
  for (const job of arm.cases) {
    if (snapshot) {
      assert.equal(job.destination.workerSnapshot, true);
      assert.equal(job.destination.slotTransfer, undefined);
    } else assert.equal(job.destination.slotTransfer, true);
    assert.equal(job.metrics.activeWorkerCount, 2);
    const t = job.metrics.mkvOutputTransfer;
    assert.ok(Number.isSafeInteger(t.pipeline.submitted) && t.pipeline.submitted > 0);
    assert.deepEqual(t.slotWorker, { slotBytes: 1048576, sent: t.pipeline.submitted, returned: t.pipeline.submitted, stopped: true });
    if (snapshot) assertSnapshotMetrics(job.metrics);
    else assert.equal(t.snapshot, undefined);
  }
}

export function assertSnapshotMetrics(m) {
  const t = m.mkvOutputTransfer, p = t.pipeline;
  assert.deepEqual(t.snapshot, { heapBindings: 1, slotAllocations: 1, acknowledged: p.submitted });
  assert.deepEqual([t.strategy, t.borrowedBytes, t.slotWorker.sent, t.slotWorker.returned],
    ["copy", 0, p.submitted, p.submitted]);
  assert.ok(t.slotWorker.stopped && p.submitted > 0);
  assert.equal(m.sharedArrayBufferBytes, m.peakWasmMemoryBytes + 4);
  assert.equal(m.peakWasmMemoryBytes, 24 * 1048576);
  assert.deepEqual([m.pendingOperations, m.queuedBytes, m.peakPendingOperations], [0,0,1]);
  assert.ok(m.peakQueuedBytes > 0 && m.peakQueuedBytes <= 1048576);
}

export const snapshotRecovery = Object.freeze({
  file: "evidence/2026-12-21T03-27-12-629Z-mkv-snapshot-small.json",
  sha256: "ab2827e7620cb2d264cde5f23b386fa7a2b5e653200dd23314a6e6583265aa80",
});

export async function snapshotSourcePins(report, hashSource) {
  const pins = {};
  for (const key of Object.keys(report.sourcePins)) {
    if (!/^(workers|lib|app)\//.test(key)) continue;
    assert.match(key, /^(workers|lib|app)\/(?:[\w-]+\/)*[\w-]+(?:\.worker)?\.(?:ts|tsx|css)$/);
    pins[key] = await hashSource(key);
    assert.equal(pins[key], report.sourcePins[key], key);
  }
  return pins;
}

export function readSnapshotRecovery(bytes, tools, pins) {
  const proof = readServedMkvProductionRecovery(bytes, tools, pins, snapshotRecovery);
  const report = JSON.parse(bytes), [arm] = report.arms;
  for (const file of ["workers/mkv-output-pipeline.ts", "workers/mkv-transfer.worker.ts", "lib/conversion-protocol.ts"]) {
    assert.match(pins[file] ?? "", hashPattern);
    assert.equal(report.sourcePins[file], pins[file], file);
  }
  assertTransferredWriter(arm, undefined, true);
  assert.equal(arm.memory.unavailableSamples, 0);
  assert.equal(arm.browserCleanup.status, "owned-observed-pids-absent");
  assert.ok(!report.failures.length && !arm.failures.length);
  for (const job of arm.cases) {
    const t = job.metrics.mkvOutputTransfer;
    assert.ok(job.destination.realFileHandle && job.destination.pipeline && !job.destination.hasStagingName);
    if (job.state === "error") {
      assert.equal(t.pipeline.completed, 0);
      assert.equal(job.metrics.outputBytes, 0);
    } else {
      assert.ok(t.pipeline.readsDuringWrite > 0);
      assert.equal(t.pipeline.completed, t.pipeline.submitted);
      assert.equal(t.pipeline.completedBytes, t.copiedBytes);
      if (job.state === "complete") assert.equal(job.validation.outputSha256, report.currentCoreLoopReference.outputSha256);
    }
  }
  return proof;
}

export function readPipelineMkvRecovery(bytes, currentTools, currentSourcePins, reference, installedChrome) {
  assert.match(reference.file, pipelineReference);
  const transferred = reference.file.endsWith("-mkv-transfer-small.json");
  const proof = readServedMkvProductionRecovery(bytes, currentTools, currentSourcePins, reference);
  const report = JSON.parse(bytes), [arm] = report.arms;
  assertTimedTextBrowserPinsEqual("chrome", installedChrome, arm.browser);
  assert.equal(arm.schedule, "pipeline");
  assert.equal(arm.status, "passed-loop-source-fidelity-control");
  assert.deepEqual(arm.failures, []);
  assert.deepEqual(report.failures, []);
  if (transferred) {
    for (const name of ["workers/mkv-transfer.worker.ts", "scripts/lib/production-worker-binding.mjs"]) {
      assert.match(currentSourcePins[name] ?? "", hashPattern);
      assert.equal(currentSourcePins[name], report.sourcePins[name], name);
    }
    assertTransferredWriter(arm);
    if ("workers/mkv-minimum-read.ts" in currentSourcePins || "workers/mkv-minimum-read.ts" in report.sourcePins) {
      assert.match(currentSourcePins["workers/mkv-minimum-read.ts"] ?? "", hashPattern);
      assert.equal(currentSourcePins["workers/mkv-minimum-read.ts"], report.sourcePins["workers/mkv-minimum-read.ts"]);
      assert.equal(arm.memory.unavailableSamples, 0);
      assert.equal(arm.observer.intervalMs, 50);
      for (const c of arm.cases) {
        const { minimumReads: reads, packing } = c.metrics.mkvOutputTransfer;
        assert.ok(reads.calls > 0 && reads.bytes === c.metrics.mediaReadBytes && reads.maxBytes <= 262144);
        assert.deepEqual([reads.allocations, reads.short], [1, 0]);
        assert.ok(packing.callbacks > 0);
      }
    }
  } else {
    assert.ok(arm.cases.every(job => !job.destination.slotTransfer && !job.metrics.mkvOutputTransfer.slotWorker));
  }
  // Historical receipts predate the progress change. A new build must never
  // inherit an earlier recovery by matching just the converter JS and worker.
  if ("app/globals.css" in currentSourcePins || "app/globals.css" in report.sourcePins) {
    assertPipelineProgress(arm, report.sourcePins);
    assertPipelineProgress(arm, currentSourcePins);
    for (const file of ["app/globals.css", "dist/client" + arm.progressDisplay.sheet])
      assert.equal(currentSourcePins[file], report.sourcePins[file], file);
    assert.match(currentSourcePins["scripts/lib/mkv-pipeline-original.mjs"] ?? "", hashPattern);
    assert.equal(currentSourcePins["scripts/lib/mkv-pipeline-original.mjs"], report.sourcePins["scripts/lib/mkv-pipeline-original.mjs"]);
  }
  for (const file of ["workers/mkv-output-pipeline.ts", "lib/conversion-protocol.ts",
    "scripts/lib/mkv-current-production-recovery.mjs", "scripts/qualify-mkv-direct-reuse.mjs"]) {
    assert.match(currentSourcePins[file] ?? "", hashPattern);
    assert.equal(currentSourcePins[file], report.sourcePins[file], file);
  }
  for (const job of arm.cases) {
    const transfer = job.metrics.mkvOutputTransfer, pipeline = transfer.pipeline;
    assert.equal(job.destination.pipeline, true);
    assert.equal(transfer.strategy, "copy");
    assert.equal(transfer.borrowedBytes, 0);
    assert.equal(job.metrics.pendingOperations, 0);
    assert.equal(job.metrics.queuedBytes, 0);
    assert.equal(job.metrics.peakPendingOperations, 1);
    assert.ok(job.metrics.peakQueuedBytes <= 1048576);
    if (job.state === "complete") {
      assert.ok(pipeline.readsDuringWrite > 0 && pipeline.submitted > 1);
      assert.equal(pipeline.completed, pipeline.submitted);
      assert.equal(pipeline.completedBytes, transfer.copiedBytes);
    } else if (job.state === "error") {
      assert.equal(pipeline.completed, 0);
      assert.equal(job.metrics.outputBytes, 0);
    }
  }
  return { ...proof, browserPin: arm.browser, pipelineChecked: true, ...(transferred ? { fileWorker: arm.fileWorker } : {}) };
}

function readAlternativeMkvRecovery(bytes, currentTools, currentSourcePins, installed, browserId, reference) {
  const proof = readServedMkvProductionRecovery(bytes, currentTools, currentSourcePins, reference);
  const report = JSON.parse(bytes), [arm] = report.arms;
  assert.equal(report.browserId, browserId);
  assertTimedTextBrowserPinsEqual(browserId, installed, arm.browser);
  const cleanup = arm.browserCleanup;
  assert.equal(cleanup.status, "owned-observed-pids-absent");
  assert.equal(cleanup.rootKillAttempted, false);
  assert.equal(cleanup.gracefulClose.rootIdentityMatched, true);
  assert.equal(cleanup.gracefulClose.requestAttempted, true);
  assert.equal(cleanup.gracefulClose.allObservedPidsAbsent, true);
  assert.deepEqual(cleanup.observations.at(-1).current, []);
  return { ...proof, browserId, browserPin: arm.browser };
}

export function readCurrentEdgeMkvProductionRecovery(bytes, currentTools, currentSourcePins, installedEdge) {
  return { ...readAlternativeMkvRecovery(bytes, currentTools, currentSourcePins, installedEdge, "edge", currentEdgeMkvProductionRecovery), cleanSmallEdgeRecoveryVerified: true };
}

export function readCurrentBraveMkvProductionRecovery(bytes, currentTools, currentSourcePins, installedBrave) {
  return { ...readAlternativeMkvRecovery(bytes, currentTools, currentSourcePins, installedBrave, "brave", currentBraveMkvProductionRecovery), cleanSmallBraveRecoveryVerified: true };
}

/** Both early build-file binding and the live HTTP binding use this identity. */
export function assertMkvRecoveryPage(binding, recovery) {
  for (const key of ["relative", "bytes", "sha256"]) {
    assert.equal(binding?.[key], recovery.page[key], `Converter page bundle does not match small recovery: ${key}`);
  }
}

/** Historical reports may resolve only explicitly named, hash-pinned receipts. */
export async function replayMkvProductionRecovery(report, read) {
  const { file } = report.productionDirectRecoveryReference;
  if (pipelineReference.test(file)) {
    const { sha256, browserPin } = report.productionDirectRecoveryReference;
    for (const arm of report.arms) {
      assert.equal(arm.schedule, "pipeline");
      assertTimedTextBrowserPinsEqual("chrome", browserPin, arm.browser);
      if (arm.progressDisplay || arm.status !== "failed-not-acceptance") assertPipelineProgress(arm, report.sourcePins);
    }
    return readPipelineMkvRecovery(await read(file), report.candidateBuild, report.sourcePins, { file, sha256 }, browserPin);
  }
  if (file === currentEdgeMkvProductionRecovery.file) {
    assert.equal(report.browserId, "edge", "An Edge recovery cannot certify a different Chromium distribution");
    const priorPin = report.productionDirectRecoveryReference.browserPin;
    for (const arm of report.arms) if (arm.browser) assertTimedTextBrowserPinsEqual("edge", priorPin, arm.browser);
    return readCurrentEdgeMkvProductionRecovery(await read(file), report.candidateBuild, report.sourcePins, priorPin);
  }
  if (file === currentBraveMkvProductionRecovery.file) {
    assert.equal(report.browserId, "brave", "A Brave recovery cannot certify a different Chromium distribution");
    const priorPin = report.productionDirectRecoveryReference.browserPin;
    for (const arm of report.arms) if (arm.browser) assertTimedTextBrowserPinsEqual("brave", priorPin, arm.browser);
    return readCurrentBraveMkvProductionRecovery(await read(file), report.candidateBuild, report.sourcePins, priorPin);
  }
  if (file === currentMkvProductionRecovery.file) {
    return readCurrentMkvProductionRecovery(await read(file), report.candidateBuild, report.sourcePins);
  }
  if (file === preWorkerMkvProductionRecovery.file) {
    return readServedMkvProductionRecovery(await read(file), report.candidateBuild, report.sourcePins, preWorkerMkvProductionRecovery);
  }
  assert.equal(file, productionDirectSmallReference.file, "Unrecognized recovery receipt");
  return readProductionDirectSmallReference(await read(file), report.candidateBuild, report.sourcePins);
}
