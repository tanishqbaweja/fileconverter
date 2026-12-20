import type { ConversionProfile } from "./capability-registry";

export const MKV_MPEG4_AAC_PROFILE = "mkv-to-mp4-mpeg4";
export const MKV_MPEG4_AAC_BASE = "/engines/remux-qualification/within-mkv-mpeg4";

export function qualifyMkvMpeg4Aac(requested: unknown, hostname: string, profile: string, destination: string) {
  if (requested === undefined) return false;
  if (requested !== true || !["127.0.0.1", "localhost", "[::1]"].includes(hostname) ||
      profile !== MKV_MPEG4_AAC_PROFILE || destination !== "handle")
    throw new Error("Private MPEG-4 + AAC requires a local MKV job and a selected destination.");
  return true;
}

export function privateMkvMpeg4Preview(profile: ConversionProfile): ConversionProfile {
  if (profile.id !== MKV_MPEG4_AAC_PROFILE) return profile;
  const candidate = {
    ...profile, public: false, automatedTestStatus: "pending", maxTestedBytes: null,
    privateMkvMpeg4Aac: true,
    metadataLimitations: [
      "Private check: copy AAC audio and chapters; exclude subtitles and attachments.",
      "Requires one H.264 or HEVC video stream. Other audio codecs are rejected.",
    ],
    fidelityLimitations: ["Lossy MPEG-4 Part 2 video with source timing unless frame-rate reduction is requested."],
  } satisfies ConversionProfile & { privateMkvMpeg4Aac: true };
  return candidate;
}
