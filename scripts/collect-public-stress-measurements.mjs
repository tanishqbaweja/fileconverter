// Freeze only scalar evidence from authenticated local stress reports.
// This is not a substitute for running conversions or native validators.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { bundleFile, projectStressReport, readNamedReport, sha } from "./lib/public-stress-measurements.mjs";

const root = path.resolve(import.meta.dirname, "..");
const manifest = JSON.parse(await readFile(path.join(root, "evidence/public-profile-evidence.json"), "utf8"));
const seen = new Set(), reports = [];
for (const { profileId, repeatableEvidence, maximumSizeEvidence } of manifest.profiles) {
  for (const ref of [repeatableEvidence, maximumSizeEvidence]) {
    if (seen.has(ref.report)) continue;
    seen.add(ref.report);
    const raw = await readNamedReport(root, "outputs/reports", ref);
    if (raw && raw.blankBaseline) reports.push(projectStressReport(raw, profileId, ref));
  }
}
assert.equal(reports.length, 388, "Require the full original local inventory; a partial checkout cannot regenerate this snapshot");
const payload = JSON.stringify({ schemaVersion: 1, reports }) + "\n";
const target = path.join(root, bundleFile);
if (process.argv[2] === "--create") await writeFile(target, gzipSync(payload, { level: 9 }), { flag: "wx" });
else assert.equal(gunzipSync(await readFile(target), { maxOutputLength: 2 * 1048576 }).toString(), payload);
console.log(JSON.stringify({ reports: reports.length, measurements: reports.reduce((n, r) => n + r.runs.length, 0),
  sha256: sha(payload), compressedBytes: (await readFile(target)).length }));
