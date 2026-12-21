import type { ConversionProfile } from "./capability-registry.ts";
import { CORRECTED_DIRECT_MKV_PROFILE } from "./mkv-corrected-direct-qualification.ts";

// A separate production build can exercise the ordinary picker with the
// candidate. No query, persisted preference or test bridge enables it.
export function localMkvPicker(enabled: boolean, location?: Pick<Location, "hostname" | "pathname" | "search">) {
  return enabled === true && !!location && location.pathname === "/" && !location.search &&
    ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname);
}

export function addMkvPickerCandidate(
  format: string, published: readonly ConversionProfile[], registry: readonly ConversionProfile[],
): readonly ConversionProfile[] {
  if (format !== "mkv") return published;
  const held = registry.find(p => p.id === CORRECTED_DIRECT_MKV_PROFILE);
  if (!held || !held.publicationHold || held.public || held.input !== format || held.output !== "mp4" ||
      held.route !== "stream-copy" || held.engine !== "ffmpeg-remux" ||
      published.some(p => p.id === held.id)) return published;
  // Never mutate the held profile, pass the historical byte ceiling to
  // the new implementation, or make it eligible for automatic selection.
  const candidate: ConversionProfile = {
    ...held, public: false, automatedTestStatus: "pending", maxTestedBytes: null,
    browserRequirements: [...new Set([...held.browserRequirements, "Web Workers", "BYOB byte streams"])],
    metadataLimitations: [
      "Copies compatible H.264 or HEVC video and AAC audio into MP4 without re-encoding.",
      "Subtitles, attachments and chapters are not copied. Other metadata may be omitted.",
      "Writes directly to the selected file. No full-size temporary copy in browser storage.",
    ],
    fidelityLimitations: [
      "Private timing-corrected writer. The Windows memory limit was exceeded on one local Chrome installation. Not approved for public use.",
    ],
  };
  return [...published, candidate];
}
