import type { ConversionMetrics, MkvOutputTransfer } from "../lib/conversion-protocol";
import { releaseMkvInputReader } from "./mkv-input-reader-lifecycle.ts";

const BLOCK = 1024 * 1024;
const AVIO = 256 * 1024;
type MinimumReader = {
  read(view: Uint8Array<ArrayBuffer>, options: { min: number }): Promise<ReadableStreamReadResult<Uint8Array<ArrayBuffer>>>;
};

// One persistent file stream and one reclaimable BYOB backing. No new read is
// issued until AVIO asks for bytes outside the current block. Do not retain
// the destination (a transient view into the suspended Wasm instance).
export function createMkvBlockInput(
  file: Pick<Blob, "size" | "slice">,
  checkActive: () => void,
  life: NonNullable<ConversionMetrics["mkvInputLifecycle"]>,
  transport: NonNullable<ConversionMetrics["audioInputTransport"]>,
  transfer: MkvOutputTransfer,
) {
  if (!Number.isSafeInteger(file.size) || file.size <= 0 || transport.explicitBufferAllocations ||
      transport.inFlight || transfer.inputBlock || !transfer.localPackedSlot || transfer.slotWorker ||
      !transfer.minimumReads || transfer.minimumReads.allocations !== 0)
    throw new Error("HEVC block input requires a fresh local pipeline.");
  const physical = transfer.minimumReads;
  const stats = transfer.inputBlock = { capacityBytes: BLOCK, callbacks: 0, cachedCallbacks: 0, released: false as boolean };
  transport.maximumBufferBytes = BLOCK;
  transport.explicitAllocatedBufferBytes = BLOCK;
  transport.explicitBufferAllocations = physical.allocations = 1;
  let buffer: Uint8Array<ArrayBuffer> | undefined = new Uint8Array(BLOCK);
  let reader: ReadableStreamBYOBReader | undefined;
  let start = -1, end = -1, reading = false;

  async function release(reason: string) {
    const current = reader;
    reader = undefined;
    start = end = -1;
    if (!current) return;
    try { await releaseMkvInputReader(current, reason); life.released++; }
    catch (error) { life.releaseFailures++; throw error; }
  }

  async function fill(offset: number) {
    if (!buffer || buffer.byteLength !== BLOCK) throw new Error("Detached HEVC input block.");
    if (!reader || offset !== end) {
      if (reader) {
        await release("FFmpeg input seek");
        transport.seekReopens++;
      }
      checkActive();
      reader = file.slice(offset).stream().getReader({ mode: "byob" });
      life.opened++;
      transport.streamOpens++;
    }
    const count = Math.min(BLOCK, file.size - offset);
    start = end = -1;
    transport.inFlight = transport.peakInFlight = 1;
    transport.readCalls++;
    physical.calls++;
    const before = performance.now();
    try {
      const { value } = await (reader as unknown as MinimumReader)
        .read(buffer.subarray(0, count), { min: count });
      checkActive();
      if (!value?.byteLength || value.byteLength !== count || value.byteOffset !== 0 || value.buffer.byteLength !== BLOCK) {
        physical.short++;
        throw new Error("Incomplete HEVC block or unexpected input backing.");
      }
      buffer = new Uint8Array(value.buffer);
      physical.bytes += count;
      transport.maximumReadBytes = physical.maxBytes = Math.max(physical.maxBytes, count);
      start = offset;
      end = offset + count;
    } finally {
      physical.waitMs += performance.now() - before;
      transport.inFlight = 0;
    }
  }

  return {
    async read(offset: number, destination: Uint8Array): Promise<number> {
      if (reading || stats.released) throw new Error("HEVC block reader is busy or closed.");
      if (!Number.isSafeInteger(offset) || offset < 0 || !destination.byteLength || destination.byteLength > AVIO)
        throw new RangeError("Invalid HEVC AVIO range.");
      checkActive();
      if (offset >= file.size) return 0;
      const bytes = Math.min(destination.byteLength, file.size - offset);
      stats.callbacks++;
      if (offset >= start && offset + bytes <= end) stats.cachedCallbacks++;
      reading = true;
      try {
        let copied = 0;
        while (copied < bytes) {
          const position = offset + copied;
          if (position < start || position >= end) await fill(position);
          checkActive();
          if (!buffer) throw new Error("HEVC input block is closed.");
          const from = position - start, length = Math.min(end - position, bytes - copied);
          destination.set(buffer.subarray(from, from + length), copied);
          copied += length;
        }
        return copied;
      } finally { reading = false; }
    },
    async close() {
      if (reading) throw new Error("Cannot close an active HEVC block read.");
      if (stats.released) return;
      buffer = undefined;
      stats.released = true;
      await release("MKV conversion finished");
    },
  };
}
