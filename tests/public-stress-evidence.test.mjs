import assert from "node:assert/strict";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createOwnedRuntimeScratch } from "../scripts/lib/owned-runtime-scratch.mjs";
import { bundleFile, readNamedReport, verifyMeasurements } from "../scripts/lib/public-stress-measurements.mjs";
import { readPortableRuns, verifyStressEvidence } from "../scripts/lib/verify-public-stress.mjs";
import { checkSessionSummary } from "../scripts/lib/public-stress-summaries.mjs";

const root = path.resolve(import.meta.dirname, "..");
const load = async file => JSON.parse(await readFile(path.join(root, file)));
const manifest = await load("evidence/public-profile-evidence.json");
const bytes = await readFile(path.join(root, bundleFile));
const bundle = readPortableRuns(bytes);

test("portable stress measurements reproduce both memory deltas, cleanup, hashes and bounded I/O", () => {
  const item = [...bundle.values()].find(x => x.cleanupLimit === 64 && x.runs.length === 3);
  const ref = manifest.profiles.find(p => p.profileId === item.id).repeatableEvidence;
  verifyMeasurements(item, item.id, ref);
  for (const mutate of [
    x => x.blank++, x => x.loaded++, x => x.peak--,
    x => x.runs[0].peakPrivateBytes++, x => x.runs[1].cleanupPrivateBytes++,
    x => { x.runs[1].sha256 = "0".repeat(64); },
    x => x.runs[1].outputBytes--, x => x.runs.pop(),
    x => { x.runs[0].validationBytes = 0; },
    x => { x.runs[0].peakQueuedBytes = 1048577; },
    x => { x.runs[0].peakPendingOperations = 2; },
    x => { x.runs[0].cleanupDeltaFromLoadedMiB = 65; x.runs[0].cleanupPrivateBytes = x.loaded + 65 * 1048576; },
  ]) {
    const changed = structuredClone(item);
    mutate(changed);
    assert.throws(() => verifyMeasurements(changed, item.id, ref));
  }
  const corrupt = Buffer.from(bytes);
  corrupt[1234] ^= 1;
  assert.throws(() => readPortableRuns(corrupt));
});

test("a clean checkout needs no hidden reports; an existing corrupted original can never use the fallback", async () => {
  const runtime = await createOwnedRuntimeScratch("portable-audit-");
  const rootCopy = runtime.directory, reports = "outputs/reports";
  try {
    await mkdir(path.join(rootCopy, "evidence"));
    const names = [
      "evidence/3gp-to-avi-current-chrome-optimization-2026-09-23.json",
      "evidence/aiff-specialist-browser-acceptance-2026-09-20.json",
      "evidence/av1-mp4-webm-browser-acceptance-2026-09-15.json",
      "evidence/avi-to-3gp-staged-current-chrome-2026-09-23.json",
      "evidence/avi-to-flv-browser-2026-09-12.json",
      "evidence/avi-to-mov-browser-2026-09-11.json",
      "evidence/avi-to-mpegts-current-chrome-optimization-2026-09-23.json",
      "evidence/avi-to-ogv-browser-2026-09-13.json",
      "evidence/ivf-extraction-browser-2026-09-09.json",
      "evidence/m2v-to-ogv-staged-save-2026-09-25.json",
      "evidence/mov-to-avi-current-chrome-optimization-2026-09-23.json",
      "evidence/mp4-to-avi-current-chrome-optimization-2026-09-21.json",
      "evidence/mpeg-ts-to-avi-current-chrome-optimization-2026-09-23.json",
      "evidence/raw-hevc-webm-feasibility-2026-09-09.json"
    ];
    const direct = manifest.profiles.filter(p => ["mkv-to-aac", "mkv-to-m4a", "mkv-to-mov", "mkv-to-3gp", "mkv-to-srt", "h264-to-mp4",
      "h264-to-webm", "h264-to-webm-vp9", "3gp-to-m4v", "mkv-to-mp4-avc", "mp4-to-ivf"].includes(p.profileId));
    const reportsToCopy = new Set(direct.flatMap(p => [p.repeatableEvidence, p.maximumSizeEvidence]
      .map(ref => "evidence/" + ref.report)));
    for (const file of [bundleFile, ...names, ...reportsToCopy])
      await copyFile(path.join(root, file), path.join(rootCopy, file));
    const result = await verifyStressEvidence(rootCopy, manifest);
    assert.deepEqual(result, {
      projectedReports: 383, projectedRuns: 1152, localOriginalsRechecked: 0,
      // The new AVC MP4 receipt has three maximum-size production saves.
      // Its two interruption rows and the old smaller runs are not stress saves.
      trackedReports: 12, trackedCompletedRuns: 66, retainedSummaryReports: 17, retainedSummaryProfiles: 15,
    });
    const ref = manifest.profiles[0].repeatableEvidence;
    await mkdir(path.join(rootCopy, reports), { recursive: true });
    await writeFile(path.join(rootCopy, reports, ref.report), '{"passed":false}', { flag: "wx" });
    await assert.rejects(verifyStressEvidence(rootCopy, manifest), /Changed retained report/);
    await assert.rejects(readNamedReport(rootCopy, reports, { ...ref, report: "../test.mkv" }));
    for (const change of [{ memoryLimitMiB: 251 }, { memoryFormula: "renderer only" }])
      await assert.rejects(verifyStressEvidence(rootCopy, { ...manifest, ...change }));
  } finally { await runtime.close(); }
});

test("cancellation or a different fixture cannot stand in for an accepted maximum-size session", async () => {
  const d = await load("evidence/aiff-specialist-browser-acceptance-2026-09-20.json");
  const entry = manifest.profiles.find(p => p.profileId === "m4a-to-aiff");
  const verify = patch => checkSessionSummary(d, entry.profileId, { ...entry.maximumSizeEvidence, ...patch });
  verify({});
  for (const patch of [
    { reportSha256: d.partialOutputCancellation.opfs.reportSha256 },
    { runs: 1 }, { sourceBytes: entry.maxTestedBytes + 1 }, { incrementalPrivateMiB: 123 },
    { report: entry.repeatableEvidence.report },
  ]) assert.throws(() => verify(patch));
});
