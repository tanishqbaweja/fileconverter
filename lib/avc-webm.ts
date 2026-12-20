export const AVC_WEBM_BASE = "/engines/avc-webm/within-avc-webm-solo";
export const AVC_WEBM_LIMIT = 145_801_019;

export function isAvcWebm(id: string) {
  return id === "h264-to-webm" || id === "h264-to-webm-vp9";
}

export function avcWebmSizeProblem(files: readonly Pick<Blob, "size">[]): string | null {
  const i = files.findIndex(({ size }) => !Number.isSafeInteger(size) || size < 1 || size > AVC_WEBM_LIMIT);
  if (i < 0) return null;
  return (files.length > 1 ? `File ${i + 1}: ` : "") +
    `Raw H.264 to WebM is verified up to ${AVC_WEBM_LIMIT.toLocaleString("en-US")} bytes per file.`;
}
