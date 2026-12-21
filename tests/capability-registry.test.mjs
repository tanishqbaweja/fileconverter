import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { browserRemuxProfiles } from "../scripts/lib/browser-remux-profiles.mjs";
import {
  boundedAudioArtworkDisclosure,
  boundedAudioArtworkExclusions,
  conversionProfiles,
  detectFormat,
  formats,
  preferredProfileFor,
  publicProfilesFor,
} from "../lib/capability-registry.ts";

test("published route totals in README and TESTED match the registry", () => {
  const count = conversionProfiles.filter((profile) => profile.public).length;
  const readme = readFileSync("README.md", "utf8");
  const tested = readFileSync("TESTED.md", "utf8");
  const readmeCount = readme.match(/current registry publishes (\d+)\s+routes/);
  const testedCount = tested.match(/Public passed conversion profiles: \*\*(\d+)\*\*/);
  const stressCount = tested.match(
    /Public profiles with retained successful Chrome stress evidence: \*\*(\d+)\*\*/,
  );
  assert.ok(readmeCount, "README has a published route total");
  assert.ok(testedCount, "TESTED has a public route total");
  assert.ok(stressCount, "TESTED has a retained stress-evidence total");
  assert.equal(Number(readmeCount[1]), count);
  assert.equal(Number(testedCount[1]), count);
  assert.equal(Number(stressCount[1]), count);
});

test("every public MP3 and FLAC output discloses bounded artwork retention", () => {
  const artworkOutputs = conversionProfiles.filter(
    (profile) =>
      profile.public && (profile.output === "mp3" || profile.output === "flac"),
  );
  assert.ok(artworkOutputs.length > 0);
  for (const profile of artworkOutputs) {
    assert.ok(
      profile.metadataLimitations.includes(boundedAudioArtworkDisclosure),
      `${profile.id}: bounded artwork disclosure`,
    );
    assert.ok(
      profile.metadataLimitations.includes(boundedAudioArtworkExclusions),
      `${profile.id}: bounded artwork exclusions`,
    );
    assert.equal(
      profile.metadataLimitations.some(
        (limitation) =>
          limitation !== boundedAudioArtworkExclusions &&
          /artwork|embedded art|cover-art/i.test(
            limitation.replaceAll("non-artwork", ""),
          ) &&
          /excluded|not carried|not preserved|may not be retained|cannot preserve/i.test(
            limitation,
          ),
      ),
      false,
      `${profile.id}: contradictory artwork claim`,
    );
  }

  for (const profile of conversionProfiles.filter(
    (candidate) => candidate.output !== "mp3" && candidate.output !== "flac",
  )) {
    assert.equal(
      profile.metadataLimitations.includes(boundedAudioArtworkDisclosure),
      false,
      `${profile.id}: must not claim MP3/FLAC artwork support`,
    );
  }
});

test("every public FFmpeg route requires the shared cancellation bridge", () => {
  const mediaRoutes = conversionProfiles.filter(
    (profile) => profile.public && profile.engine.startsWith("ffmpeg-"),
  );
  assert.ok(mediaRoutes.length > 0);
  for (const profile of mediaRoutes) {
    assert.ok(
      profile.browserRequirements.includes("SharedArrayBuffer"),
      `${profile.id}: synchronous Wasm cancellation requires SharedArrayBuffer`,
    );
  }
});

test("registry contains no PDF input, output, or route", () => {
  assert.equal(
    formats.some(
      (format) =>
        format.id === "pdf" ||
        format.extensions.includes("pdf") ||
        format.mimeTypes.includes("application/pdf"),
    ),
    false,
  );
  assert.equal(
    conversionProfiles.some(
      (profile) => profile.input === "pdf" || profile.output === "pdf",
    ),
    false,
  );
});

test("normal selector exposes only public profiles with passed evidence", () => {
  for (const format of formats) {
    for (const profile of publicProfilesFor(format.id, false)) {
      assert.equal(profile.public, true);
      assert.equal(profile.automatedTestStatus, "passed");
      assert.equal(typeof profile.maxTestedBytes, "number");
      assert.ok(profile.maxTestedBytes > 0);
    }
  }
});

test("initial selection prefers an exact same-category stream copy", () => {
  assert.equal(
    preferredProfileFor("mkv", publicProfilesFor("mkv"))?.id,
    "mkv-to-mp4-avc",
  );
  assert.equal(
    preferredProfileFor("mp4", publicProfilesFor("mp4"))?.id,
    "mp4-to-mkv",
  );
  assert.equal(
    preferredProfileFor("ogv", publicProfilesFor("ogv"))?.id,
    "ogv-to-mkv",
  );
  assert.equal(
    preferredProfileFor("csv", publicProfilesFor("csv"))?.id,
    "csv-to-tsv",
  );
  assert.equal(
    preferredProfileFor("binary", publicProfilesFor("binary"))?.id,
    "gzip-compress",
  );
});

test("every public FFmpeg profile discloses route and metadata behavior", () => {
  const publicMedia = conversionProfiles.filter(
    (profile) => profile.public && profile.engine.startsWith("ffmpeg-"),
  );
  assert.equal(publicMedia.length, 277); // The general HEVC/MP4 writer remains withheld.
  for (const profile of publicMedia) {
    const metadata = profile.metadataLimitations.join(" ");
    const allLimitations = [
      ...profile.metadataLimitations,
      ...profile.fidelityLimitations,
    ].join(" ");
    assert.ok(
      profile.metadataLimitations.length > 0,
      `${profile.id}: metadata`,
    );
    assert.match(
      metadata,
      /metadata|tag|chapter|artwork|attachment|language|title|comment|marker|chunk|container/i,
      `${profile.id}: explicit metadata/container disclosure`,
    );
    if (profile.route === "stream-copy") {
      assert.match(
        allLimitations,
        /cop(?:y|ied)|without re-encoding|mux|wrap|extract|unchanged/i,
        `${profile.id}: stream-copy semantics`,
      );
    } else {
      assert.match(
        allLimitations,
        /decode|encod|convert|PCM|lossy|lossless|resampl/i,
        `${profile.id}: re-encode semantics`,
      );
    }
    const inputCategory = formats.find(
      (format) => format.id === profile.input,
    )?.category;
    const outputCategory = formats.find(
      (format) => format.id === profile.output,
    )?.category;
    if (
      inputCategory === "video" &&
      outputCategory === "audio" &&
      profile.route === "re-encode"
    ) {
      assert.match(metadata, /first audio|first compatible|only the first/i);
      assert.match(metadata, /video.*exclud|exclud.*video/i);
    }
    if (
      profile.engine === "ffmpeg-video" &&
      profile.input !== "h264" &&
      profile.input !== "hevc" &&
      profile.input !== "m2v"
    ) {
      assert.match(metadata, /additional|only the first/i);
    }
  }
});

test("registry keeps unqualified SVG and the changed Opus-Vorbis policy pending and hidden", () => {
  assert.deepEqual(
    conversionProfiles
      .filter((profile) => profile.automatedTestStatus === "pending")
      .map((profile) => profile.id),
    ["svg-to-png", "opus-to-ogg"],
  );
  const changed = conversionProfiles.find(profile => profile.id === "opus-to-ogg");
  assert.equal(changed.public, false); assert.equal(changed.maxTestedBytes, null);
  assert.ok(changed.metadataLimitations.some(value => value.includes("quality 7") && value.includes("pending")));
  const promoted = conversionProfiles.find(
    (profile) => profile.id === "mp4-to-webm-av1",
  );
  assert.ok(promoted);
  assert.equal(promoted.public, true);
  assert.equal(promoted.automatedTestStatus, "passed");
  assert.equal(promoted.maxTestedBytes, 170_433_726);
  assert.equal(
    publicProfilesFor("mp4").some((profile) => profile.id === promoted.id),
    true,
  );
  assert.equal(
    publicProfilesFor("mp4", true).some(
      (profile) => profile.id === promoted.id,
    ),
    true,
  );
  const failed = conversionProfiles.filter(
    (profile) => profile.automatedTestStatus === "failed",
  );
  assert.deepEqual(
    failed.map((profile) => profile.id),
    ["mkv-to-mp4", "ogv-to-amr", "mp4-to-ogv", "mkv-to-avi", "hevc-to-webm-vp9"],
  );
  for (const profile of failed) {
    assert.equal(profile.public, false);
    if (profile.id === "mkv-to-mp4") {
      assert.equal(profile.maxTestedBytes, 10_737_988_703); // Historical extent, not current qualification.
    } else if (profile.id === "mkv-to-avi") {
      assert.equal(profile.maxTestedBytes, 215_339_432);
    } else {
      assert.equal(profile.maxTestedBytes, null);
    }
  }
});

test("TXT to DOCX is public only at its measured evidence limit", () => {
  const profile = conversionProfiles.find(
    (candidate) => candidate.id === "txt-to-docx",
  );
  assert.ok(profile);
  assert.equal(profile.public, true);
  assert.equal(profile.automatedTestStatus, "passed");
  assert.equal(profile.maxTestedBytes, 67_130_000);
  assert.equal(publicProfilesFor("txt").includes(profile), true);
});

test("TXT to ODT is public only at its measured evidence limit", () => {
  const profile = conversionProfiles.find(
    (candidate) => candidate.id === "txt-to-odt",
  );
  assert.ok(profile);
  assert.equal(profile.public, true);
  assert.equal(profile.automatedTestStatus, "passed");
  assert.equal(profile.maxTestedBytes, 67_130_000);
  assert.equal(publicProfilesFor("txt").includes(profile), true);
});

test("TXT to EPUB is public only at its measured evidence limit", () => {
  const profile = conversionProfiles.find(
    (candidate) => candidate.id === "txt-to-epub",
  );
  assert.ok(profile);
  assert.equal(profile.public, true);
  assert.equal(profile.automatedTestStatus, "passed");
  assert.equal(profile.maxTestedBytes, 67_130_000);
  assert.equal(publicProfilesFor("txt").includes(profile), true);
});

test("Markdown to EPUB is public only at its measured evidence limit", () => {
  const profile = conversionProfiles.find(
    (candidate) => candidate.id === "md-to-epub",
  );
  assert.ok(profile);
  assert.equal(profile.public, true);
  assert.equal(profile.automatedTestStatus, "passed");
  assert.equal(profile.maxTestedBytes, 141_110_000);
  assert.equal(publicProfilesFor("md").includes(profile), true);
});

