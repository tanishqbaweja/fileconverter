import type { ConversionProfile } from "./capability-registry";

export const ISO_CLOCK_BASE = "/engines/mkv-iso/within-mkv-iso-clock";
export const HEVC_MOV_BASE = "/engines/remux-qualification/within-mkv-hevc-mov";
export type PrivateIsoClock = "hevc-mov";

export function isMkvIsoCopy(id: string) {
  return id === "mkv-to-mov" || id === "mkv-to-3gp";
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
  if (requested === undefined) return false;
  if (requested !== "hevc-mov" || id !== "mkv-to-mov" || destination !== "handle" ||
      !["127.0.0.1", "localhost", "[::1]"].includes(hostname))
    throw new Error("Private HEVC validation requires a local MKV to MOV job and a selected destination.");
  return requested;
}
