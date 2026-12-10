// Diagnostic synthetic bytes only; this is not a media format or a converter.
export const IO_READ_BYTES = 256 * 1024;
export const IO_WRITE_BYTES = 4 * IO_READ_BYTES;
export const IO_FIXTURE_BYTES = 256 * IO_WRITE_BYTES;
export const IO_BATCH_BYTES = 4 * IO_WRITE_BYTES;
export const IO_BATCH_INTERVAL_MS = 125;
export const IO_OUTPUT_NAME = "within-test-mkv-io-control.bin";

export function newIoPatternBuffer() {
  const bytes = new Uint8Array(IO_WRITE_BYTES);
  let state = 0x68c84a9d;
  for (let i = 0; i < IO_READ_BYTES; i++) {
    state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
    bytes[i] = state & 255;
  }
  for (let offset = IO_READ_BYTES; offset < bytes.length; offset += IO_READ_BYTES)
    bytes.copyWithin(offset, 0, IO_READ_BYTES);
  return bytes;
}

export function tagIoPatternBlock(bytes, offset) {
  if (bytes.byteLength !== IO_WRITE_BYTES || !Number.isSafeInteger(offset) || offset < 0 ||
      offset % IO_WRITE_BYTES !== 0 || offset >= IO_FIXTURE_BYTES) throw new RangeError("I/O control block out of extent");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 0; at < IO_WRITE_BYTES; at += IO_READ_BYTES) {
    const block = (offset + at) / IO_READ_BYTES;
    view.setUint32(at, block, true);
    view.setUint32(at + IO_READ_BYTES - 4, block ^ 0x574c4400, true);
  }
}