test("MPEG-2 elementary routes expose only their measured evidence", () => {
  const expected = new Map([
    ["m2v-to-mpeg-ts", 136_166_136],
    ["mkv-to-m2v", 136_294_704],
    ["mp4-to-m2v", 136_284_917],
    ["mov-to-m2v", 136_284_843],
    ["avi-to-m2v", 136_465_056],
    ["mpeg-ts-to-m2v", 142_273_136],
  ]);
  for (const [id, maxTestedBytes] of expected) {
    const profile = conversionProfiles.find((candidate) => candidate.id === id);
    assert.ok(profile, `missing ${id}`);
    assert.equal(profile.public, true);
    assert.equal(profile.automatedTestStatus, "passed");
    assert.equal(profile.maxTestedBytes, maxTestedBytes);
  }
});

test("M4V elementary routes expose only their measured evidence", () => {
  const expected = new Map([
    ["m4v-to-mp4", 179_609_473],
    ["mkv-to-m4v", 180_576_319],
    ["mp4-to-m4v", 179_625_218],
    ["mov-to-m4v", 179_625_169],
    ["avi-to-m4v", 179_650_578],
    ["3gp-to-m4v", 173_294_378],
  ]);
  for (const [id, maxTestedBytes] of expected) {
    const profile = conversionProfiles.find((candidate) => candidate.id === id);
    assert.ok(profile, `missing ${id}`);
    assert.equal(profile.public, true);
    assert.equal(profile.automatedTestStatus, "passed");
    assert.equal(profile.maxTestedBytes, maxTestedBytes);
  }
});

test("compatible WebM stream copy is public after its measured evidence passes", () => {
  const profile = conversionProfiles.find(
    (candidate) => candidate.id === "mkv-to-webm-av1",
  );
  assert.ok(profile);
  assert.equal(profile.automatedTestStatus, "passed");
  assert.equal(profile.maxTestedBytes, 222_942_211);
  assert.match(profile.metadataLimitations.join(" "), /AV1, VP8, or VP9/);
  assert.equal(
    publicProfilesFor("mkv").some(
      (candidate) => candidate.id === "mkv-to-webm-av1",
    ),
    true,
  );
});

test("IVF extraction exposes only bounded AV1, VP8, and VP9 video copy routes", () => {
  const ivf = formats.find((candidate) => candidate.id === "ivf");
  assert.ok(ivf);
  assert.deepEqual(ivf.extensions, ["ivf"]);
  assert.deepEqual(ivf.mimeTypes, ["video/x-ivf"]);

  for (const input of ["mkv", "webm"]) {
    const profile = conversionProfiles.find(
      (candidate) => candidate.id === `${input}-to-ivf`,
    );
    assert.ok(profile, `missing ${input}-to-ivf`);
    assert.equal(profile.output, "ivf");
    assert.equal(profile.route, "stream-copy");
    assert.equal(profile.engine, "ffmpeg-remux");
    assert.equal(profile.automatedTestStatus, "passed");
    assert.ok(profile.maxTestedBytes > 0);
    assert.match(
      profile.metadataLimitations.join(" "),
      /first non-attached video stream must be AV1, VP8, or VP9/i,
    );
    assert.match(
      profile.metadataLimitations.join(" "),
      /Audio, subtitles, attachments, data, additional video streams, chapters/i,
    );
    assert.match(profile.fidelityLimitations.join(" "), /byte-for-byte/i);
    assert.match(profile.fidelityLimitations.join(" "), /temporal-delimiter/i);
  }
});

test("IVF input exposes only browser-validated packet-copy routes", () => {
  for (const [id, output] of [
    ["ivf-to-webm", "webm-av1"],
    ["ivf-to-mkv", "mkv"],
  ]) {
    const profile = conversionProfiles.find((candidate) => candidate.id === id);
    assert.ok(profile, `missing ${id}`);
    assert.equal(profile.input, "ivf");
    assert.equal(profile.output, output);
    assert.equal(profile.route, "stream-copy");
    assert.equal(profile.engine, "ffmpeg-remux");
    assert.equal(profile.public, true);
    assert.equal(profile.automatedTestStatus, "passed");
    assert.equal(profile.maxTestedBytes, 169_519_329);
    assert.match(profile.metadataLimitations.join(" "), /one video stream/i);
    assert.match(profile.fidelityLimitations.join(" "), /temporal-delimiter/i);
  }
  assert.deepEqual(
    publicProfilesFor("ivf")
      .filter((profile) => profile.input === "ivf")
      .map((profile) => profile.id),
    ["ivf-to-webm", "ivf-to-mkv"],
  );
});

test("compatible OGV stream copy is public after its measured evidence passes", () => {
  const profile = conversionProfiles.find(
    (candidate) => candidate.id === "mkv-to-ogv",
  );
  assert.ok(profile);
  assert.equal(profile.automatedTestStatus, "passed");
  assert.equal(profile.maxTestedBytes, 136_906_650);
  assert.equal(profile.route, "stream-copy");
  assert.equal(
    profile.metadataLimitations.some((limitation) =>
      limitation.includes("Theora video with optional Vorbis audio"),
    ),
    true,
  );
  assert.equal(
    publicProfilesFor("mkv").some((candidate) => candidate.id === profile.id),
    true,
  );
});

test("AMR-WB decode routes are public after bounded large-file evidence passes", () => {
  for (const profileId of [
    "amr-wb-to-wav",
    "amr-wb-to-flac",
    "amr-wb-to-mp3",
    "amr-wb-to-aiff",
    "amr-wb-to-opus",
    "amr-wb-to-aac",
    "amr-wb-to-ogg",
    "amr-wb-to-wma",
  ]) {
    const profile = conversionProfiles.find(
      (candidate) => candidate.id === profileId,
    );
    assert.ok(profile);
    assert.equal(profile.automatedTestStatus, "passed");
    assert.equal(profile.maxTestedBytes, 137_420_809);
    assert.equal(profile.public, true);
  }
});

test("container MP3 extraction is public after its measured evidence passes", () => {
  const expected = new Map([
    ["mkv", 181_340_062],
    ["mp4", 181_344_111],
    ["mov", 181_344_078],
    ["avi", 182_803_272],
    ["mpeg-ts", 185_645_300],
    ["flv", 181_377_794],
  ]);
  for (const [input, maxTestedBytes] of expected) {
    const id = `${input}-to-mp3`;
    const profile = conversionProfiles.find((candidate) => candidate.id === id);
    assert.ok(profile, `missing ${id}`);
    assert.equal(profile.automatedTestStatus, "passed");
    assert.equal(profile.maxTestedBytes, maxTestedBytes);
    assert.equal(
      publicProfilesFor(input).some((candidate) => candidate.id === id),
      true,
    );
  }
});

test("container AAC extraction is public only at its measured evidence limit", () => {
  const measuredBytes = {
    mkv: 2_958_573_265,
    mp4: 146_854_557,
    mov: 146_854_612,
    "3gp": 146_854_456,
    "mpeg-ts": 150_441_548,
    flv: 146_903_486,
  };
  for (const [input, bytes] of Object.entries(measuredBytes)) {
    const id = `${input}-to-aac`;
    const profile = conversionProfiles.find((candidate) => candidate.id === id);
    assert.ok(profile, `missing ${id}`);
    assert.equal(profile.automatedTestStatus, "passed");
    assert.equal(profile.maxTestedBytes, bytes);
    assert.equal(
      publicProfilesFor(input).some((candidate) => candidate.id === id),
      true,
    );
  }
});

test("every profile references registered formats", () => {
  const ids = new Set(formats.map((format) => format.id));
  for (const profile of conversionProfiles) {
    assert.ok(ids.has(profile.input), `missing input ${profile.input}`);
    assert.ok(ids.has(profile.output), `missing output ${profile.output}`);
  }
});

test("Ogg-family container extraction is public at its measured evidence limit", () => {
  const measuredBytes = new Map([
    ["mkv-to-ogg", 222_125_242],
    ["webm-to-ogg", 222_124_822],
    ["ogv-to-ogg", 137_218_662],
    ["mkv-to-opus", 222_942_211],
    ["webm-to-opus", 222_941_314],
  ]);
  for (const [id, bytes] of measuredBytes) {
    const profile = conversionProfiles.find((candidate) => candidate.id === id);
    assert.ok(profile, `missing ${id}`);
    assert.equal(profile.automatedTestStatus, "passed");
    assert.equal(profile.maxTestedBytes, bytes);
    assert.equal(
      publicProfilesFor(profile.input).some((candidate) => candidate.id === id),
      true,
    );
  }
});

test("container HEVC extraction is public only at its measured evidence limit", () => {
  for (const id of [
    "mkv-to-hevc",
    "mp4-to-hevc",
    "mov-to-hevc",
    "mpeg-ts-to-hevc",
  ]) {
    const profile = conversionProfiles.find((candidate) => candidate.id === id);
    assert.ok(profile, `missing ${id}`);
    assert.equal(profile.automatedTestStatus, "passed");
    assert.ok(profile.maxTestedBytes >= 128 * 1024 * 1024);
    assert.equal(
      publicProfilesFor(profile.input).some((candidate) => candidate.id === id),
      true,
    );
  }
});

test("Matroska copy routes are public only at their measured evidence limits", () => {
  const measuredBytes = new Map([
    ["mp4-to-mkv", 147_136_623],
    ["mov-to-mkv", 147_136_647],
    ["3gp-to-mkv", 146_854_522],
    ["mpeg-ts-to-mkv", 150_441_548],
    ["flv-to-mkv", 146_903_539],
    ["avi-to-mkv", 159_500_442],
    ["webm-to-mkv", 222_941_314],
    ["ogv-to-mkv", 137_218_662],
  ]);
  for (const [id, maxTestedBytes] of measuredBytes) {
    const profile = conversionProfiles.find((candidate) => candidate.id === id);
    assert.ok(profile, `missing ${id}`);
    assert.equal(profile.automatedTestStatus, "passed");
    assert.equal(profile.maxTestedBytes, maxTestedBytes);
    assert.equal(
      publicProfilesFor(profile.input).some((candidate) => candidate.id === id),
      true,
    );
  }
});

test("container MPEG-TS copy routes are public only at their measured evidence limits", () => {
  const measuredBytes = new Map([
    ["mkv-to-mpeg-ts", 147_131_071],
    ["mp4-to-mpeg-ts", 147_136_623],
    ["mov-to-mpeg-ts", 147_136_646],
    ["3gp-to-mpeg-ts", 146_854_522],
    ["flv-to-mpeg-ts", 146_903_539],
    ["avi-to-mpeg-ts", 159_500_442],
  ]);
  for (const [id, maxTestedBytes] of measuredBytes) {
    const profile = conversionProfiles.find((candidate) => candidate.id === id);
    assert.ok(profile, `missing ${id}`);
    assert.equal(profile.automatedTestStatus, "passed");
    assert.equal(profile.maxTestedBytes, maxTestedBytes);
    assert.equal(
      profile.metadataLimitations.some((limitation) =>
        id === "avi-to-mpeg-ts"
          ? limitation.includes("AVI stream language tags") &&
            limitation.includes("without re-encoding")
          : limitation.includes("stream language tags") &&
            limitation.includes("color fields are preserved"),
      ),
      true,
      `${id}: MPEG-TS retention disclosure`,
    );
    assert.equal(
      publicProfilesFor(profile.input).some((candidate) => candidate.id === id),
      true,
    );
  }
});

