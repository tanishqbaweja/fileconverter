import type { ConversionProfile } from "./capability-registry.ts";
import { CORRECTED_DIRECT_MKV_PROFILE } from "./mkv-corrected-direct-qualification.ts";
import { AVC_MP4_ID, HEVC_MP4_ID, privateHevcMp4Preview } from "./mkv-iso-clock-qualification.ts";
import type { MediaSourceInspection } from "./media-source-inspection.ts";
import { privateHevcSourceProblem } from "./media-conversion-plan.ts";

// The picked-file trial has no directory fallback or test bridge. It cannot
// inherit the AVC profile's range or silently replace a public batch route.
export function withHevcPicker(
  published: readonly ConversionProfile[], files: readonly Pick<Blob, "size">[],
  inspections: readonly (MediaSourceInspection | null)[] | null,
): readonly ConversionProfile[] {
  const avc = published.find(p => p.id === AVC_MP4_ID && p.public && !p.publicationHold &&
    p.input === "mkv" && p.output === "mp4" && p.route === "stream-copy" && p.engine === "ffmpeg-remux" &&
    p.automatedTestStatus === "passed");
  if (!avc || files.length !== 1 || inspections?.length !== 1 || !Number.isSafeInteger(files[0].size) ||
      files[0].size <= 0 || privateHevcSourceProblem(inspections[0], "MP4") ||
      published.some(p => p.id === HEVC_MP4_ID)) return published;
  const profile = privateHevcMp4Preview(avc);
  return [...published, { ...profile, metadataLimitations: [
    ...profile.metadataLimitations,
    "Writes a fragmented MP4 directly to the selected file. Expect a file about the size of the input. No re-encoding.",
    "Players may ignore forced track flags. A single track may become the default for its type.",
  ] }];
}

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
