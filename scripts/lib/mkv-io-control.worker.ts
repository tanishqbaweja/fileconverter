// Lab-only I/O controls with the real corrected direct writer. No Wasm or media.
import { openCorrectedDirectMkvOutput } from "../../workers/mkv-corrected-direct-output";
import { createMkvAheadInput } from "../../workers/mkv-ahead-input";
import { createInputFeed } from "../../workers/mkv-input-feed";
import { releaseMkvInputReader } from "../../workers/mkv-input-reader-lifecycle";
import { IO_BATCH_BYTES, IO_BATCH_INTERVAL_MS, IO_FIXTURE_BYTES, IO_OUTPUT_NAME, IO_READ_BYTES, IO_WRITE_BYTES,
  newIoPatternBuffer, tagIoPatternBlock } from "./mkv-io-control-pattern.mjs";

const scope = globalThis as unknown as DedicatedWorkerGlobalScope;
let used = false, cancelled = false;
let releaseFinalization: (() => void) | undefined;
const ensure = (value: unknown, message: string) => { if (!value) throw new Error(message); };
const active = () => { if (cancelled) throw new Error("I/O control stopped by unchanged memory guard"); };

type Finalization = "commit" | "abort";

async function waitForFinalization(writtenBytes: number) {
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      releaseFinalization = resolve;
      deadline = setTimeout(() => reject(new Error("Finalization observation timed out")), 35000);
      scope.postMessage({ prepared: { at: Date.now(), writtenBytes } });
    });
  } finally {
    clearTimeout(deadline);
    releaseFinalization = undefined;
  }
}