test("container 3GP copy routes are public only at their measured evidence limits", () => {
  const measuredBytes = new Map([
    ["mkv-to-3gp", 163_327_853],
    ["mp4-to-3gp", 147_136_621],
    ["mov-to-3gp", 147_136_645],
    ["mpeg-ts-to-3gp", 150_441_548],
    ["flv-to-3gp", 146_903_539],
  ]);
  for (const [id, maxTestedBytes] of measuredBytes) {
    const profile = conversionProfiles.find((candidate) => candidate.id === id);
    assert.ok(profile, `missing ${id}`);
    assert.equal(profile.automatedTestStatus, "passed");
    assert.equal(profile.maxTestedBytes, maxTestedBytes);
    assert.equal(
      profile.metadataLimitations.some((limitation) =>
        limitation.includes("marks its first compatible track as default"),
      ),
      true,
      `${id}: 3GP forced-default disclosure`,
    );
    assert.equal(
      publicProfilesFor(profile.input).some((candidate) => candidate.id === id),
      true,
    );
  }
});

test("container MOV copy routes are public only at their measured evidence limits", () => {
  const measuredBytes = new Map([
    ["mkv-to-mov", 163_327_853],
    ["mp4-to-mov", 147_136_624],
    ["3gp-to-mov", 146_854_522],
    ["mpeg-ts-to-mov", 150_441_548],
    ["flv-to-mov", 146_903_539],
  ]);
  for (const [id, maxTestedBytes] of measuredBytes) {
    const profile = conversionProfiles.find((candidate) => candidate.id === id);
    assert.ok(profile, `missing ${id}`);
    assert.equal(profile.automatedTestStatus, "passed");
    assert.equal(profile.maxTestedBytes, maxTestedBytes);
    assert.equal(
      profile.metadataLimitations.some((limitation) =>
        limitation.includes("marks its first compatible track as default"),
      ),
      true,
      `${id}: MOV forced-default disclosure`,
    );
    assert.equal(
      publicProfilesFor(profile.input).some((candidate) => candidate.id === id),
      true,
    );
  }
});

test("container FLV copy routes are public only at their measured evidence limits", () => {
  const measuredBytes = new Map([
    ["mkv-to-flv", 147_131_070],
    ["mp4-to-flv", 147_136_622],
    ["mov-to-flv", 147_136_646],
    ["3gp-to-flv", 146_854_522],
    ["mpeg-ts-to-flv", 150_441_548],
    ["avi-to-flv", 145_328_774],
  ]);
  for (const [id, maxTestedBytes] of measuredBytes) {
    const profile = conversionProfiles.find((candidate) => candidate.id === id);
    assert.ok(profile, `missing ${id}`);
    assert.equal(profile.automatedTestStatus, "passed");
    assert.equal(profile.maxTestedBytes, maxTestedBytes);
    assert.equal(
      profile.metadataLimitations.some((limitation) =>
        id === "avi-to-flv"
          ? limitation.includes("AVI language tags") &&
            limitation.includes("explicitly excluded")
          : limitation.includes("supported title metadata are preserved"),
      ),
      true,
      `${id}: FLV title retention disclosure`,
    );
    assert.equal(
      publicProfilesFor(profile.input).some((candidate) => candidate.id === id),
      true,
    );
  }
});

test("ASS output routes are public only at their measured evidence limits", () => {
  for (const [id, maxTestedBytes] of [
    ["srt-to-ass", 67_327_792],
    ["vtt-to-ass", 73_788_904],
  ]) {
    const profile = conversionProfiles.find((candidate) => candidate.id === id);
    assert.ok(profile, `missing ${id}`);
    assert.equal(profile.automatedTestStatus, "passed");
    assert.equal(profile.maxTestedBytes, maxTestedBytes);
    assert.equal(
      publicProfilesFor(profile.input).some((candidate) => candidate.id === id),
      true,
    );
  }
});

test("every FFmpeg profile is declared by the reproducible Wasm manifest or its pinned browser bindings", () => {
  const bytes = readFileSync("public/engines/remux/build-manifest.json");
  const build = readFileSync("media/ffmpeg/build-remux.sh");
  const manifest = JSON.parse(bytes);
  const bindings = browserRemuxProfiles(bytes, build, conversionProfiles);
  assert.deepEqual([...bindings], ["3gp-to-m4v", "mp4-to-ivf"]);
  const [mobile, ivf] = JSON.parse(readFileSync("media/ffmpeg/browser-remux-profiles.json")).bindings;
  assert.deepEqual(ivf, { profileId: "mp4-to-ivf", sourceProfile: "mp4-to-webm-av1",
    writerProfile: "mkv-to-ivf", module: "within-remux", demuxer: "mov", muxer: "ivf",
    bitstreamFilters: ["av1_frame_merge", "vp9_superframe"], nativeProfile: 38 });
  assert.match(readFileSync("workers/conversion.worker.ts", "utf8"),
    /profileId === "mkv-to-ivf" \|\| profileId === "mp4-to-ivf" \|\| profileId === "webm-to-ivf"\s+\? 38\b/);
  assert.match(readFileSync("media/ffmpeg/within_remux.c", "utf8"), /const int ivf_output = profile == 38;/);
  assert.deepEqual(mobile, { profileId: "3gp-to-m4v", sourceProfile: "3gp-to-h264",
    writerProfile: "mp4-to-m4v", module: "within-remux", demuxer: "mov", muxer: "m4v",
    parser: "mpeg4video", nativeProfile: 15 });
  assert.match(readFileSync("workers/conversion.worker.ts", "utf8"),
    /profileId === "3gp-to-m4v" \|\|\s+profileId === "avi-to-m4v"\s+\? 15\b/);
  assert.throws(() => browserRemuxProfiles(bytes, Buffer.concat([build, Buffer.from(" ")]), conversionProfiles));
  assert.throws(() => browserRemuxProfiles(bytes, build,
    conversionProfiles.map(p => p.id === mobile.profileId ? { ...p, route: "re-encode" } : p)));
  const specialist = readFileSync("public/engines/mkv-avc-mp4/build-manifest.json");
  assert.equal(createHash("sha256").update(specialist).digest("hex"), "ca6bae2d1fda8c6d11ddc53337d40826c8ee8ac0fa32b23954884a740f1256c9");
  assert.deepEqual(JSON.parse(specialist).profiles, ["mkv-to-mp4-avc"]);
  const declared = new Set([...manifest.profiles, ...bindings, ...JSON.parse(specialist).profiles]);
  for (const profile of conversionProfiles.filter((candidate) =>
    candidate.engine.startsWith("ffmpeg-"),
  )) {
    assert.ok(declared.has(profile.id), `manifest missing ${profile.id}`);
  }
  assert.ok(manifest.maximumWasmMemoryBytes <= 128 * 1024 * 1024);
  assert.equal(manifest.largeFileMemfs, false);
  assert.equal(manifest.outstandingWrites, 1);
  assert.equal(
    manifest.currentWrapperSourceSha256,
    createHash("sha256")
      .update(readFileSync("media/ffmpeg/within_remux.c"))
      .digest("hex"),
  );
  assert.equal(
    manifest.matroskaArtworkSourcePatchSha256,
    createHash("sha256")
      .update(
        readFileSync("media/ffmpeg/patches/matroska-artwork-source.patch"),
      )
      .digest("hex"),
  );
  assert.equal(
    manifest.ffmpegAviIndexPatchSha256,
    createHash("sha256")
      .update(readFileSync("media/ffmpeg/patches/avi-bounded-index.patch"))
      .digest("hex"),
  );
  assert.deepEqual(manifest.matroskaArtworkOptions, {
    supportedImageCodecs: ["mjpeg", "png"],
    maximumImages: 8,
    maximumBytesPerImage: 4 * 1024 * 1024,
    maximumTotalBytes: 8 * 1024 * 1024,
    maximumDimension: 4096,
    maximumPixelsPerImage: 16 * 1024 * 1024,
    representation: "matroska-attachment",
    packetCopyWithoutImageDecode: true,
  });
  assert.deepEqual(manifest.modules, [
    {
      name: "within-remux",
      wasmPthreadPoolSize: 0,
      videoCodecThreads: 1,
      profiles: [
        "stream-copy",
        "audio",
        "aiff-audio",
        "amr-audio",
        "amr-wb-input",
        "mp3-audio",
        "aac-audio",
        "opus-audio",
        "vorbis-audio",
        "h264-extract",
        "hevc-extract",
        "mpeg2-extract",
        "mpeg2-wrap",
        "mpegts-copy",
        "threegp-copy",
        "mov-copy",
        "flv-copy",
        "ogv-copy",
        "avi-copy",
        "ivf-extract",
        "ivf-input-copy",
        "m4v-extract",
        "m4v-wrap",
        "compatible-webm-copy",
        "matroska-copy",
        "mp3-extract",
        "aac-extract",
        "ogg-audio-extract",
        "m4a-aac-transcode",
        "amr-extract",
        "hevc-to-webm-vp9",
      ],
    },
    {
      name: "within-direct",
      wasmPthreadPoolSize: 0,
      videoCodecThreads: 1,
      avioOutputBufferBytes: 1024 * 1024,
      initialWasmMemoryBytes: 24 * 1024 * 1024,
      maximumWasmMemoryBytes: 64 * 1024 * 1024,
      wasmGrowthStepBytes: 4 * 1024 * 1024,
      routeSpecialized: true,
      enabledDemuxers: ["matroska"],
      enabledMuxers: ["mp4"],
      enabledParsers: ["aac", "h264", "hevc"],
      enabledBitstreamFilters: ["aac_adtstoasc"],
      profiles: ["mkv-to-mp4-direct-save"],
    },
    {
      name: "within-mpeg4",
      wasmPthreadPoolSize: 4,
      videoCodecThreads: 2,
      profiles: ["mkv-to-mp4-mpeg4", "m2v-to-mp4-mpeg4"],
    },
    {
      name: "within-webm",
      wasmPthreadPoolSize: 8,
      videoCodecThreads: 4,
      profiles: [
        "mkv-to-webm",
        "mp4-to-webm",
        "mov-to-webm",
        "3gp-to-webm",
        "mpeg-ts-to-webm",
        "flv-to-webm",
        "avi-to-webm",
        "ogv-to-webm",
        "m2v-to-webm",
        "h264-to-webm",
      ],
    },
    {
      name: "within-vp9",
      wasmPthreadPoolSize: 8,
      videoCodecThreads: 4,
      profiles: [
        "mkv-to-webm-vp9",
        "mp4-to-webm-vp9",
        "mov-to-webm-vp9",
        "3gp-to-webm-vp9",
        "mpeg-ts-to-webm-vp9",
        "flv-to-webm-vp9",
        "avi-to-webm-vp9",
        "ogv-to-webm-vp9",
        "m2v-to-webm-vp9",
        "h264-to-webm-vp9",
      ],
    },
    {
      name: "within-webm-quality",
      wasmPthreadPoolSize: 4,
      videoCodecThreads: 2,
      profiles: [
        "higher-quality-vp8",
        "higher-quality-vp9",
        "hevc-to-webm",
      ],
    },
    {
      name: "within-theora",
      wasmPthreadPoolSize: 0,
      videoCodecThreads: 1,
      profiles: ["avi-to-ogv", "mp4-to-ogv", "m2v-to-ogv"],
    },
    {
      name: "within-aiff",
      wasmPthreadPoolSize: 0,
      videoCodecThreads: 1,
      initialWasmMemoryBytes: 16 * 1024 * 1024,
      maximumWasmMemoryBytes: 32 * 1024 * 1024,
      wasmGrowthStepBytes: 4 * 1024 * 1024,
      entrypoint: "within_aiff",
      sourceSha256: "a542881bee3e4cd407f61be87d284fabe6a9ab7b70d2c1db63e542f745395814",
      profiles: ["m4a-to-aiff"],
    },
  ]);
  assert.ok(manifest.enabledEncoders.includes("libvpx_vp9"));
  assert.ok(manifest.enabledDemuxers.includes("h264"));
  assert.ok(manifest.enabledDemuxers.includes("hevc"));
  assert.ok(manifest.enabledDemuxers.includes("m4v"));
  assert.ok(manifest.enabledDemuxers.includes("ivf"));
  assert.ok(manifest.enabledMuxers.includes("h264"));
  assert.ok(manifest.enabledMuxers.includes("hevc"));
  assert.ok(manifest.enabledMuxers.includes("mpeg2video"));
  assert.ok(manifest.enabledMuxers.includes("m4v"));
  assert.ok(manifest.enabledMuxers.includes("matroska"));
  assert.ok(manifest.enabledMuxers.includes("mp3"));
  assert.ok(manifest.enabledMuxers.includes("adts"));
  assert.ok(manifest.enabledMuxers.includes("ogg"));
  assert.ok(manifest.enabledMuxers.includes("avi"));
  assert.ok(manifest.enabledMuxers.includes("aiff"));
  assert.ok(manifest.enabledMuxers.includes("amr"));
  assert.ok(manifest.enabledDecoders.includes("amrwb"));
  assert.ok(manifest.enabledEncoders.includes("pcm_s16be"));
  assert.ok(manifest.enabledEncoders.includes("libopencore_amrnb"));
  assert.ok(manifest.enabledEncoders.includes("libmp3lame"));
  assert.ok(manifest.enabledEncoders.includes("libtheora"));
  assert.equal(manifest.libtheoraVersion, "1.2.0");
  assert.equal(
    manifest.directSourcePatchSha256,
    createHash("sha256")
      .update(readFileSync("media/ffmpeg/patches/direct-source-79e4db.patch"))
      .digest("hex"),
  );
  assert.deepEqual(manifest.mp3EncoderOptions, {
    compressionLevel: 9,
    preservedSpeechSampleRates: [8000, 16000],
    monoBitRatesBySampleRate: { 8000: 32000, 16000: 64000, default: 128000 },
    stereoBitRate: 192000,
    selectableBitRates: [64000, 96000, 128000, 192000, 256000, 320000],
    selectableSampleRates: [32000, 44100, 48000],
    selectableChannels: [1, 2],
    zeroSelectsCertifiedAutomaticPolicy: true,
  });
  assert.ok(manifest.enabledEncoders.includes("libopus"));
  assert.equal(manifest.opencoreAmrVersion, "0.1.6");
  assert.equal(
    manifest.opencoreAmrSourceSha256,
    "483eb4061088e2b34b358e47540b5d495a96cd468e361050fae615b1809dc4a1",
  );
  assert.ok(manifest.licenses.includes("OpenCORE AMR Apache-2.0"));
  assert.equal(manifest.lameVersion, "4.0");
  assert.equal(
    manifest.lameSourceSha256,
    "3df5124d5ad3a98312ffd7ba6a9b36230e4f8a3e66d3ce0f425e336c32d216eb",
  );
  assert.ok(manifest.licenses.includes("LAME LGPL-2.0-or-later"));
  assert.equal(manifest.opusVersion, "1.6.1");
  assert.equal(
    manifest.opusSourceSha256,
    "6ffcb593207be92584df15b32466ed64bbec99109f007c82205f0194572411a1",
  );
  assert.ok(manifest.licenses.includes("libopus BSD-3-Clause"));
});

