import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
import { runInNewContext } from "node:vm";
import { STAGED_SAVE_COPY_CHUNK_BYTES } from "../lib/resource-limits.ts";

const projectRoot = path.resolve(import.meta.dirname, "..");
const workersRoot = path.join(projectRoot, "workers");
const workerFiles = readdirSync(workersRoot)
  .filter((name) => name.endsWith(".ts") || name.endsWith(".mjs"))
  .sort();

const source = (relativePath) =>
  readFileSync(path.join(projectRoot, relativePath), "utf8");

function parseWorker(name) {
  const text = source(path.join("workers", name));
  return {
    text,
    tree: ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true),
  };
}

function declarationNames(declaration) {
  if (ts.isIdentifier(declaration.name)) return [declaration.name.text];
  return declaration.name.elements.flatMap((element) =>
    ts.isOmittedExpression(element) ? [] : declarationNames(element),
  );
}

function topLevelMutableNames(tree) {
  const names = [];
  for (const statement of tree.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    if (statement.declarationList.flags & ts.NodeFlags.Const) continue;
    for (const declaration of statement.declarationList.declarations) {
      names.push(...declarationNames(declaration));
    }
  }
  return names.sort();
}

function isContainerInitializer(initializer) {
  if (!initializer) return false;
  if (ts.isArrayLiteralExpression(initializer)) return true;
  if (!ts.isNewExpression(initializer)) return false;
  const name = initializer.expression.getText();
  return ["Array", "Map", "Set", "WeakMap", "WeakSet", "Uint8Array", "ArrayBuffer"].includes(name);
}

function topLevelConstContainers(tree) {
  const names = [];
  for (const statement of tree.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    if (!(statement.declarationList.flags & ts.NodeFlags.Const)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (isContainerInitializer(declaration.initializer)) {
        names.push(...declarationNames(declaration));
      }
    }
  }
  return names;
}

