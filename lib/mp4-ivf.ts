import type { MediaSourceInspection } from "./media-source-inspection";

export const MP4_IVF_LIMITS = { VP9: 170_007_911, AV1: 148_917_852 } as const;
export const MP4_IVF_LABEL = "IVF video only (AV1/VP9)";
export const MP4_IVF_LIMIT_LABEL = `AV1 ≤ ${MP4_IVF_LIMITS.AV1.toLocaleString("en-US")} B · VP9 ≤ ${MP4_IVF_LIMITS.VP9.toLocaleString("en-US")} B`;

export function mp4IvfCodec(source: MediaSourceInspection | null | undefined) {
  const codec = source?.streams?.find(s => s.mediaType === "video")?.codec;
  return codec === "AV1" || codec === "VP9" ? codec : null;
}

export function mp4IvfProblem(file: Pick<Blob, "size">, source: MediaSourceInspection | null | undefined) {
  const codec = mp4IvfCodec(source);
  if (!codec) return "MP4 to IVF requires AV1 or VP9 in the first video stream.";
  const limit = MP4_IVF_LIMITS[codec];
  if (!Number.isSafeInteger(file.size) || file.size <= 0 || file.size > limit)
    return codec + " video extraction to IVF is limited to MP4 files up to " + limit.toLocaleString("en-US") + " bytes.";
  return null;
}
