import type { ConversionProfile } from "./capability-registry.ts";
import type { MediaSourceInspection } from "./media-source-inspection.ts";

export const VP9_MP4_ID = "webm-to-mp4-vp9";
export const VP9_MP4_BASE = "/engines/remux-qualification/within-webm-vp9-mp4";
export const vp9Mp4Preview: ConversionProfile = {
  id: VP9_MP4_ID, input: "webm", output: "mp4", engine: "ffmpeg-remux", route: "stream-copy",
  cpuClass: "low", memoryClass: "bounded-medium", maxTestedBytes: null, public: false, automatedTestStatus: "pending",
  browserRequirements: ["WebAssembly", "WebAssembly JSPI", "Web Workers", "BYOB byte streams", "File System Access",
    "SharedArrayBuffer", "cross-origin isolation"],
  metadataLimitations: ["Private VP9 Profile 0 and optional mono or stereo Opus packet copy. No extra tracks or chapters. Unsupported tags may be lost."],
  fidelityLimitations: ["Requires a player with VP9 and Opus in MP4 support. Direct seekable file, up to 65,536 packets per track."],
};

export function vp9Mp4Problem(source: MediaSourceInspection | null) {
  const tracks = source?.streams;
  if (source?.container !== "WebM" || !tracks || tracks.filter(t => t.mediaType === "video").length !== 1 ||
      tracks.length > 2 || !tracks.every(t => t.mediaType === "video" ? t.codec === "VP9" :
        t.mediaType === "audio" && t.codec === "Opus" && (t.channels === 1 || t.channels === 2)))
    return "This MP4 copy requires one WebM VP9 video and optional mono or stereo Opus audio.";
  return null;
}

export function requireVp9Mp4(host: string, mode: string) {
  if (mode !== "handle" || !["127.0.0.1","localhost","[::1]"].includes(host))
    throw new Error("Private WebM MP4 tests require a local selected file.");
}