test("every BZIP2 profile is declared by its fixed-memory Wasm manifest", () => {
  const manifest = JSON.parse(
    readFileSync("public/engines/bzip2/build-manifest.json", "utf8"),
  );
  const profiles = conversionProfiles.filter(
    (profile) =>
      profile.engine === "bzip2-wasm" ||
      (profile.engine === "archive-codec-pipeline" &&
        (profile.input === "tar-bz2" || profile.output === "tar-bz2")) ||
      (profile.engine === "compression-codec-pipeline" &&
        (profile.input === "bzip2" || profile.output === "bzip2")),
  );
  assert.deepEqual(
    profiles.map((profile) => profile.id),
    manifest.profiles,
  );
  assert.equal(manifest.bzip2Version, "1.0.8");
  assert.equal(manifest.initialWasmMemoryBytes, 8 * 1024 * 1024);
  assert.equal(manifest.maximumWasmMemoryBytes, 8 * 1024 * 1024);
  assert.equal(manifest.inputBufferBytes, 256 * 1024);
  assert.equal(manifest.outputBufferBytes, 64 * 1024);
  assert.equal(manifest.outstandingWrites, 1);
  assert.equal(manifest.compressionBlockSize100k, 1);
});

test("every XZ profile is declared by its fixed-memory Wasm manifest", () => {
  const manifest = JSON.parse(
    readFileSync("public/engines/xz/build-manifest.json", "utf8"),
  );
  const profiles = conversionProfiles.filter(
    (profile) =>
      profile.engine === "xz-wasm" ||
      (profile.engine === "archive-codec-pipeline" &&
        (profile.input === "tar-xz" || profile.output === "tar-xz")) ||
      (profile.engine === "compression-codec-pipeline" &&
        (profile.input === "xz" || profile.output === "xz")),
  );
  assert.deepEqual(
    profiles.map((profile) => profile.id),
    manifest.profiles,
  );
  assert.equal(manifest.xzVersion, "5.8.3");
  assert.equal(manifest.initialWasmMemoryBytes, 48 * 1024 * 1024);
  assert.equal(manifest.maximumWasmMemoryBytes, 48 * 1024 * 1024);
  assert.equal(manifest.decoderMemoryLimitBytes, 32 * 1024 * 1024);
  assert.equal(manifest.inputBufferBytes, 256 * 1024);
  assert.equal(manifest.outputBufferBytes, 64 * 1024);
  assert.equal(manifest.outstandingWrites, 1);
  assert.equal(manifest.compressionPreset, 0);
  assert.equal(manifest.integrityCheck, "CRC64");
});

test("the TAR.XZ to 7Z route uses its compact fixed-memory decoder manifest", () => {
  const manifest = JSON.parse(
    readFileSync("public/engines/xz-decoder/build-manifest.json", "utf8"),
  );
  assert.deepEqual(manifest.profiles, ["tar-xz-to-sevenzip"]);
  assert.equal(manifest.engine, "within-xz-decoder");
  assert.equal(manifest.variant, "decoder-only");
  assert.equal(manifest.xzVersion, "5.8.3");
  assert.equal(manifest.initialWasmMemoryBytes, 24 * 1024 * 1024);
  assert.equal(manifest.maximumWasmMemoryBytes, 24 * 1024 * 1024);
  assert.equal(manifest.decoderMemoryLimitBytes, 16 * 1024 * 1024);
  assert.equal(manifest.inputBufferBytes, 256 * 1024);
  assert.equal(manifest.outputBufferBytes, 64 * 1024);
  assert.equal(manifest.outstandingWrites, 1);
});

test("every 7Z profile is declared by its fixed-memory Wasm manifest", () => {
  const manifest = JSON.parse(
    readFileSync("public/engines/archive7z/build-manifest.json", "utf8"),
  );
  const profiles = conversionProfiles.filter(
    (profile) => profile.engine === "libarchive7z-wasm",
  );
  assert.deepEqual(
    profiles.map((profile) => profile.id),
    manifest.profiles,
  );
  assert.equal(manifest.libarchiveVersion, "3.8.9");
  assert.equal(manifest.initialWasmMemoryBytes, 56 * 1024 * 1024);
  assert.equal(manifest.maximumWasmMemoryBytes, 56 * 1024 * 1024);
  assert.equal(manifest.inputBufferBytes, 256 * 1024);
  assert.equal(manifest.outputBufferBytes, 64 * 1024);
  assert.equal(manifest.outstandingWrites, 1);
  assert.equal(manifest.maximumEntries, 10_000);
  assert.equal(manifest.nameTableSlots, 32_768);
  assert.equal(manifest.maximumExpansionRatio, 100);
  assert.equal(manifest.sequentialUnknownLengthUstarInput, true);
});

