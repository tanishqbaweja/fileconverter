import { conversionProfiles, isPublishedProfile } from "./capability-registry.ts";

// Limit only the measured Matroska → WebM COPY route. MP4 source and
// explicit VP8/VP9 encodes have independent engines and size evidence.
export const MKV_WEBM_COPY_ID = "mkv-to-webm-av1";
const profile = conversionProfiles.find(p => p.id === MKV_WEBM_COPY_ID && isPublishedProfile(p));
export const MKV_WEBM_COPY_LIMIT = profile?.maxTestedBytes ?? 0;

export function mkvWebmCopyProblem(files: readonly Pick<Blob, "size">[]): string | null {
  const at = files.findIndex(({ size }) => !Number.isSafeInteger(size) || size <= 0 || size > MKV_WEBM_COPY_LIMIT);
  if (at < 0) return null;
  const which = files.length > 1 ? `File ${at + 1}: ` : "";
  return which + `WebM stream copy from MKV is limited to ${MKV_WEBM_COPY_LIMIT.toLocaleString("en-US")} bytes per file. A 5.38 GB test exceeded the 250 MiB browser memory limit.`;
}
