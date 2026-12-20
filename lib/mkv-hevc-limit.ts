import { conversionProfiles, isPublishedProfile } from "./capability-registry.ts";

// Three full-source implementations failed repeat or recovery memory checks.
// Only this profile has an enforced raw-video limit. Never infer a limit
// for a different container or a different destination from these failures.
export const MKV_HEVC_ID = "mkv-to-hevc";
const profile = conversionProfiles.find(p => p.id === MKV_HEVC_ID && isPublishedProfile(p));
export const MKV_HEVC_MAX_BYTES = profile?.maxTestedBytes ?? 0;

export function mkvHevcSizeProblem(files: readonly { size: number }[]): string | null {
  const index = files.findIndex(({ size }) =>
    !Number.isSafeInteger(size) || size < 0 || size > MKV_HEVC_MAX_BYTES);
  if (index < 0) return null;
  const prefix = files.length > 1 ? `File ${index + 1}: ` : "";
  return prefix + `Raw HEVC extraction from MKV is limited to ${MKV_HEVC_MAX_BYTES.toLocaleString("en-US")} bytes per file. Larger files exceeded the 250 MiB browser memory limit in testing.`;
}
