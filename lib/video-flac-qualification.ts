export const VIDEO_FLAC_INPUTS = ["mkv", "mp4"] as const;
export const VIDEO_FLAC_BASE = "/engines/remux-qualification/within-video-flac";

export function isVideoFlac(id: string): boolean {
  return VIDEO_FLAC_INPUTS.some(input => id === input + "-to-mkv-flac");
}

export function qualifyVideoFlac(hostname: string, profile: string, destination: string): boolean {
  if (!isVideoFlac(profile)) return false;
  if (!["127.0.0.1", "localhost", "[::1]"].includes(hostname) || destination !== "handle")
    throw new Error("Private video with FLAC requires local qualification and a selected destination.");
  return true;
}
