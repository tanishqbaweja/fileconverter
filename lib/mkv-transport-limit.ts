import { conversionProfiles, isPublishedProfile } from "./capability-registry.ts";

export const MKV_TRANSPORT_ID = "mkv-to-mpeg-ts";
const profile = conversionProfiles.find(p => p.id === MKV_TRANSPORT_ID && isPublishedProfile(p));
export const MKV_TRANSPORT_LIMIT = profile?.maxTestedBytes ?? 0;

export function mkvTransportSizeProblem(files: readonly Pick<Blob, "size">[]): string | null {
  const index = files.findIndex(({ size }) => !Number.isSafeInteger(size) || size <= 0 || size > MKV_TRANSPORT_LIMIT);
  if (index === -1) return null;
  const prefix = files.length > 1 ? `File ${index + 1}: ` : "";
  return prefix + `MPEG-TS copy from MKV is limited to ${MKV_TRANSPORT_LIMIT.toLocaleString("en-US")} bytes per file. A 2.96 GB test exceeded the 250 MiB browser memory limit.`;
}
