import type { ConversionProfile } from "./capability-registry";

export const ISO_CLOCK_BASE = "/engines/remux-qualification/within-mkv-iso-clock";

export function isMkvIsoCopy(id: string) {
  return id === "mkv-to-mov" || id === "mkv-to-3gp";
}

export function privateIsoClockPreview(profile: ConversionProfile): ConversionProfile {
  if (!isMkvIsoCopy(profile.id)) return profile;
  const pending = {
    ...profile, privateIsoClock: true, public: false, maxTestedBytes: null, automatedTestStatus: "pending",
    fidelityLimitations: ["Private check: retain declared AAC startup trim and verified video timestamps. Not released."],
  } satisfies ConversionProfile & { privateIsoClock: true };
  return pending;
}

export function requireIsoClock(requested: unknown, hostname: string, id: string, destination: string) {
  if (requested === undefined) return false;
  if (requested !== true || !isMkvIsoCopy(id) || destination !== "handle" ||
      !["127.0.0.1", "localhost", "[::1]"].includes(hostname))
    throw new Error("Private MKV timing validation requires a local MOV or 3GP job and a selected destination.");
  return true;
}
