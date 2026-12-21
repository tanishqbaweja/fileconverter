// Only for private, transferred MKV jobs. The native AVIO request and the
// remaining file extent bound the minimum. A regular JS fill loop would
// still need a new promise and buffer transfer for each short read.
type MinimumReader = {
  read(view: Uint8Array<ArrayBuffer>, options: { min: number }): Promise<ReadableStreamReadResult<Uint8Array<ArrayBuffer>>>;
};

export function readMkvMinimum(reader: ReadableStreamBYOBReader, view: Uint8Array<ArrayBuffer>) {
  if (view.byteOffset !== 0 || view.buffer.byteLength !== 262144 ||
      view.byteLength === 0 || view.byteLength > view.buffer.byteLength) {
    throw new RangeError("Invalid MKV read window.");
  }
  // The project's lib.webworker.d.ts describes only the first argument.
  return (reader as unknown as MinimumReader).read(view, { min: view.byteLength });
}
