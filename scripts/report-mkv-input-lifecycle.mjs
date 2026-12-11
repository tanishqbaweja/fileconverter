// Offline replay only; no file conversion, protected input, browser or OS changes.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { replayMkvInputLifecycle } from "./lib/mkv-input-lifecycle-replay.mjs";

const file = process.argv[2], sha = value => createHash("sha256").update(value).digest("hex");
assert.equal(process.argv.length, 3);
assert.match(file, /^evidence\/\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-mkv-hevc-header-core-production-static-small\.json$/);
const bytes = await readFile(file), report = JSON.parse(bytes), [arm] = report.arms;
assert.equal(report.arms.length, 1); assert.equal(report.browserId, "brave");
assert.equal(report.diagnosticOnly, true); assert.equal(report.browserServicesDisabled, false);
assert.equal(report.peakLimitMiB, 250); assert.equal(report.cleanupLimitMiB, 96);
assert.equal(arm.archive.file, file.replace(/\.json$/, "-production-direct-native.json.gz"));
const archive = await readFile(arm.archive.file);
assert.equal(archive.length, arm.archive.bytes); assert.equal(sha(archive), arm.archive.sha256);
const raw = gunzipSync(archive, { maxOutputLength: 16 * 1048576 }); assert.equal(sha(raw), arm.archive.decodedSha256);
const result = { schemaVersion: 1, source: { file, sha256: sha(bytes) }, archive: arm.archive,
  conversionReceiptStatus: report.status, summary: replayMkvInputLifecycle(arm, JSON.parse(raw)) };
const name = file.replace(/\.json$/, "-input-lifecycle-replay.json");
const out = JSON.stringify(result, null, 2) + "\n";
try { await writeFile(name, out, { flag: "wx" }); }
catch (error) { if (error.code !== "EEXIST") throw error; assert.equal(await readFile(name, "utf8"), out); }
console.log(JSON.stringify({ file: name, status: report.status, wholeTree: result.summary.wholeTree, workerTargets: result.summary.workerTargets,
  reads: result.summary.jobs.map(job => [job.state, job.opened ?? null, job.released ?? null, job.releaseFailures ?? null]) }));
