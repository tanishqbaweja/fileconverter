import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  isTimedTextPickerQualification, isTimedTextQualification, requirePrivateTimedTextSelection, timedTextTrackChoices,
} from "../lib/timed-text-qualification.ts";
import { conversionProfiles, preferredProfileFor, privateQualificationProfiles, publicProfilesFor, timedTextPickerProfilesFor } from "../lib/capability-registry.ts";
import { preTimedTextIntegration } from "../scripts/lib/reviewed-timed-text-integration.mjs";

test("timed-text sidecar routes remain absent from the public and automatic profile lists", () => {
  for (const input of ["mp4", "mov", "3gp"]) {
    const id = `${input}-to-vtt`;
    assert.equal(isTimedTextQualification(id), true);
    assert.equal(conversionProfiles.some(profile => profile.id === id), false);
    const entry = privateQualificationProfiles.find(profile => profile.id === id);
    assert.equal(entry.public, false);
    assert.equal(entry.automatedTestStatus, "pending");
    assert.equal(entry.maxTestedBytes, null);
    assert.equal(publicProfilesFor(input).some(profile => profile.id === id), false);
    assert.equal(publicProfilesFor(input, true).some(profile => profile.id === id), true);
  }
  assert.equal(isTimedTextQualification("srt-to-vtt"), false);
});

test("loopback picker adds only private ISO and Matroska subtitles without altering defaults", () => {
  for (const host of ["127.0.0.1", "localhost", "[::1]"]) {
    assert.equal(isTimedTextPickerQualification(host, "?timed-text-picker=1"), true);
    for (const search of ["", "?timed-text-picker=0", "?test=1", "?test=1&timed-text-picker=1"]) {
      assert.equal(isTimedTextPickerQualification(host, search), false);
    }
  }
  for (const host of ["example.invalid", "localhost.example.invalid", "127.0.0.1.example.invalid", ""]) {
    assert.equal(isTimedTextPickerQualification(host, "?timed-text-picker=1"), false);
  }
  for (const input of ["mp4", "mov", "3gp", "mkv", "docx", "svg"]) {
    const existing = publicProfilesFor(input);
    const offered = timedTextPickerProfilesFor(input);
    assert.deepEqual(offered.slice(0, existing.length), existing);
    assert.deepEqual(offered.slice(existing.length).map(profile => profile.id),
      ["mp4", "mov", "3gp"].includes(input) ? [`${input}-to-vtt`] : input === "mkv" ? ["mkv-to-srt"] : []);
    assert.equal(preferredProfileFor(input, offered), preferredProfileFor(input, existing));
  }
});

test("only unambiguous timed-text IDs from the selected source may be offered", () => {
  const streams = [
    { isoTrackId: 3, mediaType: "video" },
    { isoTrackId: 14, mediaType: "subtitle", isoSubtitleSampleEntry: "tx3g", languageTag: "spa" },
    { isoTrackId: 18, mediaType: "subtitle", isoSubtitleSampleEntry: "wvtt", languageTag: "fra" },
    { isoTrackId: 23, mediaType: "subtitle", isoSubtitleSampleEntry: "tx3g" },
    { isoTrackId: 23, mediaType: "audio" },
    { isoTrackId: 0, mediaType: "subtitle", isoSubtitleSampleEntry: "tx3g" },
  ];
  assert.deepEqual(timedTextTrackChoices(streams), [{ id: 14, label: "Stream 2 · track 14 · spa" }]);
});

test("worker request rejects nonlocal, unspecified or unsupported destinations", () => {
  assert.equal(requirePrivateTimedTextSelection("127.0.0.1", 0xffffffff, "handle"), 0xffffffff);
  assert.equal(requirePrivateTimedTextSelection("[::1]", 9, "opfs-test"), 9);
  for (const hostname of ["127.0.0.1.example.invalid", "example.invalid", ""]) {
    assert.throws(() => requirePrivateTimedTextSelection(hostname, 2, "handle"), /restricted to local qualification/);
  }
  for (const id of [undefined, null, 0, -1, 4294967296, 4.1, "4", NaN]) {
    assert.throws(() => requirePrivateTimedTextSelection("localhost", id, "handle"), /Choose an explicit/);
  }
  assert.throws(() => requirePrivateTimedTextSelection("localhost", 3, "staged-handle"), /direct or owned local test destination/);
});

test("live app and worker source retain source-bound selection and bounded direct dispatch", async () => {
  const [app, worker] = await Promise.all([readFile("app/converter/ConverterApp.tsx", "utf8"), readFile("workers/conversion.worker.ts", "utf8")]);
  for (const anchor of ["timedTextQualification && isTimedTextQualification(selectedProfile?.id)",
    "timedTextSource.file === file", "timedTextSelection.file === file",
    'data-testid="timed-text-track-select"', "files.length !== 1 || selectedTimedTextTrackId === undefined",
    "timedTextTrackId: batch.timedTextTrackId"]) assert.ok(app.includes(anchor), anchor);
  assert.ok(worker.indexOf("requirePrivateTimedTextSelection(workerScope.location.hostname") <
    worker.indexOf("destination = await openDestination("));
  for (const anchor of ['await import("./iso-timed-text-webvtt")',
    "metrics.inputBytes += bytes.byteLength", "startedAt, true, TIMED_TEXT_WRITE_BYTES",
    "await destination.writable.close()", "await destination?.writable.abort(error)"]) assert.ok(worker.includes(anchor), anchor);
});

test("only exact reviewed historical bytes map back to the authenticated preimage", async () => {
  const post = "71011623a7eb4ba5e346dbfb13f7c895fc6d1624";
  const pre = "c02444cfe0098e10c95317723945a1dfc136ca2e";
  const readRevision = (rev, file) => execFileSync("git", ["show", `${rev}:${file}`], { windowsHide: true, maxBuffer: 1048576 });
  for (const file of ["app/converter/ConverterApp.tsx", "workers/conversion.worker.ts",
    "lib/capability-registry.ts", "lib/conversion-protocol.ts", "lib/media-source-inspection.ts"]) {
    // A later app/worker edit must not be assumed to match this old receipt.
    const reviewed = readRevision(post, file);
    const archived = preTimedTextIntegration(file, reviewed);
    assert.notDeepEqual(archived, reviewed);
    assert.deepEqual(archived, readRevision(pre, file));
    assert.equal(preTimedTextIntegration(file, archived), archived);
    for (const input of [reviewed, await readFile(file)]) {
      const unknown = Buffer.concat([input, Buffer.from("\n// unknown edit\n")]);
      assert.equal(preTimedTextIntegration(file, unknown), unknown);
    }
  }
});
