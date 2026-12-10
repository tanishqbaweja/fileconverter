// Lab-only I/O controls with the real corrected direct writer. No Wasm or media.
import { openCorrectedDirectMkvOutput } from "../../workers/mkv-corrected-direct-output";
import { IO_BATCH_BYTES, IO_BATCH_INTERVAL_MS, IO_FIXTURE_BYTES, IO_OUTPUT_NAME, IO_READ_BYTES, IO_WRITE_BYTES,
  newIoPatternBuffer, tagIoPatternBlock } from "./mkv-io-control-pattern.mjs";

const scope = globalThis as unknown as DedicatedWorkerGlobalScope;
let used = false, cancelled = false;
const ensure = (value: unknown, message: string) => { if (!value) throw new Error(message); };
const active = () => { if (cancelled) throw new Error("I/O control stopped by unchanged memory guard"); };

async function probe(mode: "read" | "write" | "copy", file: File) {
  ensure(["read", "write", "copy"].includes(mode) && file instanceof File && file.size === IO_FIXTURE_BYTES, "Invalid I/O control bounds");
  const reads = mode !== "write", writes = mode !== "read";
  let reader: ReadableStreamBYOBReader | undefined;
  let sink: Awaited<ReturnType<typeof openCorrectedDirectMkvOutput>> | undefined;
  let directory: FileSystemDirectoryHandle | undefined;
  let committed = false;
  let buffer: Uint8Array<ArrayBuffer> | undefined = reads ? new Uint8Array(IO_READ_BYTES) : undefined;
  const block = reads ? new Uint8Array(IO_WRITE_BYTES) : newIoPatternBuffer();
  const start = Date.now(), t = performance.now();
  const counts = { readCalls: 0, maxReadBytes: 0, writeCalls: 0, maxWriteBytes: 0, diskReadBytes: 0, diskWrittenBytes: 0, tagChecks: 0 };
  try {
    if (reads) reader = file.slice(0).stream().getReader({ mode: "byob" });
    if (writes) {
      directory = await navigator.storage.getDirectory();
      sink = await openCorrectedDirectMkvOutput(await directory.getFileHandle(IO_OUTPUT_NAME, { create: true }));
    }
    for (let offset = 0; offset < IO_FIXTURE_BYTES; offset += IO_WRITE_BYTES) {
      active();
      if (reader && buffer) {
        let filled = 0;
        while (filled < block.byteLength) {
          const request = Math.min(IO_READ_BYTES, block.byteLength - filled);
          const target: Uint8Array<ArrayBuffer> = buffer.subarray(0, request);
          const result: ReadableStreamReadResult<Uint8Array<ArrayBuffer>> = await reader.read(target);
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
      if (extent % IO_BATCH_BYTES === 0) {
        const earliest = t + extent / IO_BATCH_BYTES * IO_BATCH_INTERVAL_MS;
        // Match the workload cadence, not peak throughput, across modes.
        await new Promise<void>(resolve => setTimeout(resolve, Math.max(0, earliest - performance.now())));
      }
    }
    active();
    if (sink) { await sink.close(); committed = true; }
    return { start, end: Date.now(), ...counts, committed };
  } finally {
    await Promise.allSettled([reader?.cancel(), !committed ? sink?.abort() : undefined]);
    if (!committed && directory) await directory.removeEntry(IO_OUTPUT_NAME);
  }
}

scope.onmessage = event => {
  if (event.data?.type === "cancel") { cancelled = true; return; }
  if (used) { scope.postMessage({ error: "I/O control is single-use" }); return; }
  used = true;
  void probe(event.data.mode, event.data.file).then(value => scope.postMessage({ value }),
    error => scope.postMessage({ error: String(error).slice(0, 400) }));
};
scope.postMessage({ ready: true });
