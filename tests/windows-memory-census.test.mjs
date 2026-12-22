import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { censusSource } from "../scripts/lib/windows-memory-census-source.mjs";
import { deferredRootScript, validateCensusProofs } from "../scripts/lib/windows-census-monitor.mjs";
import { compareCensus } from "../scripts/lib/windows-census-pair.mjs";
import { replayTransport } from "../scripts/lib/mkv-transport-replay.mjs";
import { replayChromiumBurstRoles, sameChromiumBirth } from "../scripts/lib/replay-chromium-burst-role.mjs";

const sha = value => createHash("sha256").update(value).digest("hex");
test("prepare the same census before Chrome starts, then bind one root and take all samples",async()=>{
  const input=await readFile("scripts/lib/windows-tree-monitor-birth-aware.ps1","utf8");
  const script=deferredRootScript(input);
  assert.equal(sha(script),"c1871f11effd3e43d2a38da6dbb7db13ee45559b0051b1e6f6caf2494159c2c0");
  const start=script.indexOf("  if ($RootPid -ne 0)");
  const end=script.indexOf("  $monitor = New-Object");
  assert.ok(start>script.indexOf("  Add-Type") && end>start);
  assert.equal(script.slice(0,start)+script.slice(end),input);
  assert.throws(()=>deferredRootScript(input+" "));
});
test("all 2,991 native samples replay, and the exact model-service birth is counted at the rejected peak", async () => {
  const r = await replayTransport("evidence/2026-12-21T05-09-53-140Z-mpeg-ts-census",
    "af1dd2f8c512609eaec34e84ba8617bc91044211598d348b069f48ba01017b0c");
  const rows = JSON.parse(gunzipSync(await readFile(r.archive.file), { maxOutputLength: 32 * 1048576 }));
  const roles = replayChromiumBurstRoles(r.burstRoleWitness, rows);
  const job = r.repeats[0];
  const largest = job.memory.peak.processes.reduce((a,b) => a.privateBytes > b.privateBytes ? a : b);
  assert.equal(roles.find(c => sameChromiumBirth(c, largest)).role, "on_device_model.mojom.OnDeviceModelService");
  assert.equal(largest.privateBytes / 1048576, 285.74609375);
  assert.equal(r.status, "failed-original-mpeg-ts");
  assert.deepEqual([rows.length, job.memory.validSamples, job.memory.incrementalPrivateMiB], [2991, 2485, 426.25]);
  assert.equal(job.cleanup.terminalState, "cancelled");
  assert.equal(job.terminalMetrics.transportWrites.acknowledgedBytes, 2321565752);
  assert.ok(rows.every(s => s.privateBytes > 0 && s.sampleError === null));
});
async function replay(prefix, digest) {
  const bytes = await readFile(prefix + ".json");
  assert.equal(sha(bytes), digest);
  const r = JSON.parse(bytes);
  assert.ok(r.headless && !r.browserServicesDisabled && !r.publicAcceptance);
  assert.ok(r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  assert.equal(r.archive.file, prefix + "-native.json.gz");
  const packed = await readFile(r.archive.file);
  assert.equal(sha(packed), r.archive.sha256);
  const samples = JSON.parse(gunzipSync(packed, { maxOutputLength: 32 * 1048576 }));
  validateCensusProofs({ ownershipProofs: r.census.proofs, birthFallbackQueries: 0 });
  assert.deepEqual(compareCensus(samples, r.browserBirth.pid, r.hold), r.diagnostics);
  return { r, samples };
}

test("the 100 ms comparison stays rejected: two observers can miss different short-lived processes", async () => {
  const { r } = await replay("evidence/2026-12-21T05-03-39-086Z-windows-memory-census",
    "78afabd50c075cbc0c67087066da6f0162384fe0e1f3403e942224df598e022a");
  assert.equal(r.status, "failed-census-control");
  assert.deepEqual(r.diagnostics.bracketedMissing, [{ sequence: 23, id: "18412:17680:134423030311269199:chrome.exe" }]);
});

test("50 ms Windows comparison captured updater churn and every legacy birth with no missing rows", async () => {
  const { r, samples } = await replay("evidence/2026-12-21T05-05-42-285Z-windows-memory-census",
    "abe1fb5e2559a44b5f6053fada57dbffcc752d565dc18aca3dbcbb7d8ebb420f");
  assert.equal(r.status, "passed-paired-census-no-media");
  const source = await censusSource();
  assert.equal(source.generatedSha256, r.census.generatedSha256);
  assert.equal(r.census.intervalMs, 50);
  const d = r.diagnostics;
  assert.deepEqual([d.censusSamples, d.legacySamples, d.censusGaps.length, d.legacyGaps.length], [653, 373, 0, 2]);
  assert.deepEqual(d.bracketedMissing, []);
  assert.ok(d.exactPrivate > d.compared * 0.7 && d.exactRss > d.compared * 0.7);
  assert.ok(d.departures.some(row => row.images.filter(name => name === "updater.exe").length === 4));
  const identities = records => new Set(records.flatMap(s => (s.processes ?? []).map(p => [p.pid, p.parentPid, p.creationFileTime].join(":"))));
  const all = identities(samples.census);
  assert.equal(all.size, 65);
  for (const birth of identities(samples.legacy)) assert.ok(all.has(birth));
  assert.ok(r.departingBytes >= 64 * 1048576);
  // Never accept a lower total after dropping a child from a recorded
  // sample. An unavailable observation may not masquerade as a real one.
  const first = samples.census[0];
  const altered = { ...first, processes: first.processes.slice(1) };
  for (const row of [altered, { ...first, privateBytes: 0 }, { ...first, sequence: 2 }, { ...first, sampleError: "unavailable" }])
    assert.throws(() => compareCensus({ ...samples, census: [row] }, r.browserBirth.pid, r.hold));
});

test("single-snapshot exclusions require exact timestamps and a proven mismatched birth", () => {
  const proof = { pid: 44, parentPid: 18, observations: 1, source: "SystemProcessInformation",
    earliestFileTime: "134423030311269199", latestFileTime: "134423030311269199",
    boundaryFileTime: "134423030311269200", reason: "predates-current-parent" };
  const check = patch => validateCensusProofs({ birthFallbackQueries: 0, ownershipProofs: [{ ...proof, ...patch }] });
  check({});
  check({ reason: "previous-owned-pid-reused" });
  for (const patch of [{ source: "updater.exe" }, { observations: 0 }, { reason: "same-name" },
    { latestFileTime: proof.boundaryFileTime }, { boundaryFileTime: proof.latestFileTime },
    { reason: "previous-owned-pid-reused", boundaryFileTime: proof.earliestFileTime }])
    assert.throws(() => check(patch));
});
