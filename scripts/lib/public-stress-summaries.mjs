// These 17 reports no longer exist in this checkout. Only accept exact
// separately retained sessions, not a self-referential compact claim.
// No implication that a summary reconstructs the original process samples.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

const sources = {
  "3gp-to-avi": ["3gp-to-avi-current-chrome-optimization-2026-09-23.json", "directSaveSessions.2"],
  "m4a-to-aiff": ["aiff-specialist-browser-acceptance-2026-09-20.json", "repeatableSessions.directSelectedDestination", "repeatableSessions.opfs"],
  "mp4-to-webm-av1": ["av1-mp4-webm-browser-acceptance-2026-09-15.json", "stressValidation.destinationModes.1"],
  "avi-to-3gp": ["avi-to-3gp-staged-current-chrome-2026-09-23.json", "directSaveSessions.1"],
  "avi-to-flv": ["avi-to-flv-browser-2026-09-12.json", "browser.directDestination"],
  "avi-to-mov": ["avi-to-mov-browser-2026-09-11.json", "browser.directDestination"],
  "avi-to-mpeg-ts": ["avi-to-mpegts-current-chrome-optimization-2026-09-23.json", "directSaveSessions.0"],
  "avi-to-ogv": ["avi-to-ogv-browser-2026-09-13.json", "browser.directDestination"],
  "mkv-to-ivf": ["ivf-extraction-browser-2026-09-09.json", "routes.0"],
  "webm-to-ivf": ["ivf-extraction-browser-2026-09-09.json", "routes.1"],
  "m2v-to-ogv": ["m2v-to-ogv-staged-save-2026-09-25.json", "opfs.acceptedThreeRunGate", "highestQualityColdDirectRun"],
  "mov-to-avi": ["mov-to-avi-current-chrome-optimization-2026-09-23.json", "directSaveSessions.1"],
  "mp4-to-avi": ["mp4-to-avi-current-chrome-optimization-2026-09-21.json", "browser.acceptedDirectDestination"],
  "mpeg-ts-to-avi": ["mpeg-ts-to-avi-current-chrome-optimization-2026-09-23.json", "directSaveSessions.1"],
  "hevc-to-webm": ["raw-hevc-webm-feasibility-2026-09-09.json", "acceptedProfile"],
};

export function checkSessionSummary(document, id, ref) {
  const [, ...locations] = sources[id];
  const matches = locations.map(location => location.split(".").reduce((node, key) => node[key], document))
    .filter(row => (row.reportSha256 ?? row.rawReportSha256) === ref.reportSha256);
  assert.equal(matches.length, 1, "No matching retained session for " + id);
  const [row] = matches;
  assert.ok([ref.report, "outputs/reports/" + ref.report].includes(row.report ?? row.rawReport));
  assert.ok(row.passed !== false && row.accepted !== false);
  if (row.profileId !== undefined) assert.equal(row.profileId, id);
  assert.equal(row.sourceBytes ?? document.source?.bytes ?? document.stressSource?.bytes, ref.sourceBytes);
  const readings = Array.isArray(row.runs) ? row.runs.map(run => run.incrementalPrivateMiB)
    : Array.isArray(row.incrementalPrivateMiB) ? row.incrementalPrivateMiB : [row.incrementalPrivateMiB];
  assert.ok(readings.every(n => Number.isFinite(n) && n > 0 && n <= 250));
  assert.equal(readings.length, ref.runs);
  if (typeof row.runs === "number") assert.equal(row.runs, ref.runs);
  assert.equal(Math.max(...readings), ref.incrementalPrivateMiB);
  if (row.cleanupRecoveryPassed !== undefined) assert.equal(row.cleanupRecoveryPassed, true);
}

export async function verifyRetainedSummary(root, id, ref) {
  assert.ok(Object.hasOwn(sources, id), "No authenticated run data or retained session for " + id);
  const file = path.join(root, "evidence", sources[id][0]);
  checkSessionSummary(JSON.parse(await readFile(file, "utf8")), id, ref);
}
