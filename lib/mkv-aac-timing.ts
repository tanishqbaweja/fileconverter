import type { MediaSourceInspection } from "./media-source-inspection";

export const MAX_M4A_EDIT_TRACKS = 32;
export const MKV_AAC_BASE = "/engines/mkv-aac/within-mkv-aac";
export const isMkvAacCopy = (profileId: string) => profileId === "mkv-to-aac" || profileId === "mkv-to-m4a";
// Small MKVs benefit from avoiding startup of the larger engine. The
// general core also has a qualified fast path for sustained M4A reads.
export const needsMkvAacSpecialist = (id: string, bytes: number) =>
  id === "mkv-to-aac" || (id === "mkv-to-m4a" && bytes <= 128 * 1024 * 1024);
export type M4aTiming = { sampleRate: number; delayNs: number };

// Shared by the suggestion, the conversion plan and the worker. An empty
// list means no detected edits; null means the edit cannot be represented.
export function mkvAacTiming(source: MediaSourceInspection | null): M4aTiming[] | null {
  const audio = source?.streams?.filter(s => s.mediaType === "audio") ?? [];
  if (!audio.some(s => s.codecDelayNs !== undefined && s.codecDelayNs !== 0)) return [];
  if (audio.length > MAX_M4A_EDIT_TRACKS) return null;
  const tracks: M4aTiming[] = [];
  for (const s of audio) {
    const sampleRate = s.sampleRateHz, delayNs = s.codecDelayNs ?? 0;
    if (s.codec !== "AAC" || !sampleRate || !Number.isSafeInteger(sampleRate) || sampleRate <= 0 ||
        !Number.isSafeInteger(delayNs) || delayNs < 0 || delayNs > 1_000_000_000) return null;
    const ticks = Math.round(delayNs * sampleRate / 1e9);
    if (delayNs && (ticks < 1 || ticks > 0x7fffffff)) return null;
    tracks.push({ sampleRate, delayNs });
  }
  return tracks;
}