async function probe(mode: "read" | "write" | "copy", file: File | undefined, finalization?: Finalization, timing?: "ordered" | "ahead" | "minimum" | "feed") {
  if (finalization === undefined) {
    ensure(["read", "write", "copy"].includes(mode) && file instanceof File && file.size === IO_FIXTURE_BYTES, "Invalid I/O control bounds");
  } else ensure(mode === "write" && file === undefined && ["commit", "abort"].includes(finalization), "Invalid isolated finalization control");
  const reads = mode !== "write", writes = mode !== "read";
  ensure(timing === undefined || (mode === "copy" && !finalization && !!file && ["ordered", "ahead", "minimum", "feed"].includes(timing)), "Invalid timing arm");
  let feed: ReturnType<typeof createInputFeed> | undefined;
  let readWaitMs = 0;
  const ahead = timing === "ahead" && file ? createMkvAheadInput(file, active) : undefined;
  let reader: ReadableStreamBYOBReader | undefined;
  let sink: Awaited<ReturnType<typeof openCorrectedDirectMkvOutput>> | undefined;
  let directory: FileSystemDirectoryHandle | undefined;
  let committed = false, abortedWithPlaceholder = false;
  let buffer: Uint8Array<ArrayBuffer> | undefined = reads && !ahead && timing !== "feed" ? new Uint8Array(IO_READ_BYTES) : undefined;
  const block = reads ? new Uint8Array(IO_WRITE_BYTES) : newIoPatternBuffer();
  const start = Date.now(), t = performance.now();
  const counts = { readCalls: 0, maxReadBytes: 0, writeCalls: 0, maxWriteBytes: 0, diskReadBytes: 0, diskWrittenBytes: 0, tagChecks: 0 };
  try {
    if (timing === "feed" && file) feed = createInputFeed(new Worker("/reader.js", { type: "module" }), file);
    else if (reads && file && !ahead) reader = file.slice(0).stream().getReader({ mode: "byob" });
    if (writes) {
      directory = await navigator.storage.getDirectory();
      sink = await openCorrectedDirectMkvOutput(await directory.getFileHandle(IO_OUTPUT_NAME, { create: true }));
    }
    for (let offset = 0; offset < IO_FIXTURE_BYTES; offset += IO_WRITE_BYTES) {
      active();
      if ((reader && buffer) || ahead || feed) {
        let filled = 0;
        while (filled < block.byteLength) {
          const request = Math.min(IO_READ_BYTES, block.byteLength - filled);
          const source = feed ?? ahead;
          if (source) {
            const begin = performance.now();
            const length = await source.read(offset + filled, block.subarray(filled, filled + request));
            if (feed) readWaitMs += performance.now() - begin;
            active();
            ensure(length > 0 && length <= request, "Invalid read-ahead result");
            filled += length;
            counts.readCalls++; counts.maxReadBytes = Math.max(counts.maxReadBytes, length); counts.diskReadBytes += length;
            continue;
          }
          if (!reader || !buffer) throw new Error("Ordered BYOB slot is unavailable");
          const target: Uint8Array<ArrayBuffer> = buffer.subarray(0, request);
          // The native BYOB minimum counts Uint8 elements, not an extra JS
          // fill loop. The caller already knows the exact extent remaining.
          const at = performance.now();
          const result: ReadableStreamReadResult<Uint8Array<ArrayBuffer>> = timing === "minimum"
            ? await (reader as unknown as { read(view: typeof target, options: { min: number }): Promise<ReadableStreamReadResult<typeof target>> })
              .read(target, { min: target.byteLength })
            : await reader.read(target);
          readWaitMs += performance.now() - at;
          const value: Uint8Array<ArrayBuffer> | undefined = result.value;
          active();
          if (result.done || !value || value.byteLength < 1 || value.byteLength > request || value.buffer.byteLength !== IO_READ_BYTES)
            throw new Error("Invalid bounded BYOB read");
          block.set(value, filled); filled += value.byteLength;
          buffer = new Uint8Array(value.buffer);
          counts.readCalls++; counts.maxReadBytes = Math.max(counts.maxReadBytes, value.byteLength); counts.diskReadBytes += value.byteLength;
        }
        const view = new DataView(block.buffer);
        for (let relative = 0; relative < block.byteLength; relative += IO_READ_BYTES) {
          const tag = (offset + relative) / IO_READ_BYTES;
          ensure(view.getUint32(relative, true) === tag && view.getUint32(relative + IO_READ_BYTES - 4, true) === (tag ^ 0x574c4400), "I/O source tag mismatch");
          counts.tagChecks++;
        }
      } else tagIoPatternBlock(block, offset);
      if (sink) {
        await sink.write({ type: "write", position: offset, data: block });
        counts.writeCalls++; counts.maxWriteBytes = Math.max(counts.maxWriteBytes, block.byteLength); counts.diskWrittenBytes += block.byteLength;
      }
      const extent = offset + IO_WRITE_BYTES;
      if (!timing && extent % IO_BATCH_BYTES === 0) {
        const earliest = t + extent / IO_BATCH_BYTES * IO_BATCH_INTERVAL_MS;
        // Match the workload cadence, not peak throughput, across modes.
        await new Promise<void>(resolve => setTimeout(resolve, Math.max(0, earliest - performance.now())));
      }
    }
    active();
    if (timing) {
      if (ahead) await ahead.close();
      else if (reader) { const owned = reader; reader = undefined; await releaseMkvInputReader(owned, "Ordered copy completed"); }
    }
    const feedStats = await feed?.finish();
    let finalizationWindow;
    if (sink) {
      if (finalization) await waitForFinalization(counts.diskWrittenBytes);
      active();
      const started = Date.now();
      if (finalization === "abort") { await sink.abort(); abortedWithPlaceholder = true; }
      else { await sink.close(); committed = true; }
      if (finalization) finalizationWindow = { operation: finalization, started, ended: Date.now() };
    }
    return { start, end: Date.now(), ...counts, committed, ...(feedStats ? { feedStats } : {}), ...(finalizationWindow ? { finalizationWindow } : {}),
      ...(timing ? { timing, elapsedMs: performance.now() - t, readWaitMs, readAhead: ahead?.stats ?? null } : {}) };
  } finally {
    feed?.stop();
    await Promise.allSettled([ahead?.close(), reader && timing ? releaseMkvInputReader(reader, "Ordered copy stopped") : reader?.cancel(),
      !committed && !abortedWithPlaceholder ? sink?.abort() : undefined]);
    if (!committed && !abortedWithPlaceholder && directory) await directory.removeEntry(IO_OUTPUT_NAME);
  }
}

scope.onmessage = event => {
  if (event.data?.type === "cancel") { cancelled = true; releaseFinalization?.(); return; }
  if (event.data?.type === "finalize") {
    if (!releaseFinalization) { scope.postMessage({ error: "Finalization not ready" }); return; }
    releaseFinalization();
    return;
  }
  if (used) { scope.postMessage({ error: "I/O control is single-use" }); return; }
  used = true;
  void probe(event.data.mode, event.data.file, event.data.finalization, event.data.timing).then(value => scope.postMessage({ value }),
    error => scope.postMessage({ error: String(error).slice(0, 400) }));
};
scope.postMessage({ ready: true });
