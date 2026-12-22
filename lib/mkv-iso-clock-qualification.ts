import type { ConversionProfile } from "./capability-registry";
import type { MediaSourceInspection } from "./media-source-inspection";

export const ISO_CLOCK_BASE = "/engines/mkv-iso/within-mkv-iso-clock";
export const AVC_MP4_ID = "mkv-to-mp4-avc";
export const AVC_MP4_BASE = "/engines/mkv-avc-mp4/within-mkv-avc-mp4";
export const AVC_WIDE_BASE = AVC_MP4_BASE + "-wide";
export const AVC_WIDE_LIMIT = 5_388_722_601;
export const AVC_MP4_LIMIT = 5_420_421_371;
export const AVC_MP4_LARGE_THRESHOLD = 163_327_853;
export const AVC_SLOT_BYTES = 256 * 1024;

export function mkvAvcSizeProblem(
  files: readonly Pick<Blob, "size">[],
  inspections?: readonly (MediaSourceInspection | null)[] | null,
): string | null {
  for (const [i, file] of files.entries()) {
    const prefix = files.length > 1 ? "File " + (i + 1) + ": " : "";
    if (!Number.isSafeInteger(file.size) || file.size <= 0 || file.size > AVC_MP4_LIMIT)
      return prefix + "H.264 MKV to MP4 stream copy is verified up to " + AVC_MP4_LIMIT.toLocaleString("en-US") +
        " bytes per file. A 10 GB test exceeded the 250 MiB browser memory limit.";
    const source = inspections?.[i];
    if (source && needsWideAvcProbe(source)) {
      const problem = wideAvcProblem(file,source);
      if (problem) return prefix + problem;
    }
  }
  return null;
}
export const HEVC_MOV_BASE = "/engines/remux-qualification/within-mkv-hevc-mov";
export const HEVC_MP4_BASE = "/engines/remux-qualification/within-mkv-hevc-mp4";
export const HEVC_MP4_ID = "mkv-to-mp4-hevc";
export type PrivateIsoClock = "hevc-mov" | "hevc-mp4" | "hevc-mp4-packed" | "avc-baseline" | "avc-chapters";

export function privateAvcChapterPreview(profile: ConversionProfile): ConversionProfile {
  if (profile.id !== AVC_MP4_ID) return profile;
  return { ...profile, public: false, automatedTestStatus: "pending", maxTestedBytes: null,
    privateChapters: true, metadataLimitations: [
      "Private H.264/AAC test. Copies simple chapter titles and ranges only. No editions, nested markers or extra chapter tags.",
      "Excludes subtitles, attachments, artwork and unsupported metadata.",
    ] } as ConversionProfile & { privateChapters: true };
}

// Decide from a bounded inspection of this file, never a caller flag
// or the first item in a batch. FFmpeg must still verify every clock.
export function needsWideAvcProbe(source: MediaSourceInspection | null): boolean {
  return !!source?.streams?.some(s => s.avcStartup);
}

function wideAvcProblem(file: Pick<Blob,"size">, source: MediaSourceInspection) {
  if (file.size > AVC_WIDE_LIMIT)
    return "High-rate H.264 MKV to MP4 copy is limited to " + AVC_WIDE_LIMIT.toLocaleString("en-US") + " bytes per file.";
  const video = source.streams?.filter(s => s.mediaType === "video");
  const opening = video?.[0]?.avcStartup;
  if (video?.length !== 1 ||
      video[0].codec !== "H.264/AVC" || !opening || !Number.isSafeInteger(opening.blocks) ||
      opening.blocks < 1 || opening.blocks > 7 || !Number.isSafeInteger(opening.payloadBytes) ||
      opening.payloadBytes < 2 * 1024 * 1024 || opening.payloadBytes >= 5_000_000 ||
      opening.payloadBytes >= file.size)
    return "This H.264 opening is outside the verified 5 MB timing check. MP4 copy requires a single video track and verifiable frame timing.";
  return null;
}

export function isMkvIsoCopy(id: string) {
  return id === "mkv-to-mov" || id === "mkv-to-3gp" || id === AVC_MP4_ID || id === HEVC_MP4_ID;
}

export function privateHevcMp4Preview(profile: ConversionProfile): ConversionProfile {
  if (profile.id !== AVC_MP4_ID) return profile;
  return {
    ...profile, id: HEVC_MP4_ID, public: false, maxTestedBytes: null, automatedTestStatus: "pending",
    metadataLimitations: ["Private HEVC and AAC packet copy. Subtitles, chapters, attachments and unsupported tags are excluded."],
    fidelityLimitations: ["Private fragmented MP4 test. Playback requires HEVC support and track edit lists to preserve AAC startup trim."],
  };
}

export function privateHevcMovPreview(profile: ConversionProfile): ConversionProfile {
  if (profile.id !== "mkv-to-mov") return profile;
  const pending = {
    ...profile, privateHevcMov: true, public: false, maxTestedBytes: null, automatedTestStatus: "pending",
    fidelityLimitations: ["Private HEVC check only. The third consecutive save exceeded the browser memory limit."],
    metadataLimitations: [
      "Private HEVC and AAC packet copy to MOV. Subtitles, attachments, artwork, chapters and unsupported metadata are excluded.",
      "Track titles become QuickTime names. Custom website tags and the original encoder label are not retained. Players may ignore forced track flags.",
    ],
  } satisfies ConversionProfile & { privateHevcMov: true };
  return pending;
}

export function isPrivateHevcMov(profile: ConversionProfile) {
  return profile.id === "mkv-to-mov" && !profile.public && "privateHevcMov" in profile && profile.privateHevcMov === true;
}

export function requireIsoClock(requested: unknown, hostname: string, id: string, destination: string): PrivateIsoClock | false {
  const hevcMp4 = requested === "hevc-mp4" || requested === "hevc-mp4-packed";
  if (id === HEVC_MP4_ID || hevcMp4) {
    if (id !== HEVC_MP4_ID || !hevcMp4 || destination !== "handle" ||
        !["127.0.0.1","localhost","[::1]"].includes(hostname))
      throw new Error("Private HEVC MP4 requires a local HEVC test and a selected file.");
    return requested;
  }
  if ((requested === "avc-baseline" || requested === "avc-chapters") && id === AVC_MP4_ID && destination === "handle" &&
      ["127.0.0.1", "localhost", "[::1]"].includes(hostname)) return requested;
  if (id === AVC_MP4_ID && (requested !== undefined || destination !== "handle"))
    throw new Error("H.264 MP4 copy requires a selected file and its own timing engine.");
  if (requested === undefined) return false;
  if (requested !== "hevc-mov" || id !== "mkv-to-mov" || destination !== "handle" ||
      !["127.0.0.1", "localhost", "[::1]"].includes(hostname))
    throw new Error("Private HEVC validation requires a local MKV to MOV job and a selected destination.");
  return requested;
}
