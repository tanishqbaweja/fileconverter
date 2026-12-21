/// <reference lib="webworker" />
import { CORRECTED_DIRECT_MKV_WRITE_BYTES as capacity } from "../lib/mkv-corrected-direct-qualification";

export type SlotCommand = { id: number } & (
  | { kind: "open"; handle: FileSystemFileHandle; snapshot?: true }
  | { kind: "write"; offset: number; data: Uint8Array<ArrayBuffer> }
  | { kind: "snapshot"; offset: number; start: number; length: number; heap?: SharedArrayBuffer }
  | { kind: "truncate"; size: number }
  | { kind: "close" | "abort" }
);
export type SlotReply = { id: number; buffer?: ArrayBuffer; copied?: number; allocated?: true; failure?: string };

function listen(scope: DedicatedWorkerGlobalScope) {
  let sink: WritableStreamDefaultWriter<FileSystemWriteChunkType> | undefined;
  let slot: Uint8Array<ArrayBuffer> | undefined;
  let heap: SharedArrayBuffer | undefined;
  let position = 0, sequence = 0, busy = false, terminal = false;
  const release = () => {
    terminal = true;
    const writer = sink;
    sink = undefined;
    heap = undefined;
    slot = undefined;
    writer?.releaseLock();
  };
  scope.onmessage = async ({ data: command }: MessageEvent<SlotCommand>) => {
    if (busy || terminal) throw new Error("Unexpected overlapping MKV file operation.");
    busy = true;
    const reply: SlotReply = { id: command.id };
    try {
      if (command.id !== ++sequence) throw new Error("Out-of-order MKV file operation.");
      if (command.kind === "open") {
        if (sequence !== 1) throw new Error("Duplicate MKV file transaction.");
        const stream = await command.handle.createWritable({ keepExistingData: false });
        try { sink = stream.getWriter(); }
        catch (error) { await stream.abort(error).catch(() => {}); throw error; }
        await sink.write({ type: "truncate", size: 0 });
        if (command.snapshot) {
          slot = new Uint8Array(capacity);
          reply.allocated = true;
        }
      } else {
        if (!sink) throw new Error("MKV file transaction unavailable.");
        switch (command.kind) {
          case "snapshot": {
            // The converter is suspended in the AVIO callback until this
            // copy is acknowledged. Only the worker-owned view goes to FSA.
            const { offset, start, length } = command;
            if (command.heap !== undefined) {
              if (!(command.heap instanceof SharedArrayBuffer) || command.heap.byteLength > 64 * 1048576 ||
                  (heap && command.heap.byteLength <= heap.byteLength))
                throw new RangeError("Invalid MKV shared heap binding.");
              heap = command.heap;
            }
            if (!slot || !heap || !Number.isSafeInteger(length) || length < 1 || length > capacity ||
                !Number.isSafeInteger(start) || start < 0 || start + length > heap.byteLength ||
                !Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(offset + length))
              throw new RangeError("Invalid MKV snapshot extent.");
            slot.set(new Uint8Array(heap, start, length));
            const data = slot.subarray(0, length);
            scope.postMessage({ id: command.id, copied: length } satisfies SlotReply);
            await sink.write(offset === position ? data : { type: "write", position: offset, data });
            position = offset + length;
            break;
          }
          case "write": {
            const { offset, data } = command;
            if (slot || !(data instanceof Uint8Array) || !(data.buffer instanceof ArrayBuffer) ||
                data.byteOffset || !data.byteLength || data.buffer.byteLength !== capacity ||
                !Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(offset + data.byteLength))
              throw new RangeError("Invalid transferred MKV output.");
            await sink.write(offset === position ? data : { type: "write", position: offset, data });
            position = offset + data.byteLength;
            reply.buffer = data.buffer;
            break;
          }
          case "truncate":
            if (!Number.isSafeInteger(command.size) || command.size < 0) throw new RangeError("Invalid MKV truncate.");
            await sink.write({ type: "truncate", size: command.size });
            position = Math.min(position, command.size);
            break;
          case "close":
            await sink.close();
            release();
            break;
          case "abort":
            try { await sink.abort(); } finally { release(); }
            break;
          default: throw new Error("Unexpected MKV file operation.");
        }
      }
    } catch (error) {
      try { await sink?.abort(error); } catch { /* Preserve the original error. */ }
      release();
      reply.failure = (error instanceof Error ? error.message : String(error)).slice(0, 512) || "MKV file operation failed.";
    } finally { busy = false; }
    scope.postMessage(reply, reply.buffer ? [reply.buffer] : []);
  };
}

listen(self as unknown as DedicatedWorkerGlobalScope);
