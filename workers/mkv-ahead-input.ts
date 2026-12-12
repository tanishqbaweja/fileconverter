import { MKV_INPUT_READ_BYTES } from "../lib/mkv-corrected-direct-qualification.ts";
import { releaseMkvInputReader } from "./mkv-input-reader-lifecycle.ts";

type ByteView = Uint8Array<ArrayBuffer>;
type ReadOutcome = { result: ReadableStreamReadResult<ByteView> } | { error: unknown };

/** Private experiment: reuse the one BYOB slot while the sink is busy. */
export function createMkvAheadInput(file: Pick<Blob, "size" | "slice">, assertActive: () => void) {
  if (!Number.isSafeInteger(file.size) || file.size < 0) throw new RangeError("Invalid MKV source size");
  let reader: ReadableStreamBYOBReader | undefined;
  let slot: ByteView | undefined, buffered: ByteView | undefined;
  let pending: Promise<ReadOutcome> | undefined, requestBytes = 0;
  let pos = -1, active = false, closed = false;
  const stats = { maximumBufferBytes: MKV_INPUT_READ_BYTES, allocations: 0, opened: 0, released: 0,
    reads: 0, aheadReads: 0, aheadHits: 0, seeks: 0, fulfilledBytes: 0, deliveredBytes: 0, discardedBytes: 0,
    maximumReadBytes: 0, peakPendingReads: 0 };

  function start(maximum: number, ahead: boolean) {
    if (!reader || pending || buffered || maximum < 1 || maximum > MKV_INPUT_READ_BYTES)
      throw new Error("Read-ahead requires an idle single BYOB slot");
    if (!slot) { slot = new Uint8Array(MKV_INPUT_READ_BYTES); stats.allocations++; }
    const destination = slot.subarray(0, maximum);
    slot = undefined;
    requestBytes = maximum;
    // Convert a speculative rejection into a bounded outcome even if the
    // native caller seeks or terminates before needing the prefetched bytes.
    pending = reader.read(destination).then(result => ({ result }), error => ({ error }));
    stats.reads++;
    if (ahead) stats.aheadReads++;
    stats.peakPendingReads = 1;
  }

  async function retire(reason: string) {
    const owned = reader, outstanding = pending;
    reader = undefined;
    pending = undefined;
    const kept = buffered;
    buffered = undefined;
    pos = -1;
    if (kept) {
      stats.discardedBytes += kept.byteLength;
      slot = new Uint8Array(kept.buffer);
    }
    if (!owned) return;
    try { await releaseMkvInputReader(owned, reason); stats.released++; }
    finally {
      const settled = await outstanding;
      if (settled && "result" in settled) {
        const value = settled.result.value;
        if (value) {
          stats.fulfilledBytes += value.byteLength;
          stats.discardedBytes += value.byteLength;
          stats.maximumReadBytes = Math.max(stats.maximumReadBytes, value.byteLength);
          if (value.buffer.byteLength === MKV_INPUT_READ_BYTES) slot = new Uint8Array(value.buffer);
        }
      }
    }
  }

  return {
    stats,
    async read(offset: number, destination: Uint8Array): Promise<number> {
      if (closed || active) throw new Error("Read-ahead requires one active native read at most");
      if (!Number.isSafeInteger(offset) || offset < 0 || destination.byteLength > MKV_INPUT_READ_BYTES)
        throw new RangeError("Invalid bounded read-ahead request");
      assertActive();
      if (offset >= file.size || !destination.byteLength) return 0;
      active = true;
      try {
        if (!reader || pos !== offset) {
          if (reader) { stats.seeks++; await retire("MKV read-ahead seek"); }
          assertActive();
          reader = file.slice(offset).stream().getReader({ mode: "byob" });
          stats.opened++;
          pos = offset;
        }
        if (!buffered) {
          if (pending) stats.aheadHits++;
          else start(Math.min(destination.byteLength, file.size - pos), false);
          const outcome = await pending!;
          pending = undefined;
          if ("error" in outcome) throw outcome.error;
          const { value, done } = outcome.result;
          if (done || !value?.byteLength || value.byteLength > requestBytes || value.buffer.byteLength !== MKV_INPUT_READ_BYTES)
            throw new Error("MKV read-ahead source ended before its expected bytes");
          stats.fulfilledBytes += value.byteLength;
          stats.maximumReadBytes = Math.max(stats.maximumReadBytes, value.byteLength);
          buffered = value;
        }
        assertActive();
        const count = Math.min(destination.byteLength, buffered.byteLength);
        destination.set(buffered.subarray(0, count));
        stats.deliveredBytes += count;
        pos += count;
        if (count < buffered.byteLength) buffered = buffered.subarray(count);
        else {
          slot = new Uint8Array(buffered.buffer);
          buffered = undefined;
          // Do not speculate after tiny offsets/probes, which are often
          // followed by a seek. Never hold a second slab or widen a read.
          if (destination.byteLength >= 64 * 1024 && pos < file.size)
            start(Math.min(destination.byteLength, file.size - pos), true);
        }
        return count;
      } finally { active = false; }
    },
    async close() {
      if (active) throw new Error("Cannot close with an unawaited native read");
      if (closed) return;
      closed = true;
      try { await retire("MKV read-ahead conversion finished"); }
      finally { slot = undefined; }
    },
  };
}