test("every worker module has an explicit cross-job retained-state contract", () => {
  // Include the private JS factories too. The AVC factory and clock have
  // no module-level job state or persistent message loops.
  assert.deepEqual(workerFiles, [
    "apng-conversion.ts", "archive-conversion.ts", "archive-to-sevenzip-conversion.ts",
    "avc-encoder-clock.ts", "avif-conversion.ts", "avif-encoding.ts", "bmp-decoding.ts", "bzip2-compression.ts",
    "compressed-tar-conversion.ts", "compressed-tar-transcode.ts", "conversion.worker.ts", "delimited-record-parser.ts",
    "direct-file-writer.worker.ts", "direct-writer-protocol.ts", "document-conversion.ts",
    "docx-colors.ts", "docx-conversion.ts", "docx-html-conversion.ts", "docx-hyperlinks.ts", "docx-numbering.ts", "docx-outline.ts", "docx-table-style.ts", "epub-conversion.ts", "gif-conversion.ts", "hevc-elementary-output.ts", "iso-timed-text-webvtt.ts",
    "json-array-records.ts", "json-reframing.ts", "json-table-projection.ts", "jxl-conversion.ts",
    "jxl-encoding.ts", "jxl-source-inspection-worker.ts", "media-remux.ts", "media-source-inspection.worker.ts", "mkv-ahead-input.ts", "mkv-block-input.ts", "mkv-corrected-direct-output.ts",
    "mkv-feed.worker.ts", "mkv-input-feed.ts", "mkv-input-reader-lifecycle.ts", "mkv-minimum-read.ts",
    "mkv-output-pipeline.ts", "mkv-subrip.ts", "mkv-transfer.worker.ts", "mkv-windowed-input.ts", "mpeg2-core-loader.ts",
    "mpeg2-split-runtime.ts", "odf-conversion.ts", "pptx-conversion.ts", "pptx-namespace-candidate.ts",
    "random-access-destination.ts",
    "rgba-png-stream.ts", "sevenzip-conversion.ts", "staged-save-runtime.ts", "staged-save.worker.ts",
    "tar-stream-validator.ts", "tiff-conversion.ts", "vpx-core-loader.ts", "wasm-metrics.ts", "wasm-stream-io.ts",
    "webcodecs-avc-bridge.mjs", "webcodecs-vp9-bridge.mjs", "webcodecs-vp9-core.ts", "webcodecs-vp9-isolated.ts",
    "webcodecs-vp9-isolated.worker.ts", "webcodecs-vp9-optional.ts", "webcodecs-vp9-qualification.worker.ts",
    "webcodecs-vp9-worker-protocol.ts", "webp-animation.ts", "xlsx-conversion.ts", "xml-conversion.ts",
    "xz-compression.ts", "zip-compressed-tar-conversion.ts",
  ], "audit inventory must be updated for worker additions or removals");
  assert.ok(workerFiles.includes("rgba-png-stream.ts"));
  for (const file of workerFiles) {
    assert.doesNotMatch(source(path.join("workers", file)), /["']\.\/pptx-namespace-candidate(?:\.ts)?["']/,
      "The PPTX candidate must remain outside the worker import graph");
  }
  // The private encoder adds no message loop, module-scoped job state or public route.
  assert.doesNotMatch(source("workers/conversion.worker.ts"), /from ["']\.\/rgba-png-stream["']/);
  assert.doesNotMatch(source("workers/conversion.worker.ts"), /from ["']\.\/mkv-(?:ahead|windowed)-input["']/);
  assert.ok(workerFiles.includes("vpx-core-loader.ts"));
  assert.ok(workerFiles.includes("mpeg2-split-runtime.ts"));
  assert.ok(workerFiles.includes("mpeg2-core-loader.ts"));
  for (const name of ["webcodecs-avc-bridge.mjs", "avc-encoder-clock.ts"]) {
    assert.doesNotMatch(source("workers/" + name), /onmessage|postMessage|addEventListener\(["']message/);
    assert.doesNotMatch(source("workers/conversion.worker.ts"), /webcodecs-avc-bridge|avc-encoder-clock/);
  }
  const expectedMutable = new Map([
    ["mkv-feed.worker.ts", ["started"]],
    ["staged-save.worker.ts", ["active", "cancelled"]],
    ["webcodecs-vp9-isolated.worker.ts", ["running"]],
    ["webcodecs-vp9-qualification.worker.ts", ["pendingCheckpoint", "running"]],
    [
      "conversion.worker.ts",
      [
        "activeJobId",
        "cancellationSignal",
        "cancelled",
        "lastCancellationYieldBytes",
        "lastProgressAt",
        "resvgInitialization",
      ],
    ],
    [
      "direct-file-writer.worker.ts",
      [
        "busy",
        "control",
        "errorBytes",
        "faultInjected",
        "ownedPayload",
        "payload",
        "position",
        "streamWriter",
        "testFault",
      ],
    ],
  ]);

  for (const name of workerFiles) {
    const { tree } = parseWorker(name);
    assert.deepEqual(
      topLevelMutableNames(tree),
      expectedMutable.get(name) ?? [],
      `${name}: unexpected module-scoped mutable state can retain job data across conversions`,
    );
  }
});

test("module-scoped worker containers are immutable after initialization", () => {
  const mutators = new Set([
    "add",
    "clear",
    "copyWithin",
    "delete",
    "fill",
    "pop",
    "push",
    "reverse",
    "set",
    "shift",
    "sort",
    "splice",
    "unshift",
  ]);

  for (const name of workerFiles) {
    const { tree } = parseWorker(name);
    const containers = new Set(topLevelConstContainers(tree));
    const visit = (node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        ts.isIdentifier(node.expression.expression) &&
        containers.has(node.expression.expression.text) &&
        mutators.has(node.expression.name.text)
      ) {
        assert.fail(
          `${name}: module-scoped ${node.expression.expression.text} is mutated with ${node.expression.name.text}()`,
        );
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }
});

test("the only message-loop entrypoints have bounded responses and terminal cleanup", () => {
  const entrypoints = workerFiles.filter((name) =>
    name.endsWith(".worker.ts") || parseWorker(name).text.includes("DedicatedWorkerGlobalScope"),
  );
  assert.deepEqual(entrypoints, [
    "conversion.worker.ts",
    "direct-file-writer.worker.ts",
    "jxl-source-inspection-worker.ts",
    "media-source-inspection.worker.ts",
    "mkv-feed.worker.ts",
    "mkv-transfer.worker.ts",
    "staged-save.worker.ts",
    "webcodecs-vp9-isolated.worker.ts",
    "webcodecs-vp9-qualification.worker.ts",
  ]);

  const conversionWorker = source("workers/conversion.worker.ts");
  const feed = source("workers/mkv-feed.worker.ts");
  assert.match(feed, /if \(started\) throw .*;\s*started = true;/);
  assert.match(feed, /const capacity = 262144, slots = 4;/);
  assert.match(feed, /if \(!available.length\) await new Promise/);
  assert.match(feed, /finally\s*\{\s*await releaseMkvInputReader\(reader,/);
  assert.match(feed, /scope\.postMessage\(\{ complete: true,.*released: true \}\);\s*scope\.close\(\)/);
  assert.match(feed, /failure: String\(error\)\.slice\(0, 256\).*;\s*scope\.close\(\)/);
  const consumer = source("workers/mkv-input-feed.ts");
  assert.match(consumer,/queue\.length >= 4/);
  assert.match(consumer,/reader\.terminate\(\);\s*queue\.length = 0;/);
  assert.doesNotMatch(conversionWorker,/mkv-feed\.worker|mkv-input-feed/);
  assert.match(conversionWorker, /phase:\s*message\.phase\.slice\(0, MAX_PROGRESS_PHASE_CHARS\)/);
  assert.match(conversionWorker, /message:\s*message\.message\.slice\(0, MAX_WORKER_RESPONSE_TEXT_CHARS\)/);
  assert.match(conversionWorker, /now - lastProgressAt < MIN_PROGRESS_INTERVAL_MS/);
  assert.match(conversionWorker, /finally\s*{\s*activeJobId = null;\s*cancelled = false;\s*cancellationSignal = null;/s);
  assert.match(conversionWorker, /Atomics\.load\(cancellationSignal, 0\)/);
  assert.match(source("app/converter/ConverterApp.tsx"), /Atomics\.store\(signal, 0, 1\)/);
  assert.match(
    conversionWorker,
    /await destination\?\.writable\.abort\(error\);.*?metrics\.queuedBytes = 0;\s*metrics\.pendingOperations = 0;/s,
  );
  assert.doesNotMatch(conversionWorker, /setInterval\s*\(/);

  const directWorker = source("workers/direct-file-writer.worker.ts");
  assert.match(directWorker, /error\.message}`\.slice\(\s*0,\s*MAX_WORKER_RESPONSE_TEXT_CHARS/s);
  assert.match(directWorker, /ownedPayload = new Uint8Array\(payload\.byteLength\)/);

  const jxlInspectionWorker = source("workers/jxl-source-inspection-worker.ts");
  assert.match(jxlInspectionWorker, /\.slice\(0, MAX_WORKER_RESPONSE_TEXT_CHARS\)/);
  assert.match(jxlInspectionWorker, /finally\s*{\s*workerScope\.close\(\)/s);
  assert.match(source("lib/jxl-source-inspection.ts"), /worker\.terminate\(\)/);

  const mediaInspection = source("workers/media-source-inspection.worker.ts");
  assert.match(mediaInspection, /self\.onmessage = async [^\n]+\n\s*self\.onmessage = null/);
  assert.match(mediaInspection, /\.slice\(0, 512\)/);
  assert.equal((mediaInspection.match(/self\.postMessage\(/g) ?? []).length, 1);
  const inspectionClient = source("lib/media-source-inspection-client.ts");
  assert.match(inspectionClient, /const timeoutMs = 30_000/);
  assert.match(inspectionClient, /clearTimeout\(timer\);\s*signal\.removeEventListener\("abort", abort\);.*?worker\.terminate\(\)/s);
  assert.match(inspectionClient, /worker\.onmessage = .*?if \(!finish\(\)\) return/s);

  const saveWorker = source("workers/staged-save.worker.ts");
  assert.match(saveWorker, /message\.jobId === active\) cancelled = true/);
  assert.match(saveWorker, /message\.type !== "copy-staged" \|\| active/);
  assert.match(saveWorker, /Atomics\.load\(signal, 0\) !== 0/);
  assert.match(saveWorker, /\.finally\(\(\) => { active = null; cancelled = false; }\)/);
  assert.doesNotMatch(saveWorker, /setInterval\s*\(/);
  const saveRuntime = source("workers/staged-save-runtime.ts");
  assert.equal(STAGED_SAVE_COPY_CHUNK_BYTES, 512 * 1024);
  assert.match(saveRuntime, /const copyPhase = .*?copyChunkBytes = STAGED_SAVE_COPY_CHUNK_BYTES/);
  assert.match(saveRuntime, /metrics\.pendingOperations = 1;.*?await finalWritable\.write\(value\);.*?finally\s*{\s*metrics\.queuedBytes = 0;\s*metrics\.pendingOperations = 0;/s);
  assert.match(saveRuntime, /await finalWritable\?\.abort\(error\)/);
  assert.match(saveRuntime, /await removeStage\(\)/);
  assert.match(saveRuntime, /\.slice\(0, 512\)/);

  const destination = source("workers/random-access-destination.ts");
  assert.match(destination, /const fail = \(message: string\) => {\s*worker\.terminate\(\)/s);
  assert.match(destination, /async close\(\) {\s*command\(DIRECT_CLOSE\);\s*closed = true;\s*worker\.terminate\(\)/s);
  assert.match(destination, /async abort\(\) {.*?finally {\s*closed = true;\s*worker\.terminate\(\)/s);

  const app = source("app/converter/ConverterApp.tsx");
  assert.match(app, /const replaceWorker = .*?retired\.terminate\(\)/s);
  assert.match(
    app,
    /const cleanupWarning = await removeIncompleteDirectoryOutput\(batch\);/,
  );
  assert.match(app, /return \(\) => {.*?window\.clearTimeout\(replacementTimer\);.*?workerRef\.current\?\.terminate\(\)/s);
  assert.match(app, /return \(\) => window\.clearInterval\(timer\)/);
});

test("private VP9 message loops are one-shot, bounded and terminate their child before fallback; helpers retain no module job state", () => {
  for (const name of ["webcodecs-vp9-isolated.worker.ts", "webcodecs-vp9-qualification.worker.ts"]) {
    const text = source("workers/" + name);
    assert.match(text, /if \(running\)/); assert.match(text, /running = true/);
    assert.match(text, /finally\s*{[^}]*scope\.close\(\)/s);
    assert.match(text, /String\(error\)\.slice\(0, 4096\)/);
    assert.doesNotMatch(text, /setInterval\s*\(/);
  }
  const child = source("workers/webcodecs-vp9-qualification.worker.ts");
  assert.match(child, /\+\+checkpointCount > 4/); assert.match(child, /pendingCheckpoint = null; reject\(new Error\("Private diagnostic checkpoint timed out"\)\); }, 4000/);
  assert.match(child, /warnings\.length === 32/); assert.match(child, /warnings\.push\(message\.message\.slice\(0, 512\)\)/);
  assert.match(child, /if \(!succeeded\) await stream\?\.abort/);
  const parent = source("workers/webcodecs-vp9-isolated.ts");
  assert.match(parent, /clearTimeout\(timer\); child\.onmessage = null; child\.onerror = null; child\.onmessageerror = null;\s*child\.terminate\(\)/);
  assert.match(parent, /maximumOwnedChildHandles: 1/); assert.match(parent, /synchronousTerminationConfirmed: false/);
  const core = source("workers/webcodecs-vp9-core.ts");
  assert.match(core, /bridge\.close\(\); last = bridge\.snapshot\(\); native = undefined; selectionRejected = undefined; active = false/);
  assert.match(core, /catch \(error\) { dispose\(\); throw error; }/);
});

test("IVF, AIFF, and direct compatible-WebM inputs use the reusable asynchronous BYOB reader", () => {
  const worker = source("workers/conversion.worker.ts");
  assert.match(
    worker,
    /forceAsynchronousInput:\s*profileId === "ivf-to-webm" \|\|\s*profileId === "ivf-to-mkv" \|\|\s*profileId === "m4a-to-aiff" \|\|\s*\(message\.destination\.mode === "handle" &&\s*\(profileId === "mkv-to-webm-av1" \|\|\s*profileId === "mp4-to-webm-av1"\)\)/s,
  );

  const remux = source("workers/media-remux.ts");
  const tree = parseWorker("media-remux.ts").tree; let policy;
  const find = node => {
    if (ts.isVariableDeclaration(node) && node.name.getText(tree) === "synchronousInputReader") policy = node.initializer.getText(tree);
    ts.forEachChild(node, find);
  };
  find(tree); assert.ok(policy, "Real input-transport selection expression required");
  const reader = {}, defaults = { webCodecsVp9Core: null, forceAsynchronousInput: false, persistentAudioInput: false,
    remuxProfile: 2, synchronousFileReader: reader };
  for (const override of [{ forceAsynchronousInput: true }, { webCodecsVp9Core: {} }, { persistentAudioInput: true },
    ...[1, 19, 20, 21, 23, 24, 25, 26, 27, 36, 37, 38, 39, 40].map(remuxProfile => ({ remuxProfile }))])
    assert.equal(runInNewContext(policy, { ...defaults, ...override }), null);
  assert.equal(runInNewContext(policy, defaults), reader, "Unforced compatible input retains its existing synchronous option");
  assert.match(
    remux,
    /\.stream\(\)\s*\.getReader\({ mode: "byob" }\)/,
  );
});

test("IVF direct output coalesces bounded writes to the certified 1 MiB size", () => {
  const worker = source("workers/conversion.worker.ts");
  assert.match(
    worker,
    /profileId === "mkv-to-mp4" \|\|\s*profileId === "ivf-to-webm" \|\|\s*profileId === "ivf-to-mkv"\s*\? DIRECT_REMUX_WRITE_CHUNK/s,
  );

  const remux = source("workers/media-remux.ts");
  assert.match(
    remux,
    /remuxProfile === 17 \|\|\s*remuxProfile === 23\) &&\s*writable\.writeSync &&\s*writable\.additionalWorkerCount === 1/s,
  );

  const profiler = source("scripts/memory-profile.mjs");
  assert.match(
    profiler,
    /profileId === "mkv-to-mp4" \|\| IVF_INPUT_PROFILES\.includes\(profileId\)/,
  );
});

test("direct media input yields to cancellation messages without unbounded buffering", () => {
  const remux = source("workers/media-remux.ts");
  assert.match(
    remux,
    /DIRECT_CANCELLATION_YIELD_BYTES = 8 \* 1024 \* 1024/,
  );
  assert.match(
    remux,
    /writable\.writeSync &&\s*totalReadBytes - lastDirectCancellationYieldBytes >=\s*DIRECT_CANCELLATION_YIELD_BYTES/s,
  );
  assert.match(
    remux,
    /await new Promise<void>\(\(resolve\) => globalThis\.setTimeout\(resolve, 0\)\);\s*assertActive\(\)/s,
  );
});

test("worker messages, warnings, and batch-retained state have hard limits", () => {
  const limits = source("lib/resource-limits.ts");
  assert.match(limits, /MAX_BATCH_FILES = 256/);
  assert.match(limits, /MAX_RETAINED_WARNINGS = 8/);
  assert.match(limits, /MAX_WORKER_RESPONSE_TEXT_CHARS = 2_048/);
  assert.match(limits, /MAX_PROGRESS_PHASE_CHARS = 256/);
  assert.match(limits, /MIN_PROGRESS_INTERVAL_MS = 125/);

  const app = source("app/converter/ConverterApp.tsx");
  assert.match(app, /nextFiles\.length > MAX_BATCH_FILES/);
  assert.match(app, /current\.slice\(1 - MAX_RETAINED_WARNINGS\)/);
  assert.match(app, /warning\.slice\(0, MAX_WORKER_RESPONSE_TEXT_CHARS\)/);

  const conversionProtocol = source("lib/conversion-protocol.ts").split(
    "export type WorkerResponse =",
  )[1];
  assert.ok(conversionProtocol, "WorkerResponse declaration is missing");
  assert.doesNotMatch(conversionProtocol, /\b(?:ArrayBuffer|Blob|File|SharedArrayBuffer|Uint8Array)\b/);

  const directProtocol = source("workers/direct-writer-protocol.ts").split(
    "export type DirectWriterResponse =",
  )[1];
  assert.ok(directProtocol, "DirectWriterResponse declaration is missing");
  assert.doesNotMatch(directProtocol, /\b(?:ArrayBuffer|Blob|File|SharedArrayBuffer|Uint8Array)\b/);
});

test("native engine diagnostics use fixed-count, fixed-width rings", () => {
  const audited = [
    "workers/avif-conversion.ts",
    "workers/avif-encoding.ts",
    "workers/jxl-conversion.ts",
    "workers/jxl-encoding.ts",
    "workers/media-remux.ts",
    "workers/sevenzip-conversion.ts",
    "workers/tiff-conversion.ts",
  ];
  for (const file of audited) {
    const text = source(file);
    assert.match(text, /\.trim\(\)\.slice\(0, (?:512|MAX_ENGINE_ERROR_CHARS)\)/, `${file}: diagnostic width`);
    assert.match(text, /if \((?:errors|engineErrors)\.length === (?:8|MAX_ENGINE_ERRORS)\) (?:errors|engineErrors)\.shift\(\)/, `${file}: diagnostic count`);
  }
});
