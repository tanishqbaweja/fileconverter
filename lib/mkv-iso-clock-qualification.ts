import type { ConversionProfile } from "./capability-registry";

export const ISO_CLOCK_BASE = "/engines/remux-qualification/within-mkv-iso-clock";
export const HEVC_MOV_BASE = "/engines/remux-qualification/within-mkv-hevc-mov";
export type PrivateIsoClock = true | "hevc-mov";

export function isMkvIsoCopy(id: string) {
  return id === "mkv-to-mov" || id === "mkv-to-3gp";
}

export function privateIsoClockPreview(profile: ConversionProfile): ConversionProfile {
  if (!isMkvIsoCopy(profile.id)) return profile;
  const pending = {
    ...profile, privateIsoClock: true, public: false, maxTestedBytes: null, automatedTestStatus: "pending",
    browserRequirements: [...new Set([...profile.browserRequirements, "WebAssembly JSPI", "Web Workers", "BYOB byte streams"])],
    fidelityLimitations: ["Private check: retain declared AAC startup trim and verified video timestamps. Not released."],
  } satisfies ConversionProfile & { privateIsoClock: true };
  return pending;
}

export function privateHevcMovPreview(profile: ConversionProfile): ConversionProfile {
  if (profile.id !== "mkv-to-mov") return profile;
  const pending = {
    ...privateIsoClockPreview(profile), privateHevcMov: true,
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
  if ((requested !== true && requested !== "hevc-mov") || !isMkvIsoCopy(id) ||
      (requested === "hevc-mov" && id !== "mkv-to-mov") || destination !== "handle" ||
      !["127.0.0.1", "localhost", "[::1]"].includes(hostname))
    throw new Error("Private MKV timing validation requires a local MOV or 3GP job and a selected destination.");
  return requested;
}