test("every TIFF profile is declared by its fixed-memory Wasm manifest", () => {
  const manifest = JSON.parse(
    readFileSync("public/engines/tiff/build-manifest.json", "utf8"),
  );
  const profiles = conversionProfiles.filter(
    (profile) => profile.engine === "libtiff-wasm",
  );
  assert.deepEqual(
    profiles.map((profile) => profile.id),
    manifest.profiles,
  );
  assert.equal(manifest.libtiffVersion, "4.7.2");
  assert.equal(manifest.libpngVersion, "1.6.58");
  assert.equal(manifest.zlibVersion, "1.3.2");
  assert.equal(manifest.libjpegTurboVersion, "3.1.4.1");
  assert.equal(manifest.initialWasmMemoryBytes, 40 * 1024 * 1024);
  assert.equal(manifest.maximumWasmMemoryBytes, 40 * 1024 * 1024);
  assert.equal(manifest.inputBufferBytes, 256 * 1024);
  assert.equal(manifest.outputBufferBytes, 64 * 1024);
  assert.equal(manifest.maximumStripBytes, 4 * 1024 * 1024);
  assert.equal(manifest.maximumDecodedBlockBytes, 4 * 1024 * 1024);
  assert.equal(manifest.maximumTileStripeBytes, 4 * 1024 * 1024);
  assert.equal(manifest.maximumTransposedStripeBytes, 16 * 1024 * 1024);
  assert.equal(manifest.maximumPages, 1_000);
  assert.equal(manifest.maximumAggregateDecodedBytes, 64 * 1024 ** 3);
  assert.deepEqual(manifest.readCompressions, [
    "none",
    "packbits",
    "lzw",
    "deflate",
    "jpeg",
  ]);
  assert.deepEqual(manifest.readOrientations, [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(manifest.outstandingWrites, 1);
});

test("multipage TIFF ZIP is public only at its measured evidence limit", () => {
  const profile = conversionProfiles.find(
    (candidate) => candidate.id === "tiff-to-zip",
  );
  assert.ok(profile);
  assert.equal(profile.automatedTestStatus, "passed");
  assert.equal(profile.maxTestedBytes, 50_374_456);
  assert.equal(
    publicProfilesFor("tiff").some(
      (candidate) => candidate.id === "tiff-to-zip",
    ),
    true,
  );
});

test("the public JPEG XL profile matches its fixed-memory Wasm manifest", () => {
  const manifest = JSON.parse(
    readFileSync("public/engines/jxl/build-manifest.json", "utf8"),
  );
  const profiles = conversionProfiles.filter(
    (profile) => profile.engine === "libjxl-wasm",
  );
  assert.deepEqual(
    profiles.map((profile) => profile.id),
    manifest.profiles,
  );
  assert.equal(manifest.libjxlVersion, "0.12.0");
  assert.equal(
    manifest.libjxlCommit,
    "a7a9c787341cf703dede03c2009fa460cae5e5df",
  );
  assert.equal(manifest.libpngVersion, "1.6.58");
  assert.equal(manifest.zlibVersion, "1.3.2");
  assert.equal(
    manifest.skcmsCommit,
    "96d9171c94b937a1b5f0293de7309ac16311b722",
  );
  assert.equal(manifest.initialWasmMemoryBytes, 112 * 1024 * 1024);
  assert.equal(manifest.maximumWasmMemoryBytes, 112 * 1024 * 1024);
  assert.equal(manifest.decoderAllocationLimitBytes, 102 * 1024 * 1024);
  assert.equal(manifest.inputReadBytes, 256 * 1024);
  assert.equal(manifest.inputWindowBytes, 1024 * 1024);
  assert.equal(manifest.outputWriteBytes, 64 * 1024);
  assert.equal(manifest.maximumPixels, 8_388_608);
  assert.equal(manifest.maximumStripeBytes, 16 * 1024 * 1024);
  assert.equal(manifest.maximumAnimationFrameDecodedBytes, 16 * 1024 * 1024);
  assert.equal(manifest.maximumFrames, 1_000);
  assert.equal(manifest.maximumAggregateDecodedBytes, 64 * 1024 ** 3);
  assert.equal(manifest.maximumAggregateExpansionRatio, 1_000);
  assert.equal(manifest.animationFramePngCompressionLevel, 1);
  assert.equal(manifest.outstandingWrites, 1);
  assert.equal(profiles[0].maxTestedBytes, 630_393);
  assert.equal(profiles[0].automatedTestStatus, "passed");
  assert.equal(profiles[0].public, true);
  assert.equal(profiles[1].id, "jxl-to-zip");
  assert.equal(profiles[1].maxTestedBytes, 1_315_111);
  assert.equal(profiles[1].automatedTestStatus, "passed");
  assert.equal(profiles[1].public, true);
  assert.equal(
    publicProfilesFor("jxl").some((profile) => profile.id === "jxl-to-png"),
    true,
  );
  assert.equal(
    publicProfilesFor("jxl", true).some(
      (profile) => profile.id === "jxl-to-png",
    ),
    true,
  );
  assert.equal(
    publicProfilesFor("jxl").some((profile) => profile.id === "jxl-to-zip"),
    true,
  );
});

test("the public JPEG XL output profiles match their fixed-memory encoder manifest", () => {
  const manifest = JSON.parse(
    readFileSync("public/engines/jxl-encoder/build-manifest.json", "utf8"),
  );
  const profiles = conversionProfiles.filter(
    (profile) => profile.engine === "libjxl-encoder-wasm",
  );
  assert.deepEqual(
    profiles.map((profile) => profile.id),
    manifest.profiles,
  );
  assert.deepEqual(manifest.profiles, [
    "png-to-jxl",
    "jpeg-to-jxl",
    "webp-to-jxl",
    "gif-to-jxl",
    "avif-to-jxl",
    "bmp-to-jxl",
  ]);
  assert.equal(manifest.libjxlVersion, "0.12.0");
  assert.equal(
    manifest.libjxlCommit,
    "a7a9c787341cf703dede03c2009fa460cae5e5df",
  );
  assert.equal(manifest.initialWasmMemoryBytes, 56 * 1024 * 1024);
  assert.equal(manifest.maximumWasmMemoryBytes, 56 * 1024 * 1024);
  assert.equal(manifest.encoderAllocationLimitBytes, 44 * 1024 * 1024);
  assert.equal(manifest.pixelCallbackLimitBytes, 16 * 1024 * 1024);
  assert.equal(manifest.inputReadBytes, 256 * 1024);
  assert.equal(manifest.maximumBmpRowBytes, 32 * 1024);
  assert.equal(manifest.outputWriteBytes, 64 * 1024);
  assert.equal(manifest.maximumOutputBytes, 128 * 1024 * 1024);
  assert.equal(manifest.maximumPixels, 8_388_608);
  assert.equal(manifest.maximumFrames, 1_000);
  assert.equal(manifest.maximumAggregateDecodedBytes, 64 * 1024 ** 3);
  assert.equal(manifest.maximumAggregateExpansionRatio, 1_000);
  assert.equal(manifest.outstandingWrites, 1);
  assert.equal(manifest.threads, 1);
  assert.equal(manifest.encoding, "lossless");
  assert.equal(manifest.effort, 1);
  assert.equal(manifest.animationTicksPerSecond, 1_000_000);
  assert.equal(manifest.reusedAnimationFrameBuffer, true);
  for (const profile of profiles) {
    assert.equal(profile.automatedTestStatus, "passed");
    assert.equal(profile.public, true);
    assert.ok(profile.maxTestedBytes > 0);
  }
  const bmp = profiles.find((profile) => profile.id === "bmp-to-jxl");
  assert.deepEqual(bmp?.browserRequirements, [
    "WebAssembly",
    "Web Workers",
    "File System Access",
  ]);
});

test("the public AVIF output profiles match their split fixed-memory encoder manifest", () => {
  const manifest = JSON.parse(
    readFileSync(
      new URL(
        "../public/engines/avif-encoder/build-manifest.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  assert.equal(manifest.initialWasmMemoryBytes, 80 * 1024 * 1024);
  assert.equal(manifest.maximumWasmMemoryBytes, 80 * 1024 * 1024);
  assert.equal(manifest.animatedInitialWasmMemoryBytes, 88 * 1024 * 1024);
  assert.equal(manifest.animatedMaximumWasmMemoryBytes, 88 * 1024 * 1024);
  assert.equal(manifest.maximumPixels, 786_432);
  assert.equal(manifest.outstandingWrites, 1);
  assert.deepEqual(
    [...manifest.profiles].sort(),
    [
      "png-to-avif",
      "jpeg-to-avif",
      "webp-to-avif",
      "gif-to-avif",
      "bmp-to-avif",
    ].sort(),
  );
  for (const id of manifest.profiles) {
    const profile = conversionProfiles.find((candidate) => candidate.id === id);
    assert.ok(profile, `missing ${id}`);
    assert.equal(profile.engine, "libaom-avif-encoder-wasm");
    assert.equal(profile.automatedTestStatus, "passed");
    assert.equal(profile.public, true);
    assert.ok(profile.maxTestedBytes > 0);
  }
});

test("the public animated AVIF profile matches its fixed-memory Wasm manifest", () => {
  const manifest = JSON.parse(
    readFileSync("public/engines/avif/build-manifest.json", "utf8"),
  );
  const profiles = conversionProfiles.filter(
    (profile) => profile.engine === "libavif-wasm",
  );
  assert.deepEqual(
    profiles.map((profile) => profile.id),
    manifest.profiles,
  );
  assert.equal(manifest.libavifVersion, "1.4.1");
  assert.equal(manifest.libaomVersion, "3.13.2");
  assert.equal(manifest.ffmpegVersion, "8.1.2");
  assert.equal(manifest.libpngVersion, "1.6.58");
  assert.equal(manifest.zlibVersion, "1.3.2");
  assert.equal(manifest.initialWasmMemoryBytes, 40 * 1024 * 1024);
  assert.equal(manifest.maximumWasmMemoryBytes, 40 * 1024 * 1024);
  assert.equal(manifest.inputReadBytes, 256 * 1024);
  assert.equal(manifest.outputWriteBytes, 64 * 1024);
  assert.equal(manifest.maximumPixels, 8_388_608);
  assert.equal(manifest.maximumFrameSurfaceBytes, 16 * 1024 * 1024);
  assert.equal(manifest.maximumFrames, 1_000);
  assert.equal(manifest.maximumAggregateDecodedBytes, 64 * 1024 ** 3);
  assert.equal(manifest.maximumAggregateExpansionRatio, 1_000);
  assert.equal(manifest.pngCompressionLevel, 1);
  assert.equal(manifest.outstandingWrites, 1);
  assert.equal(profiles[0].maxTestedBytes, 23_391);
  assert.equal(profiles[0].automatedTestStatus, "passed");
  assert.equal(profiles[0].public, true);
});

test("the SVG profile is declared by its pinned bounded Wasm manifest", () => {
  const manifest = JSON.parse(
    readFileSync("public/engines/svg/build-manifest.json", "utf8"),
  );
  const profiles = conversionProfiles.filter(
    (profile) => profile.engine === "svg-browser",
  );
  assert.deepEqual(
    profiles.map((profile) => profile.id),
    manifest.profiles,
  );
  assert.equal(manifest.resvgWasmVersion, "2.6.2");
  assert.equal(manifest.wasmBytes, 2_478_606);
  assert.equal(
    manifest.wasmSha256,
    "22bf6e9f9a100d972da0411a69c5ba504367fc1fa87b3b64e3f35e53926d2d70",
  );
  assert.equal(manifest.maximumInputBytes, 4 * 1024 * 1024);
  assert.equal(manifest.maximumOutputBytes, 64 * 1024 * 1024);
  assert.equal(manifest.maximumPixels, 8_388_608);
  assert.equal(manifest.maximumElements, 10_000);
  assert.equal(manifest.maximumEffectPixels, 6_000_000);
  assert.equal(manifest.maximumFilters, 1);
  assert.equal(manifest.maximumMasks, 1);
  assert.equal(manifest.maximumFilterReferences, 1);
  assert.equal(manifest.maximumMaskReferences, 1);
  assert.equal(manifest.maximumFilterPrimitives, 8);
  assert.equal(manifest.outputWriteChunkBytes, 256 * 1024);
  assert.equal(manifest.outstandingWrites, 1);
});

test("compound archives and mainstream images are detected by filename", () => {
  assert.equal(
    detectFormat({ name: "backup.tar.gz", type: "application/gzip" }),
    "tar-gz",
  );
  assert.equal(
    detectFormat({ name: "backup.TAR.BZ2", type: "application/x-bzip2" }),
    "tar-bz2",
  );
  assert.equal(detectFormat({ name: "payload.BZ2", type: "" }), "bzip2");
  assert.equal(
    detectFormat({ name: "backup.TAR.XZ", type: "application/x-xz" }),
    "tar-xz",
  );
  assert.equal(detectFormat({ name: "payload.XZ", type: "" }), "xz");
  assert.equal(detectFormat({ name: "backup.7Z", type: "" }), "sevenzip");
  assert.equal(detectFormat({ name: "scan.TIFF", type: "" }), "tiff");
  assert.equal(detectFormat({ name: "photo.JXL", type: "" }), "jxl");
  assert.ok(
    publicProfilesFor("bzip2", true).some(
      (profile) => profile.id === "bzip2-decompress",
    ),
  );
  assert.ok(
    publicProfilesFor("xz", true).some(
      (profile) => profile.id === "xz-decompress",
    ),
  );
  assert.ok(
    publicProfilesFor("zip").some((profile) => profile.id === "zip-to-tar-gz"),
  );
  assert.ok(
    publicProfilesFor("sevenzip").some(
      (profile) => profile.id === "sevenzip-to-tar-gz",
    ),
  );
  assert.ok(
    publicProfilesFor("sevenzip").some(
      (profile) => profile.id === "sevenzip-to-tar-bz2",
    ),
  );
  assert.ok(
    publicProfilesFor("sevenzip").some(
      (profile) => profile.id === "sevenzip-to-tar-xz",
    ),
  );
  assert.ok(
    publicProfilesFor("sevenzip").some(
      (profile) => profile.id === "sevenzip-to-zip",
    ),
  );
  assert.ok(
    publicProfilesFor("tar-gz").some(
      (profile) => profile.id === "tar-gz-to-zip",
    ),
  );
  assert.equal(detectFormat({ name: "photo.JPG", type: "" }), "jpeg");
  assert.equal(detectFormat({ name: "still.webp", type: "" }), "webp");
  assert.equal(detectFormat({ name: "animation.GIF", type: "" }), "gif");
  assert.equal(detectFormat({ name: "animation.APNG", type: "" }), "png");
  assert.equal(detectFormat({ name: "legacy-video.OGM", type: "" }), "ogv");
  assert.equal(detectFormat({ name: "elementary.M2V", type: "" }), "m2v");
  assert.equal(detectFormat({ name: "elementary.AVC", type: "" }), "h264");
  assert.equal(detectFormat({ name: "elementary.H265", type: "" }), "hevc");
  assert.deepEqual(
    publicProfilesFor("h264", true)
      .filter(
        (profile) => profile.input === "h264" || profile.output === "h264",
      )
      .map((profile) => profile.id),
    ["h264-to-mp4", "h264-to-webm", "h264-to-webm-vp9"],
  );
  assert.deepEqual(
    publicProfilesFor("h264")
      .filter((profile) => profile.input === "h264")
      .map((profile) => profile.id),
    ["h264-to-mp4", "h264-to-webm", "h264-to-webm-vp9"],
  );
  assert.deepEqual(
    publicProfilesFor("hevc")
      .filter((profile) => profile.input === "hevc")
      .map((profile) => profile.id),
    ["hevc-to-webm"],
  );
  const hevcVp9 = conversionProfiles.find(
    (profile) => profile.id === "hevc-to-webm-vp9",
  );
  assert.ok(hevcVp9);
  assert.equal(hevcVp9.public, false);
  assert.equal(hevcVp9.automatedTestStatus, "failed");
  assert.equal(hevcVp9.maxTestedBytes, null);
  assert.equal(detectFormat({ name: "audio.ADTS", type: "" }), "aac");
  assert.equal(detectFormat({ name: "legacy-audio.WMA", type: "" }), "wma");
  assert.equal(detectFormat({ name: "voice-note.AMR", type: "" }), "amr");
  assert.deepEqual(
    conversionProfiles
      .filter((profile) => profile.input === "amr" || profile.output === "amr")
      .map((profile) => profile.id)
      .sort(),
    [
      "3gp-to-amr",
      "aac-to-amr",
      "aiff-to-amr",
      "amr-to-aac",
      "amr-to-aiff",
      "amr-to-flac",
      "amr-to-mp3",
      "amr-to-ogg",
      "amr-to-opus",
      "amr-to-wav",
      "avi-to-amr",
      "flac-to-amr",
      "flv-to-amr",
      "m4a-to-amr",
      "mkv-to-amr",
      "mov-to-amr",
      "mp3-to-amr",
      "mp4-to-amr",
      "mpeg-ts-to-amr",
      "ogg-to-amr",
      "ogv-to-amr",
      "opus-to-amr",
      "wav-to-amr",
      "webm-to-amr",
      "wma-to-amr",
    ],
  );
  assert.ok(
    publicProfilesFor("amr").some((profile) => profile.id === "amr-to-wav"),
  );
  for (const profile of conversionProfiles.filter(
    (candidate) => candidate.output === "amr",
  )) {
    const failedContainerRoute = profile.id === "ogv-to-amr";
    assert.equal(
      profile.automatedTestStatus,
      failedContainerRoute ? "failed" : "passed",
    );
    assert.equal(profile.public, !failedContainerRoute);
    if (failedContainerRoute) assert.equal(profile.maxTestedBytes, null);
    else assert.ok(profile.maxTestedBytes > 0);
    assert.ok(
      profile.fidelityLimitations.some((limitation) =>
        limitation.includes("8 kHz mono"),
      ),
    );
    assert.equal(
      publicProfilesFor(profile.input).some(
        (candidate) => candidate.id === profile.id,
      ),
      !failedContainerRoute,
    );
  }
  assert.deepEqual(
    conversionProfiles
      .filter(
        (profile) => profile.output === "mp3" && profile.route === "re-encode",
      )
      .map((profile) => profile.id)
      .sort(),
    [
      "3gp-to-mp3",
      "aac-to-mp3",
      "aiff-to-mp3",
      "amr-to-mp3",
      "amr-wb-to-mp3",
      "flac-to-mp3",
      "m4a-to-mp3",
      "ogg-to-mp3",
      "ogv-to-mp3",
      "opus-to-mp3",
      "wav-to-mp3",
      "webm-to-mp3",
      "wma-to-mp3",
    ],
  );
  for (const profile of conversionProfiles.filter(
    (candidate) =>
      candidate.output === "mp3" && candidate.route === "re-encode",
  )) {
    assert.equal(profile.automatedTestStatus, "passed");
    assert.equal(profile.public, true);
    assert.ok(profile.maxTestedBytes >= 128 * 1024 * 1024);
    assert.equal(publicProfilesFor(profile.input).includes(profile), true);
    assert.equal(
      publicProfilesFor(profile.input, true).includes(profile),
      true,
    );
  }
  const certifiedContainerLossyRoutes = new Map([
    ["mp4-to-opus", 145_729_798],
    ["mov-to-opus", 145_729_853],
    ["mpeg-ts-to-opus", 149_289_672],
    ["flv-to-opus", 145_778_223],
    ["avi-to-opus", 159_500_442],
    ["ogv-to-opus", 137_218_662],
    ["mp4-to-ogg", 145_729_798],
    ["mov-to-ogg", 145_729_853],
    ["mpeg-ts-to-ogg", 149_289_672],
    ["flv-to-ogg", 145_778_223],
    ["avi-to-ogg", 159_500_442],
  ]);
  for (const profile of conversionProfiles.filter((candidate) =>
    certifiedContainerLossyRoutes.has(candidate.id),
  )) {
    assert.equal(profile.automatedTestStatus, "passed");
    assert.equal(profile.public, true);
    assert.equal(
      profile.maxTestedBytes,
      certifiedContainerLossyRoutes.get(profile.id),
    );
    assert.equal(publicProfilesFor(profile.input).includes(profile), true);
    assert.equal(
      publicProfilesFor(profile.input, true).includes(profile),
      true,
    );
  }
  assert.equal(
    conversionProfiles.filter((candidate) =>
      certifiedContainerLossyRoutes.has(candidate.id),
    ).length,
    certifiedContainerLossyRoutes.size,
  );
  const certifiedContainerM4aRoutes = new Map([
    ["avi-to-m4a", 159_500_442],
    ["ogv-to-m4a", 137_218_662],
    ["webm-to-m4a", 222_941_314],
  ]);
  for (const [profileId, testedBytes] of certifiedContainerM4aRoutes) {
    const profile = conversionProfiles.find(
      (candidate) => candidate.id === profileId,
    );
    assert.equal(profile?.route, "re-encode");
    assert.equal(profile?.automatedTestStatus, "passed");
    assert.equal(profile?.public, true);
    assert.equal(profile?.maxTestedBytes, testedBytes);
    assert.equal(publicProfilesFor(profile.input).includes(profile), true);
  }
  assert.deepEqual(
    conversionProfiles
      .filter(
        (profile) => profile.output === "aac" && profile.route === "re-encode",
      )
      .map((profile) => profile.id)
      .sort(),
    [
      "aiff-to-aac",
      "amr-to-aac",
      "amr-wb-to-aac",
      "avi-to-aac",
      "flac-to-aac",
      "m4a-to-aac",
      "mp3-to-aac",
      "ogg-to-aac",
      "ogv-to-aac",
      "opus-to-aac",
      "wav-to-aac",
      "webm-to-aac",
      "wma-to-aac",
    ],
  );
  for (const profile of conversionProfiles.filter(
    (candidate) =>
      candidate.output === "aac" && candidate.route === "re-encode",
  )) {
    assert.equal(profile.automatedTestStatus, "passed");
    assert.equal(profile.public, true);
    assert.ok(profile.maxTestedBytes >= 35 * 1024 * 1024);
    assert.equal(publicProfilesFor(profile.input).includes(profile), true);
    assert.equal(
      publicProfilesFor(profile.input, true).includes(profile),
      true,
    );
  }
  assert.equal(
    formats.find((format) => format.id === "wma")?.extensions[0],
    "wma",
  );
  assert.deepEqual(
    conversionProfiles
      .filter((profile) => profile.input === "wma" || profile.output === "wma")
      .map((profile) => profile.id)
      .sort(),
    [
      "3gp-to-wma",
      "aac-to-wma",
      "aiff-to-wma",
      "amr-wb-to-wma",
      "avi-to-wma",
      "flac-to-wma",
      "flv-to-wma",
      "m4a-to-wma",
      "mkv-to-wma",
      "mov-to-wma",
      "mp3-to-wma",
      "mp4-to-wma",
      "mpeg-ts-to-wma",
      "ogg-to-wma",
      "ogv-to-wma",
      "opus-to-wma",
      "wav-to-wma",
      "webm-to-wma",
      "wma-to-aac",
      "wma-to-aiff",
      "wma-to-amr",
      "wma-to-flac",
      "wma-to-mp3",
      "wma-to-ogg",
      "wma-to-opus",
      "wma-to-wav",
    ],
  );
  assert.ok(
    publicProfilesFor("wma").some((profile) => profile.id === "wma-to-wav"),
  );
  assert.ok(
    publicProfilesFor("wav").some((profile) => profile.id === "wav-to-wma"),
  );
  const certifiedStandaloneWmaRoutes = new Map([
    ["m4a-to-wma", 140_941_469],
    ["aac-to-wma", 134_367_785],
    ["amr-wb-to-wma", 137_420_809],
    ["mp3-to-wma", 136_002_312],
    ["aiff-to-wma", 201_600_102],
    ["ogg-to-wma", 144_431_506],
    ["opus-to-wma", 147_964_541],
  ]);
  for (const [profileId, testedBytes] of certifiedStandaloneWmaRoutes) {
    const profile = conversionProfiles.find(
      (candidate) => candidate.id === profileId,
    );
    assert.equal(profile?.automatedTestStatus, "passed");
    assert.equal(profile?.maxTestedBytes, testedBytes);
    assert.equal(profile?.public, true);
    assert.equal(
      publicProfilesFor(profile?.input ?? "wma").some(
        (candidate) => candidate.id === profileId,
      ),
      true,
    );
    assert.equal(
      publicProfilesFor(profile?.input ?? "wma", true).some(
        (candidate) => candidate.id === profileId,
      ),
      true,
    );
  }
  const certifiedContainerWmaRoutes = new Map([
    ["mkv", 146_855_294],
    ["mp4", 146_854_557],
    ["mov", 146_854_612],
    ["3gp", 146_854_456],
    ["mpeg-ts", 150_441_548],
    ["flv", 146_903_486],
    ["avi", 159_500_442],
    ["ogv", 137_218_662],
    ["webm", 222_941_314],
  ]);
  for (const [input, testedBytes] of certifiedContainerWmaRoutes) {
    const profile = conversionProfiles.find(
      (candidate) => candidate.id === `${input}-to-wma`,
    );
    assert.equal(profile?.automatedTestStatus, "passed");
    assert.equal(profile?.maxTestedBytes, testedBytes);
    assert.equal(profile?.public, true);
    assert.equal(
      publicProfilesFor(input).some(
        (candidate) => candidate.id === profile?.id,
      ),
      true,
    );
  }
  assert.deepEqual(
    ["aiff", "ogg", "opus"].map((input) =>
      publicProfilesFor(input).some(
        (profile) => profile.id === `${input}-to-flac`,
      ),
    ),
    [true, true, true],
  );
  assert.deepEqual(
    conversionProfiles
      .filter((profile) => profile.output === "aiff")
      .map((profile) => profile.id)
      .sort(),
    [
      "3gp-to-aiff",
      "aac-to-aiff",
      "amr-to-aiff",
      "amr-wb-to-aiff",
      "avi-to-aiff",
      "flac-to-aiff",
      "flv-to-aiff",
      "m4a-to-aiff",
      "mkv-to-aiff",
      "mov-to-aiff",
      "mp3-to-aiff",
      "mp4-to-aiff",
      "mpeg-ts-to-aiff",
      "ogg-to-aiff",
      "ogv-to-aiff",
      "opus-to-aiff",
      "wav-to-aiff",
      "webm-to-aiff",
      "wma-to-aiff",
    ],
  );
  assert.ok(
    publicProfilesFor("mp3").some((profile) => profile.id === "mp3-to-aiff"),
  );
  const certifiedContainerAiffRoutes = new Map([
    ["mkv", 146_855_294],
    ["mp4", 146_854_557],
    ["mov", 146_854_612],
    ["mpeg-ts", 150_441_548],
    ["flv", 146_903_486],
    ["avi", 159_500_442],
    ["ogv", 137_218_662],
    ["webm", 222_941_314],
  ]);
  for (const profile of conversionProfiles.filter(
    (candidate) => candidate.output === "aiff",
  )) {
    assert.equal(profile.automatedTestStatus, "passed");
    assert.equal(profile.public, true);
    assert.ok(profile.maxTestedBytes > 0);
    if (certifiedContainerAiffRoutes.has(profile.input)) {
      assert.equal(
        profile.maxTestedBytes,
        certifiedContainerAiffRoutes.get(profile.input),
      );
    }
    assert.equal(
      publicProfilesFor(profile.input).some(
        (candidate) => candidate.id === profile.id,
      ),
      true,
    );
  }
  for (const output of ["wav", "flac", "amr", "mp3", "aac"]) {
    const profile = conversionProfiles.find(
      (candidate) => candidate.id === `webm-to-${output}`,
    );
    assert.ok(profile, `missing webm-to-${output}`);
    assert.equal(profile.automatedTestStatus, "passed");
    assert.equal(profile.maxTestedBytes, 222_941_314);
    assert.equal(profile.public, true);
    assert.equal(publicProfilesFor("webm").includes(profile), true);
  }
  assert.equal(
    detectFormat({ name: "lossless.M4A", type: "audio/mp4" }),
    "m4a",
  );
  assert.equal(
    formats.find((format) => format.id === "alac")?.extensions[0],
    "m4a",
  );
  assert.ok(
    publicProfilesFor("wav", true).some(
      (profile) => profile.id === "wav-to-alac",
    ),
  );
  assert.equal(detectFormat({ name: "photo.avif", type: "" }), "avif");
  assert.equal(detectFormat({ name: "vector.SVG", type: "" }), "svg");
  assert.equal(detectFormat({ name: "legacy.BMP", type: "" }), "bmp");
  assert.equal(detectFormat({ name: "application.ICO", type: "" }), "ico");
  assert.ok(
    publicProfilesFor("png").some((profile) => profile.id === "png-to-ico"),
  );
  assert.ok(
    publicProfilesFor("bmp").some((profile) => profile.id === "bmp-to-ico"),
  );
  assert.equal(detectFormat({ name: "records.json", type: "" }), "json");
  assert.equal(detectFormat({ name: "document.xml", type: "" }), "xml");
  assert.equal(detectFormat({ name: "report.DOCX", type: "" }), "docx");
  assert.ok(
    publicProfilesFor("docx").some((profile) => profile.id === "docx-to-txt"),
  );
  assert.equal(detectFormat({ name: "ledger.XLSX", type: "" }), "xlsx");
  assert.ok(
    publicProfilesFor("xlsx", true).some(
      (profile) => profile.id === "xlsx-to-csv",
    ),
  );
  assert.equal(detectFormat({ name: "briefing.PPTX", type: "" }), "pptx");
  assert.ok(
    publicProfilesFor("pptx", true).some(
      (profile) => profile.id === "pptx-to-txt",
    ),
  );
  assert.equal(detectFormat({ name: "report.ODT", type: "" }), "odt");
  assert.equal(detectFormat({ name: "ledger.ODS", type: "" }), "ods");
  assert.equal(detectFormat({ name: "briefing.ODP", type: "" }), "odp");
  assert.equal(detectFormat({ name: "clip.MOV", type: "" }), "mov");
  assert.ok(
    publicProfilesFor("mov").some((profile) => profile.id === "mov-to-mp4"),
  );
  assert.ok(
    publicProfilesFor("mov").some((profile) => profile.id === "mov-to-m4a"),
  );
  assert.ok(
    publicProfilesFor("mov").some((profile) => profile.id === "mov-to-wav"),
  );
  assert.equal(detectFormat({ name: "mobile.3GPP", type: "" }), "3gp");
  assert.ok(
    publicProfilesFor("3gp").some((profile) => profile.id === "3gp-to-mp4"),
  );
  assert.ok(
    publicProfilesFor("3gp").some((profile) => profile.id === "3gp-to-m4a"),
  );
  assert.ok(
    publicProfilesFor("3gp").some((profile) => profile.id === "3gp-to-wav"),
  );
  const certifiedThreeGpAmrRoutes = [
    "3gp-to-amr",
    "3gp-to-aiff",
    "3gp-to-mp3",
    "3gp-to-opus",
    "3gp-to-ogg",
  ];
  const certifiedThreeGpAmrExtraction = conversionProfiles.find(
    (profile) => profile.id === "3gp-to-amr",
  );
  assert.equal(certifiedThreeGpAmrExtraction?.route, "stream-copy");
  assert.equal(certifiedThreeGpAmrExtraction?.automatedTestStatus, "passed");
  assert.equal(certifiedThreeGpAmrExtraction?.public, true);
  assert.equal(certifiedThreeGpAmrExtraction?.maxTestedBytes, 156_907_373);
  assert.deepEqual(
    publicProfilesFor("3gp", true)
      .filter((profile) => certifiedThreeGpAmrRoutes.includes(profile.id))
      .map((profile) => profile.id),
    certifiedThreeGpAmrRoutes,
  );
  for (const profileId of certifiedThreeGpAmrRoutes) {
    const profile = publicProfilesFor("3gp").find(
      (candidate) => candidate.id === profileId,
    );
    assert.equal(profile?.automatedTestStatus, "passed");
    assert.equal(profile?.maxTestedBytes, 156_907_373);
    assert.equal(profile?.public, true);
  }
  assert.deepEqual(
    publicProfilesFor("3gp", true)
      .filter(
        (profile) => profile.output === "webm" || profile.output === "webm-vp9",
      )
      .map((profile) => profile.id),
    ["3gp-to-webm", "3gp-to-webm-vp9"],
  );
  assert.equal(detectFormat({ name: "broadcast.M2TS", type: "" }), "mpeg-ts");
  assert.ok(
    publicProfilesFor("mpeg-ts").some(
      (profile) => profile.id === "mpeg-ts-to-mp4",
    ),
  );
  assert.ok(
    publicProfilesFor("mpeg-ts").some(
      (profile) => profile.id === "mpeg-ts-to-m4a",
    ),
  );
  assert.ok(
    publicProfilesFor("mpeg-ts").some(
      (profile) => profile.id === "mpeg-ts-to-wav",
    ),
  );
  assert.deepEqual(
    publicProfilesFor("mpeg-ts", true)
      .filter(
        (profile) => profile.output === "webm" || profile.output === "webm-vp9",
      )
      .map((profile) => profile.id),
    ["mpeg-ts-to-webm", "mpeg-ts-to-webm-vp9"],
  );
  assert.equal(detectFormat({ name: "legacy.F4V", type: "" }), "flv");
  assert.ok(
    publicProfilesFor("flv").some((profile) => profile.id === "flv-to-mp4"),
  );
  assert.ok(
    publicProfilesFor("flv").some((profile) => profile.id === "flv-to-m4a"),
  );
  assert.ok(
    publicProfilesFor("flv").some((profile) => profile.id === "flv-to-wav"),
  );
  assert.deepEqual(
    publicProfilesFor("flv", true)
      .filter(
        (profile) => profile.output === "webm" || profile.output === "webm-vp9",
      )
      .map((profile) => profile.id),
    ["flv-to-webm", "flv-to-webm-vp9"],
  );
  assert.equal(detectFormat({ name: "legacy.DIVX", type: "" }), "avi");
  assert.ok(
    publicProfilesFor("avi").some((profile) => profile.id === "avi-to-mp4"),
  );
  assert.ok(
    publicProfilesFor("avi").some((profile) => profile.id === "avi-to-wav"),
  );
  assert.deepEqual(
    publicProfilesFor("avi")
      .filter(
        (profile) => profile.output === "webm" || profile.output === "webm-vp9",
      )
      .map((profile) => profile.id),
    ["avi-to-webm", "avi-to-webm-vp9"],
  );
  for (const input of ["mkv", "mp4", "mov", "3gp", "mpeg-ts", "flv"]) {
    assert.ok(
      publicProfilesFor(input).some(
        (profile) => profile.id === `${input}-to-flac`,
      ),
    );
  }
  for (const input of ["mkv", "mp4", "mov", "3gp", "mpeg-ts", "flv"]) {
    assert.ok(
      publicProfilesFor(input).some(
        (profile) => profile.id === `${input}-to-h264`,
      ),
    );
  }
  for (const input of ["avi", "ogv"]) {
    assert.ok(
      publicProfilesFor(input).some(
        (profile) => profile.id === `${input}-to-flac`,
      ),
    );
  }
  assert.ok(
    publicProfilesFor("odt").some((profile) => profile.id === "odt-to-txt"),
  );
  assert.ok(
    publicProfilesFor("ods").some((profile) => profile.id === "ods-to-csv"),
  );
  assert.ok(
    publicProfilesFor("odp").some((profile) => profile.id === "odp-to-txt"),
  );
  assert.ok(
    publicProfilesFor("csv").some((profile) => profile.id === "csv-to-json"),
  );
  assert.ok(
    publicProfilesFor("tsv").some((profile) => profile.id === "tsv-to-json"),
  );
  assert.ok(
    publicProfilesFor("json").some((profile) => profile.id === "json-to-csv"),
  );
  assert.ok(
    publicProfilesFor("json").some((profile) => profile.id === "json-to-tsv"),
  );
  assert.equal(detectFormat({ name: "book.EPUB", type: "" }), "epub");
  assert.ok(
    publicProfilesFor("epub").some((profile) => profile.id === "epub-to-txt"),
  );
  assert.ok(
    publicProfilesFor("xml").some((profile) => profile.id === "xml-to-ndjson"),
  );
  assert.equal(detectFormat({ name: "captions.SSA", type: "" }), "ass");
  assert.equal(detectFormat({ name: "track.MP3", type: "" }), "mp3");
  assert.equal(detectFormat({ name: "lossless.flac", type: "" }), "flac");
  assert.equal(detectFormat({ name: "master.AIFF", type: "" }), "aiff");
  assert.equal(detectFormat({ name: "voice.ogg", type: "" }), "ogg");
  assert.equal(detectFormat({ name: "voice.opus", type: "" }), "opus");
  assert.equal(detectFormat({ name: "movie.MP4", type: "" }), "mp4");
  assert.equal(
    detectFormat({ name: "elementary.M4V", type: "video/mp4" }),
    "m4v",
  );
  assert.ok(
    publicProfilesFor("mp4").some((profile) => profile.id === "mp4-to-m4a"),
  );
  assert.ok(
    publicProfilesFor("mp4").some((profile) => profile.id === "mp4-to-wav"),
  );
  assert.ok(
    publicProfilesFor("mp4").some((profile) => profile.id === "mp4-to-webm"),
  );
  assert.ok(
    publicProfilesFor("mp4").some(
      (profile) => profile.id === "mp4-to-webm-vp9",
    ),
  );
  assert.ok(
    publicProfilesFor("mov").some((profile) => profile.id === "mov-to-webm"),
  );
  assert.ok(
    publicProfilesFor("mov").some(
      (profile) => profile.id === "mov-to-webm-vp9",
    ),
  );
  assert.ok(
    publicProfilesFor("mkv").some(
      (profile) => profile.id === "mkv-to-mp4-mpeg4",
    ),
  );
});

test("animated frame archives expose only routes with complete browser evidence", () => {
  const expected = new Map([
    ["png-to-zip", { public: true, status: "passed", bytes: 482_505 }],
    ["gif-to-zip", { public: true, status: "passed", bytes: 281_853 }],
    ["webp-to-zip", { public: true, status: "passed", bytes: 185_794 }],
    ["avif-to-zip", { public: true, status: "passed", bytes: 23_391 }],
    ["jxl-to-zip", { public: true, status: "passed", bytes: 1_315_111 }],
  ]);
  for (const [id, evidence] of expected) {
    const profile = conversionProfiles.find((candidate) => candidate.id === id);
    assert.ok(profile, `missing ${id}`);
    assert.equal(profile.public, evidence.public, id);
    assert.equal(profile.automatedTestStatus, evidence.status, id);
    assert.equal(profile.maxTestedBytes, evidence.bytes, id);
  }
  assert.ok(
    publicProfilesFor("png").some((profile) => profile.id === "png-to-zip"),
  );
  assert.ok(
    publicProfilesFor("gif").some((profile) => profile.id === "gif-to-zip"),
  );
  assert.ok(
    publicProfilesFor("webp").some((profile) => profile.id === "webp-to-zip"),
  );
  assert.ok(
    publicProfilesFor("jxl").some((profile) => profile.id === "jxl-to-zip"),
  );
  assert.ok(
    publicProfilesFor("avif").some((profile) => profile.id === "avif-to-zip"),
  );
});

test("animated APNG outputs expose only routes with complete browser evidence", () => {
  const expected = new Map([
    ["gif-to-apng", 281_853],
    ["webp-to-apng", 185_794],
  ]);
  for (const [id, bytes] of expected) {
    const profile = conversionProfiles.find((candidate) => candidate.id === id);
    assert.ok(profile, `missing ${id}`);
    assert.equal(profile.output, "apng", id);
    assert.equal(profile.public, true, id);
    assert.equal(profile.automatedTestStatus, "passed", id);
    assert.equal(profile.maxTestedBytes, bytes, id);
  }
  assert.ok(
    publicProfilesFor("gif").some((profile) => profile.id === "gif-to-apng"),
  );
  assert.ok(
    publicProfilesFor("webp").some((profile) => profile.id === "webp-to-apng"),
  );
  assert.equal(
    detectFormat({ name: "converted.apng", type: "image/apng" }),
    "png",
  );
});

test("animated GIF outputs expose only routes with complete browser evidence", () => {
  const expected = new Map([
    ["png-to-gif", 482_505],
    ["webp-to-gif", 185_794],
  ]);
  for (const [id, bytes] of expected) {
    const profile = conversionProfiles.find((candidate) => candidate.id === id);
    assert.ok(profile, `missing ${id}`);
    assert.equal(profile.output, "gif", id);
    assert.equal(profile.public, true, id);
    assert.equal(profile.automatedTestStatus, "passed", id);
    assert.equal(profile.maxTestedBytes, bytes, id);
  }
  assert.ok(
    publicProfilesFor("png").some((profile) => profile.id === "png-to-gif"),
  );
  assert.ok(
    publicProfilesFor("webp").some((profile) => profile.id === "webp-to-gif"),
  );
});

test("animated WebP output profiles disclose all-frame lossless behavior", () => {
  for (const [id, input, bytes] of [
    ["png-to-webp", "png", 780_611],
    ["gif-to-webp", "gif", 281_853],
  ]) {
    const profile = conversionProfiles.find((candidate) => candidate.id === id);
    assert.ok(profile, `missing ${id}`);
    assert.equal(profile.input, input, id);
    assert.equal(profile.output, "webp", id);
    assert.equal(profile.public, true, id);
    assert.equal(profile.automatedTestStatus, "passed", id);
    assert.equal(profile.maxTestedBytes, bytes, id);
    assert.ok(
      profile.metadataLimitations.some((limitation) =>
        limitation.includes("preserve every browser-decoded composited frame"),
      ),
      `${id} must disclose all-frame behavior`,
    );
    assert.ok(
      profile.fidelityLimitations.some((limitation) =>
        limitation.includes("lossless maximum quality"),
      ),
      `${id} must disclose lossless animated-frame encoding`,
    );
  }
});

test("safe archive and raw-compression conversion matrices are complete", () => {
  const archiveFormats = [
    "tar",
    "tar-gz",
    "tar-bz2",
    "tar-xz",
    "zip",
    "sevenzip",
  ];
  for (const input of archiveFormats) {
    for (const output of archiveFormats) {
      if (input === output) continue;
      const matches = conversionProfiles.filter(
        (profile) => profile.input === input && profile.output === output,
      );
      assert.equal(matches.length, 1, `${input} -> ${output}`);
      const [profile] = matches;
      assert.equal(profile.public, true, profile.id);
      assert.equal(profile.automatedTestStatus, "passed", profile.id);
      assert.ok(profile.maxTestedBytes > 0, profile.id);
      assert.equal(
        publicProfilesFor(input).includes(profile),
        true,
        profile.id,
      );
    }
  }

  const compressionFormats = ["gzip", "bzip2", "xz"];
  for (const input of compressionFormats) {
    for (const output of compressionFormats) {
      if (input === output) continue;
      const matches = conversionProfiles.filter(
        (profile) => profile.input === input && profile.output === output,
      );
      assert.equal(matches.length, 1, `${input} -> ${output}`);
      const [profile] = matches;
      assert.equal(profile.public, true, profile.id);
      assert.equal(profile.automatedTestStatus, "passed", profile.id);
      assert.ok(profile.maxTestedBytes > 0, profile.id);
    }
  }

  for (const format of compressionFormats) {
    for (const direction of ["compress", "decompress"]) {
      const profile = conversionProfiles.find(
        (candidate) => candidate.id === `${format}-${direction}`,
      );
      assert.ok(profile, `${format}-${direction}`);
      assert.equal(profile.public, true, profile.id);
      assert.equal(profile.automatedTestStatus, "passed", profile.id);
      assert.ok(profile.maxTestedBytes > 0, profile.id);
    }
  }
});
