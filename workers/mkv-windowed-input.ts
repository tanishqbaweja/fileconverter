import { releaseMkvInputReader } from "./mkv-input-reader-lifecycle";
import { MKV_INPUT_READ_BYTES, MKV_INPUT_STREAM_BYTES } from "../lib/mkv-corrected-direct-qualification";

/** Private experiment: limit each physical Blob stream, not just the BYOB view. */
export function createMkvWindowedInput(
  file: Pick<Blob, "size" | "slice">,
  assertActive: () => void,
  lifecycle: { opened: number; released: number; releaseFailures: number },
) {
  if (!Number.isSafeInteger(file.size) || file.size < 0) throw new RangeError("Invalid MKV File size");
  let reader: ReadableStreamBYOBReader | undefined;
  let position = -1, end = -1, reading = false, closed = false;
  let buffer: Uint8Array<ArrayBuffer> = new Uint8Array(MKV_INPUT_READ_BYTES);
  const stats = {
    limitBytes: MKV_INPUT_STREAM_BYTES, maximumBlobSpanBytes: 0,
    boundaryReopens: 0, seekReopens: 0, readCalls: 0, maximumReadBytes: 0,
  };

  async function retire(reason: string) {
    const current = reader;
    reader = undefined; position = end = -1;
    if (!current) return;
    try { await releaseMkvInputReader(current, reason); lifecycle.released++; }
    catch (error) { lifecycle.releaseFailures++; throw error; }
  }

  return {
    stats,
    async read(offset: number, destination: Uint8Array): Promise<number> {
      if (reading || closed) throw new Error("Windowed MKV source must own exactly one active read");
      if (!Number.isSafeInteger(offset) || offset < 0 || destination.byteLength > MKV_INPUT_READ_BYTES)
        throw new RangeError("Invalid windowed MKV read");
      assertActive();
      if (offset >= file.size || destination.byteLength === 0) return 0;
      reading = true;
      try {
        const boundary = reader !== undefined && offset === position && offset === end;
        if (!reader || offset !== position || boundary) {
          if (reader) {
            await retire(boundary ? "MKV physical source window consumed" : "MKV source seek");
            if (boundary) stats.boundaryReopens++; else stats.seekReopens++;
          }
          assertActive();
          end = offset + Math.min(MKV_INPUT_STREAM_BYTES, file.size - offset);
          const blob = file.slice(offset, end);
          if (blob.size !== end - offset) throw new Error("MKV source window has an unexpected size");
          reader = blob.stream().getReader({ mode: "byob" });
          position = offset; lifecycle.opened++;
          stats.maximumBlobSpanBytes = Math.max(stats.maximumBlobSpanBytes, blob.size);
        }
        const maximumRead = Math.min(destination.byteLength, end - offset);
        const { done, value } = await reader.read(buffer.subarray(0, maximumRead));
        assertActive();
        if (done || !value?.byteLength || value.byteLength > maximumRead || value.buffer.byteLength !== MKV_INPUT_READ_BYTES)
          throw new Error("MKV source window ended before the expected bytes");
        destination.set(value);
        position += value.byteLength;
        buffer = new Uint8Array(value.buffer);
        stats.readCalls++;
        stats.maximumReadBytes = Math.max(stats.maximumReadBytes, value.byteLength);
        return value.byteLength;
      } finally { reading = false; }
    },
    async close() {
      if (reading) throw new Error("Cannot close an active windowed MKV read");
      if (closed) return;
      closed = true;
      try { await retire("MKV conversion finished"); }
      finally { buffer = new Uint8Array(0); }
    },
  };
}
