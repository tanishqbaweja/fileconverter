import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { bundleFile, checkReference, checkReport, checkRun, formula, projectStressReport, readNamedReport, sha,
  verifyMeasurements } from "./public-stress-measurements.mjs";
import { verifyRetainedSummary } from "./public-stress-summaries.mjs";

export function readPortableRuns(bytes) {
  const raw = gunzipSync(bytes, { maxOutputLength: 2 * 1048576 });
  assert.equal(sha(raw), "758ce8e96e2938bada10b39cf8cfaeefca6493b8e2b8d768734614d6ef94a590");
  const data = JSON.parse(raw);
  assert.equal(data.schemaVersion, 1);
  const byReport = new Map(data.reports.map(r => [r.report, r]));
  assert.equal(byReport.size, data.reports.length);
  return byReport;
}

function checkTrackedRuns(report, id, ref) {
  checkReport(report, id, ref);
  const all = [...report.runs, ...(report.additional ?? [])];
  const completed = all.filter(r => r.state === "complete" || r.state === undefined);
  assert.ok(report.runs.every(r => completed.includes(r)));
  for (const row of all) {
    const cleanup = row.cleanupAboveIdleMiB ?? row.cleanupMiB;
    assert.ok(Number.isFinite(cleanup) && cleanup <= 96);
    assert.ok(Number.isFinite(row.incrementalPrivateMiB) && row.incrementalPrivateMiB <= 250);
    if (!completed.includes(row)) {
      assert.ok(["cancelled", "error"].includes(row.state) && row.removed && !row.sha256);
      continue;
    }
    checkRun({ ...row, maxReadChunkBytes: row.maxReadChunkBytes ?? row.readChunkBytes,
      maxWriteChunkBytes: row.maxWriteChunkBytes ?? row.writeChunkBytes }, report.runs[0], ref.sourceBytes);
  }
  assert.equal(Math.max(...all.map(r => r.incrementalPrivateMiB)), ref.incrementalPrivateMiB);
  return completed.length;
}

export async function verifyStressEvidence(root, manifest) {
  assert.equal(manifest.memoryLimitMiB, 250);
  assert.equal(manifest.memoryFormula, formula);
  const frozen = readPortableRuns(await readFile(path.join(root, bundleFile)));
  const seen = new Map();
  const counts = { projectedReports: 0, projectedRuns: 0, localOriginalsRechecked: 0,
    trackedReports: 0, trackedCompletedRuns: 0, retainedSummaryReports: 0, retainedSummaryProfiles: 0 };
  for (const entry of manifest.profiles) {
    let summary = false;
    for (const ref of [entry.repeatableEvidence, entry.maximumSizeEvidence]) {
      const id = entry.profileId;
      checkReference(ref);
      const previous = seen.get(ref.report);
      if (previous) {
        assert.deepEqual(previous, { id, ref }, "Inconsistent reuse of " + ref.report);
        continue;
      }
      seen.set(ref.report, { id, ref });
      const [local, tracked] = await Promise.all(["outputs/reports", "evidence"].map(dir => readNamedReport(root, dir, ref)));
      const item = frozen.get(ref.report);
      if (item) {
        verifyMeasurements(item, id, ref);
        for (const report of [local, tracked]) if (report) {
          assert.deepEqual(item, projectStressReport(report, id, ref));
          counts.localOriginalsRechecked++;
        }
        counts.projectedReports++;
        counts.projectedRuns += item.runs.length;
      } else if (tracked) {
        counts.trackedCompletedRuns += checkTrackedRuns(tracked, id, ref);
        counts.trackedReports++;
      } else {
        // A compact record cannot excuse a corrupt or failing original.
        if (local) projectStressReport(local, id, ref);
        await verifyRetainedSummary(root, id, ref);
        counts.retainedSummaryReports++;
        summary = true;
      }
    }
    if (summary) counts.retainedSummaryProfiles++;
  }
  return counts;
}
