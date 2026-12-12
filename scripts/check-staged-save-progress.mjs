import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { access, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { runScenarioInOwnedChrome } from "./lib/check-source-panel-in-owned-chrome.mjs";
import { createOwnedRuntimeScratch } from "./lib/owned-runtime-scratch.mjs";

// This starts at the closed-stage boundary. It exercises the emitted production
// saver and real browser file handles, not an encoder or a native picker.
const root = path.resolve(import.meta.dirname, "..");
const assets = path.join(root, "dist", "client", "assets");
const workers = (await readdir(assets)).filter(name => /^staged-save\.worker-[\w-]+\.js$/.test(name));
assert.equal(workers.length, 1, "Build the production application before running this check");
const asset = workers[0], assetSha256 = createHash("sha256").update(await readFile(path.join(assets, asset))).digest("hex");
const runtime = await createOwnedRuntimeScratch("staged-save-progress-");
let cases;
try {
  const output = await runScenarioInOwnedChrome({ root, runtime, scenarioCode: `async page => {
    const cases = await page.evaluate(async (asset) => {
      const require = (truth, description) => { if (!truth) throw new Error(description); };
      require(crossOriginIsolated, "Expected production cross-origin isolation");
      const root = await navigator.storage.getDirectory();
      const chunk = 524288, bytes = 2 * chunk + 17, marker = new Uint8Array([74, 8, 225]);
      const buffer = new Uint8Array(chunk);
      const byteAt = (offset, i) => (Math.floor(offset / chunk) * 73 + (i * 17) + (i >>> 8)) & 255;
      const remove = async name => {
        try { await root.removeEntry(name); }
        catch (error) { if (error.name !== "NotFoundError") throw error; }
      };
      const results = [];
      for (const name of ["success", "write-fault", "cancel-before-copy", "recovery"]) {
        const jobId = crypto.randomUUID(), profileId = "mkv-to-mp4-mpeg2";
        const stagingName = "within-stage-" + profileId + "-" + jobId;
        const destinationName = "staged-progress-output-" + jobId;
        let worker;
        try {
          const stage = await root.getFileHandle(stagingName, { create: true });
          const stageWriter = await stage.createWritable();
          try {
            for (let at = 0; at < bytes; at += chunk) {
              const n = Math.min(chunk, bytes - at);
              for (let i = 0; i < n; i++) buffer[i] = byteAt(at, i);
              await stageWriter.write(buffer.subarray(0, n));
            }
            await stageWriter.close();
          } catch (error) { await stageWriter.abort(); throw error; }
          const handle = await root.getFileHandle(destinationName, { create: true });
          const seed = await handle.createWritable();
          try { await seed.write(marker); await seed.close(); }
          catch (error) { await seed.abort(); throw error; }
          const cancellationBuffer = new SharedArrayBuffer(4);
          if (name === "cancel-before-copy") Atomics.store(new Int32Array(cancellationBuffer), 0, 1);
          const progress = [];
          const terminal = await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error("Timed out waiting for " + name)), 15000);
            worker = new Worker("/assets/" + asset);
            worker.onerror = event => { clearTimeout(timer); reject(new Error(event.message)); };
            worker.onmessage = ({ data: value }) => {
              if (value.type === "ready") worker.postMessage({ type: "copy-staged", jobId, profileId, stagingName, handle,
                jobStartedEpochMs: performance.timeOrigin + performance.now() - 10000, cancellationBuffer,
                testFault: name === "write-fault" ? "write" : undefined,
                metrics: { inputBytes: bytes, mediaReadBytes: bytes + 512, mediaProcessedUs: 950000, mediaDurationUs: 1000000,
                  outputBytes: 0, queuedBytes: 0, peakQueuedBytes: 0, pendingOperations: 0, peakPendingOperations: 0,
                  maxReadChunkBytes: 0, maxWriteChunkBytes: 0, elapsedMs: 10000, scratchBytes: bytes, peakScratchBytes: bytes } });
              else if (value.type === "progress") {
                if (value.jobId !== jobId || progress.length >= 30) { clearTimeout(timer); reject(new Error("Invalid progress sequence")); }
                else progress.push({ ...value.metrics.stagedSave, overallElapsedMs: value.metrics.elapsedMs });
              } else if (["complete", "cancelled", "error"].includes(value.type)) {
                clearTimeout(timer);
                if (value.jobId === jobId) resolve(value); else reject(new Error("Wrong terminal job"));
              } else { clearTimeout(timer); reject(new Error("Unexpected saver message: " + value.type)); }
            };
          });
          const file = await handle.getFile();
          const saved = name === "success" || name === "recovery";
          const metrics = terminal.metrics;
          require(metrics.scratchBytes === 0 && metrics.queuedBytes === 0 && metrics.pendingOperations === 0, "Terminal storage or queue not released");
          require(metrics.mediaReadBytes === bytes + 512 && metrics.mediaProcessedUs === 950000, "Native progress scalars lost in saver");
          if (saved) {
            require(terminal.type === "complete" && file.size === bytes && metrics.outputBytes === bytes, "Incomplete actual save");
            require(metrics.peakPendingOperations === 1 && metrics.peakQueuedBytes === chunk && metrics.maxWriteChunkBytes === chunk &&
              metrics.maxScratchReadChunkBytes === chunk, "Save exceeded or failed to exercise the original I/O bounds");
            const first = progress[0], last = progress.at(-1);
            require(first.phase === "copying" && first.copiedBytes === 0 && first.totalBytes === bytes && first.elapsedMs === 0, "Copy start missing");
            require(last.phase === "committing" && last.copiedBytes === bytes && last.totalBytes === bytes &&
              last.elapsedMs >= 0 && last.overallElapsedMs - last.elapsedMs >= 10000 && metrics.stagedSave.elapsedMs === last.elapsedMs, "Incorrect copy/commit clocks");
            for (let at = 0; at < bytes; at += chunk) {
              const data = new Uint8Array(await file.slice(at, Math.min(at + chunk, bytes)).arrayBuffer());
              require(data.length === Math.min(chunk, bytes - at) && data.every((value, i) => value === byteAt(at, i)), "Saved bytes differ");
            }
          } else {
            require(terminal.type === (name === "write-fault" ? "error" : "cancelled") && file.size === marker.length,
              "Failed save replaced existing destination or reported the wrong result");
            if (name === "write-fault") require(terminal.message === "The destination rejected a bounded write." && metrics.peakPendingOperations === 1, "Injected write fault not reached");
            require(new Uint8Array(await file.slice(0, marker.length).arrayBuffer()).every((value, i) => value === marker[i]), "Original destination changed");
            require(!progress.some(item => item.phase === "committing"), "Failed save entered commit");
          }
          let missing = false;
          try { await root.getFileHandle(stagingName); } catch (error) { if (error.name === "NotFoundError") missing = true; else throw error; }
          require(missing, "Stage remained after terminal saver response");
          results.push({ name, terminal: terminal.type, destinationBytes: file.size, progress, peakPendingWrites: metrics.peakPendingOperations,
            peakQueuedBytes: metrics.peakQueuedBytes, exactSavedOrOriginalBytes: true, stageRemoved: true });
        } finally {
          worker?.terminate();
          await Promise.all([remove(stagingName), remove(destinationName)]);
        }
      }
      return results;
    }, ${JSON.stringify(asset)});
    return "STAGED_SAVE_PROGRESS:" + JSON.stringify(cases);
  }` });
  const tag = "STAGED_SAVE_PROGRESS:";
  const line = output.split(/\r?\n/).find(line => line.includes(tag))?.trim();
  assert.ok(line, output);
  const at = line.indexOf(tag);
  const result = line[at - 1] === '"' ? JSON.parse(line.slice(at - 1)) : line.slice(at);
  cases = JSON.parse(result.slice(tag.length));
  assert.deepEqual(cases.map(item => item.terminal), ["complete", "error", "cancelled", "complete"]);
} finally {
  await runtime.close();
  await assert.rejects(access(runtime.directory), { code: "ENOENT" });
}
console.log(JSON.stringify({ headless: true, asset, assetSha256, cases, ownedScratchRemoved: true, encoderTested: false, nativePickerTested: false }, null, 2));
