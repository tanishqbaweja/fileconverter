// Diagnostic transfer consumer. No media parsing or output lives in this
// worker. Each 256 KiB input buffer must be consumed before it can be reused.
type Block = { id: number; position: number; value: Uint8Array<ArrayBuffer> };
type Summary = { complete: true; sent: number; position: number; peak: number;
  waitMs: number; slots: number; capacity: number; released: true };

export function createInputFeed(reader: Worker, file: File) {
  const queue: Block[] = [];
  let next = 0, received = 0, consumed = 0, hits = 0, peakQueue = 0;
  let pending = false, closed = false, failure: Error | undefined;
  let wake: (() => void) | undefined;
  let summary: Summary | undefined;
  const stop = () => {
    if (!closed) {
      closed = true;
      reader.terminate();
      queue.length = 0;
      wake?.();
    }
  };
  const reject = () => {
    failure = new Error("Dedicated input violated the transfer contract.");
    stop();
  };
  reader.onerror = reader.onmessageerror = reject;
  reader.onmessage = ({ data }) => {
    if (closed) return;
    if (!data || summary || data.failure) return reject();
    if (data.complete) {
      if (data.sent !== next || data.position !== received || received !== file.size ||
          data.capacity !== 262144 || data.slots !== 4 || !Number.isInteger(data.peak) ||
          data.peak < 1 || data.peak > 4 || !data.released) return reject();
      summary = data;
    } else {
      const length = Math.min(262144, file.size - received);
      if (length <= 0 || queue.length >= 4 || data.id !== next || data.position !== received ||
          !(data.value instanceof Uint8Array) || data.value.byteOffset !== 0 ||
          data.value.byteLength !== length || data.value.buffer.byteLength !== 262144 ||
          !(data.value.buffer instanceof ArrayBuffer)) return reject();
      next++;
      received += length;
      queue.push(data);
      peakQueue = Math.max(peakQueue, queue.length);
    }
    wake?.();
  };
  const wait = async () => {
    if (!closed) await new Promise<void>(resolve => { wake = resolve; });
    wake = undefined;
    if (closed) throw failure ?? new Error("Dedicated input closed.");
  };
  try { reader.postMessage(file); }
  catch (error) { stop(); throw error; }
  return {
    stop,
    async read(position: number, destination: Uint8Array) {
      if (pending || closed || position !== consumed || !destination.length ||
          destination.length !== Math.min(262144, file.size - position)) throw new Error("Invalid dedicated input request.");
      pending = true;
      try {
        if (queue.length) hits++;
        else await wait();
        const block = queue.shift();
        if (!block || block.position !== position) throw new Error("Missing dedicated input.");
        destination.set(block.value);
        consumed += block.value.byteLength;
        if (!summary && (block.id + 4) * 262144 < file.size) {
          const buffer = block.value.buffer;
          reader.postMessage({ id: block.id, buffer }, [buffer]);
        }
        return destination.length;
      } finally { pending = false; }
    },
    async finish() {
      if (closed || pending || queue.length || consumed !== file.size) throw new Error("Incomplete dedicated input.");
      if (!summary) await wait();
      if (!summary) throw new Error("Missing dedicated input receipt.");
      stop();
      return { ...summary, consumed, hits, peakQueue };
    },
  };
}
