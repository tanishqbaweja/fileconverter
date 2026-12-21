// Experiment only: the reader owns exactly four buffers. An acknowledgement
// carries the actual backing store back; no credit means no further read.
import { readMkvMinimum } from "./mkv-minimum-read";
import { releaseMkvInputReader } from "./mkv-input-reader-lifecycle";

const capacity = 262144, slots = 4;
const scope = globalThis as unknown as DedicatedWorkerGlobalScope;
let started = false;
async function deliver(file: File) {
  if (!(file instanceof File) || !Number.isSafeInteger(file.size) || file.size <= 0)
    throw new Error("Invalid MKV reader extent.");
  const available = Array.from({ length: slots }, () => new ArrayBuffer(capacity));
  let wake: (() => void) | undefined;
  let sent = 0, returned = 0, peak = 0, position = 0, waitMs = 0;
  let failed = false;
  const reader = file.stream().getReader({ mode: "byob" });
  scope.onmessage = ({ data }) => {
    if (data?.id !== returned || returned >= sent ||
        !(data.buffer instanceof ArrayBuffer) || data.buffer.byteLength !== capacity) failed = true;
    else { available.push(data.buffer); returned++; }
    wake?.();
  };
  try {
    while (position < file.size) {
      if (!available.length) await new Promise<void>(resolve => { wake = resolve; });
      wake = undefined;
      if (failed) throw new Error("Out-of-order MKV reader acknowledgement.");
      const count = Math.min(file.size - position, capacity);
      const view = new Uint8Array(available.pop()!, 0, count);
      const start = performance.now();
      const { value, done } = await readMkvMinimum(reader, view);
      waitMs += performance.now() - start;
      if (done || !value || value.byteOffset !== 0 || value.byteLength !== count ||
          value.buffer.byteLength !== capacity) throw new Error("Short dedicated input read.");
      scope.postMessage({ id: sent++, position, value }, [value.buffer]);
      position += count;
      peak = Math.max(peak, sent - returned);
    }
    scope.onmessage = null;
  } finally {
    await releaseMkvInputReader(reader, "Dedicated input stopped");
  }
  scope.postMessage({ complete: true, sent, position, peak, waitMs, slots, capacity, released: true });
  scope.close();
}
scope.onmessage = ({ data }) => {
  if (started) throw new Error("Duplicate dedicated reader open.");
  started = true;
  void deliver(data).catch(error => {
    scope.postMessage({ failure: String(error).slice(0, 256) });
    scope.close();
  });
};
