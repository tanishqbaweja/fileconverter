import type { SourceStreamInspection } from "./media-source-inspection";

export const TIMED_TEXT_QUALIFICATION_INPUTS = ["mp4", "mov", "3gp"] as const;
export const MKV_SUBRIP_ID = "mkv-to-srt";
export const MKV_SUBRIP_LIMIT = 2_958_573_265;
export const TIMED_TEXT_QUALIFICATION_PROFILES = TIMED_TEXT_QUALIFICATION_INPUTS.map(input => `${input}-to-vtt`);

function isLoopback(hostname: string): boolean {
  return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "[::1]";
}

export function isTimedTextPickerQualification(hostname: string, search: string): boolean {
  if (!isLoopback(hostname)) return false;
  const query = new URLSearchParams(search);
  // Do not combine the normal picker with the fault-injection/OPFS runner.
  return !query.has("test") && query.get("timed-text-picker") === "1";
}

export function isTimedTextQualification(profileId?: string | null): boolean {
  return !!profileId && TIMED_TEXT_QUALIFICATION_PROFILES.includes(profileId);
}

export function isTimedTextTrackId(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 0xffffffff;
}

export function requireSubripSelection(value: unknown, bytes: number, destination: string): number {
  if (!Number.isSafeInteger(bytes) || bytes < 8 || bytes > MKV_SUBRIP_LIMIT)
    throw new Error("SubRip extraction requires one MKV file up to 2,958,573,265 bytes.");
  if (!isTimedTextTrackId(value)) throw new Error("Choose a SubRip track from this Matroska file.");
  if (destination !== "handle" && destination !== "opfs-test") throw new Error("SubRip extraction requires a direct destination.");
  return value;
}

export function requirePrivateTimedTextSelection(hostname: string, value: unknown, destinationMode: string): number {
  if (!isLoopback(hostname)) {
    throw new Error("Timed-text WebVTT extraction is restricted to local qualification.");
  }
  if (destinationMode !== "handle" && destinationMode !== "opfs-test") {
    throw new Error("Timed-text qualification requires a direct or owned local test destination.");
  }
  if (!isTimedTextTrackId(value)) throw new Error("Choose an explicit subtitle track.");
  return value;
}

export function timedTextTrackChoices(streams: readonly SourceStreamInspection[], matroska = false) {
  const key = matroska ? "matroskaTrackNumber" : "isoTrackId";
  const ids = new Map<number, number>();
  for (const stream of streams) {
    const id = stream[key];
    if (isTimedTextTrackId(id)) ids.set(id, (ids.get(id) ?? 0) + 1);
  }
  return streams.flatMap((stream, index) => {
    const id = stream[key];
    const supported = matroska ? stream.codec === "SubRip subtitle" : stream.isoSubtitleSampleEntry === "tx3g";
    if (stream.mediaType !== "subtitle" || !supported ||
        !isTimedTextTrackId(id) || ids.get(id) !== 1) return [];
    return [{ id, label: `Stream ${index + 1} · track ${id}${stream.languageTag ? ` · ${stream.languageTag}` : ""}` }];
  });
}
