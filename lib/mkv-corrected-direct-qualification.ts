// Explicit private route variation. The affected public profile stays withheld.
export const CORRECTED_DIRECT_MKV_QUERY = "mkv-direct";
export const CORRECTED_DIRECT_MKV_WINDOW_QUERY_VALUE = "windowed";
export const CORRECTED_DIRECT_MKV_BORROW_QUERY_VALUE = "borrowed-writes";
export const CORRECTED_DIRECT_MKV_PIPELINE_QUERY_VALUE = "pipeline";
export const CORRECTED_DIRECT_MKV_PROFILE = "mkv-to-mp4";
export const CORRECTED_DIRECT_MKV_CORE = Object.freeze({
  module: "/engines/remux-qualification/mkv-header-41c4a075.mjs",
  wasm: "/engines/remux-qualification/mkv-header-41c4a075.wasm",
});
export const CORRECTED_DIRECT_MKV_WRITE_BYTES = 1024 * 1024;
export const MKV_INPUT_STREAM_BYTES = 8 * 1024 * 1024;
export const MKV_INPUT_READ_BYTES = 256 * 1024;

export function requireCorrectedDirectMkvQualification(
  requested: unknown, hostname: string, profileId: string, destinationMode: string,
): boolean {
  if (requested === undefined) return false;
  if (requested !== true || !["127.0.0.1", "localhost", "[::1]"].includes(hostname) ||
      profileId !== CORRECTED_DIRECT_MKV_PROFILE || destinationMode !== "handle") {
    throw new Error("Corrected direct MKV qualification requires localhost, MKV to MP4, and a selected file handle.");
  }
  return true;
}

export function requireCorrectedDirectMkvInputWindow(requested: unknown, correctedDirectQualification: boolean): boolean {
  if (requested === undefined) return false;
  if (requested !== true || !correctedDirectQualification)
    throw new Error("The MKV input window is restricted to the corrected localhost qualification.");
  return true;
}

export function requireCorrectedDirectMkvBorrowedWrites(requested: unknown, correctedDirectQualification: boolean, windowed: boolean): boolean {
  if (requested === undefined) return false;
  if (requested !== true || !correctedDirectQualification || windowed)
    throw new Error("Borrowed writes require the corrected localhost MKV qualification with the original input reader.");
  return true;
}

export function requireMkvOutputPipeline(requested: unknown, corrected: boolean, windowed: boolean, borrowed: boolean): boolean {
  if (requested === undefined) return false;
  if (requested !== true || !corrected || windowed || borrowed)
    throw new Error("Pipelined MKV requires the corrected localhost writer, owned output slot and original reader.");
  return true;
}
