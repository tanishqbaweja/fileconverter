// Offline replay of the fresh Chrome recovery sessions. Compare every
// completed save to the authenticated repeat series for the same codec.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { sha } from "./lib/avc-webm-build.mjs";
import { readAvcWebm, verifyAvcWebmJob } from "./lib/avc-webm-evidence.mjs";
import { summarizeProtectedWindow } from "./lib/mkv-protected-repeat-contract.mjs";

const cases = [
  [
    "evidence/2026-12-20T23-08-29-628Z-avc-webm-vp9-recovery.json",
    "c39a9209de9df835dcd6ba5755a96120109d793a1e08e6d059d7f22226a43815",
    "vp9"
  ],
  [
    "evidence/2026-12-20T23-16-24-561Z-avc-webm-vp8-recovery.json",
    "35a0ef546e1588bde2dcbc97122b7519b6b1cc4b1b0906368a057840d143a5ec",
    "vp8"
  ]
];
async function pinned(file, pin) {
  const bytes = await readFile(new URL("../" + file, import.meta.url));
  assert.equal(sha(bytes), pin, file);
  return bytes;
}
const rows = [];
for (const [file, pin, codec] of cases) {
  const report = JSON.parse(await pinned(file, pin));
  assert.equal(report.status, "passed-private-avc-webm-" + codec + "-recovery");
  assert.equal(report.archive.file, file.replace(".json", "-native.json.gz"));
  const samples = JSON.parse(gunzipSync(await pinned(report.archive.file, report.archive.sha256), { maxOutputLength: 32 * 1048576 }));
  const ref = report.webmReference;
  const { report: prior, samples: old } = await readAvcWebm(ref.file, ref.hash);
  assert.equal(prior.avcWebm, codec + "-stress");
  assert.equal(prior.jobs.length, 3);
  for (let i = 0; i < 3; i++) {
    verifyAvcWebmJob(prior, old, i);
    assert.deepEqual(prior.jobs[i].validation, prior.jobs[0].validation);
  }
  assert.deepEqual(report.staged.build, prior.staged.build);
  assert.deepEqual(report.inputs, prior.inputs);
  assert.deepEqual(report.browser, prior.browser);
  assert.notEqual(report.browserBirth.createdAt, prior.browserBirth.createdAt);
  for (const k of ["app/converter/ConverterApp.tsx", "workers/media-remux.ts", "workers/conversion.worker.ts",
    "lib/elementary-video-inspection.ts", "scripts/lib/avc-webm-validation.mjs"])
    assert.equal(report.sourcePins[k], prior.sourcePins[k]);
  assert.ok(report.headless && report.windowsHide && report.blank.stable && report.loaded.stable);
  assert.ok(report.ownedRuntimeRemoved && report.birthCleanup.allObservedBirthsAbsent);
  assert.deepEqual([report.failures, report.forbiddenRequests, report.pageErrors], [[], [], []]);
  assert.equal(report.conversions, 2);
  assert.deepEqual(report.jobs.map(j => [j.action, j.state]), [
    ["cancel", "cancelled"], ["save", "complete"], ["reject", "error"], ["save", "complete"],
  ]);
  for (const [i, job] of report.jobs.entries()) {
    const m = job.metrics;
    const memory = summarizeProtectedWindow(samples, { start: job.start, end: job.end }, report.blank.privateBytes);
    assert.deepEqual(memory, job.memory);
    assert.equal(memory.unavailableSamples, 0);
    assert.equal(job.cleanupAboveIdleMiB, (job.after.privateBytes - report.loaded.privateBytes) / 1048576);
    assert.ok(job.after.stable && job.cleanupAboveIdleMiB <= 96 && job.outputRemoved);
    assert.equal(job.selection.contentPayloadsSent, 0);
    assert.deepEqual([m.pendingOperations, m.queuedBytes], [0, 0]);
    assert.ok(m.peakPendingOperations <= 1 && m.peakQueuedBytes <= 262144);
    if (job.state === "complete") {
      verifyAvcWebmJob(report, samples, i);
      assert.deepEqual(job.validation, prior.jobs[0].validation);
    } else {
      assert.ok(job.emptyOrAbsent && !job.validation);
      if (job.state === "cancelled") assert.ok(job.acknowledged >= 1048576);
      else assert.match(job.error, /destination rejected a bounded write/i);
    }
    if (codec === "vp8") {
      const t = m.audioInputTransport, life = m.mkvInputLifecycle;
      assert.equal(t.strategy, "persistent-byob");
      assert.equal(t.explicitBufferAllocations, 1);
      assert.equal(t.explicitAllocatedBufferBytes, 262144);
      assert.ok(life.opened > 0 && life.opened === life.released && life.releaseFailures === 0);
    }
    rows.push({ codec, job: i + 1, state: job.state, elapsedMs: m.elapsedMs, processed: m.mediaReadBytes, outputBytes: m.outputBytes,
      acknowledgedBeforeCancel: job.acknowledged ?? null, sha256: job.validation?.sha256 ?? null,
      peakAboveBlankMiB: memory.incrementalPrivateMiB, cleanupAboveIdleMiB: job.cleanupAboveIdleMiB, readings: memory.validSamples,
      maxRead: m.maxReadChunkBytes, maxWrite: m.maxWriteChunkBytes, maxQueued: m.peakQueuedBytes, maxPending: m.peakPendingOperations });
  }
}
const series = [];
for (const [reader, file, hash] of [
  ["per-slice", "evidence/2026-12-20T23-00-11-151Z-avc-webm-vp8-stress.json", "2d0875f70706ec1b8fe5595c46606e6b39ad38afda2c845d81a6daa07f94e617"],
  ["one BYOB", "evidence/2026-12-20T23-13-10-960Z-avc-webm-vp8-stress.json", "a49d8288afc6858148f01f6fa708df3aa8676271119ba758394964c872bdd3c4"],
]) {
  const { report, samples } = await readAvcWebm(file, hash);
  assert.equal(report.status, "passed-private-avc-webm-vp8-stress");
  const values = report.jobs.map((j, i) => {
    const row = verifyAvcWebmJob(report, samples, i);
    if (reader === "one BYOB") {
      const t = j.metrics.audioInputTransport, life = j.metrics.mkvInputLifecycle;
      assert.deepEqual([t.explicitBufferAllocations, t.explicitAllocatedBufferBytes, t.peakInFlight, t.inFlight], [1, 262144, 1, 0]);
      assert.deepEqual([life.opened, life.released, life.releaseFailures], [1, 1, 0]);
    }
    return row;
  });
  assert.equal(values.length, 3);
  series.push({ reader, file, hash, engine: report.staged.manifestSha256,
    input: report.inputs[0].sha256, values });
}
assert.equal(series[0].engine, series[1].engine);
assert.equal(series[0].input, series[1].input);
assert.equal(new Set(series.flatMap(s => s.values.map(r => r.sha256))).size, 1);
const median = s => s.values.map(r => r.elapsedMs).sort((a,b) => a - b)[1];
const elapsedReduction = 1 - median(series[1]) / median(series[0]);
const report = { cases, rows, series, elapsedReduction,
  scope: "Private, one CPU codec thread. Two fresh recovery sessions. VP8 comparison across sessions, not a universal performance guarantee.",
  release: false };
const csv = [Object.keys(rows[0]).join(","), ...rows.map(r => Object.values(r).join(","))].join("\n") + "\n";
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>AVC → WebM | Recovery</title>
<style>body{margin:6% auto;max-width:960px;padding:0 18px;font:16px/1.55 system-ui;color:#162e48}td,th{text-align:right;border-bottom:1px solid #ccd;padding:8px}table{width:100%;font-variant-numeric:tabular-nums;border-collapse:collapse}meter{width:100%;min-width:7em}</style>
<h1>AVC → WebM · interruption checks</h1>
<p>One fresh Chrome session per codec, with the same 145,801,019-byte source. Interruptions are intentional. The test requires no nonempty partial file, then a complete independently decoded 65-second video matching the earlier digest.</p>
<table><tr><th>Codec</th><th>State</th><th>Worker s</th><th>Peak MiB</th><th>0–250 MiB</th><th>Cleanup Δ</th><th>Samples</th></tr>
${rows.map(row => `<tr><td>${row.codec}</td><td>${row.state}</td><td>${(row.elapsedMs / 1000).toFixed(3)}</td><td>${row.peakAboveBlankMiB.toFixed(3)}</td><td><meter max="250" value="${row.peakAboveBlankMiB}"></meter></td><td>${row.cleanupAboveIdleMiB.toFixed(3)}</td><td>${row.readings}</td></tr>`).join("\n")}
</table>
<p>Whole process tree above blank, cleanup above idle in MiB. Headless direct handle in the test profile. No operating-system dialog or public release claim.</p>
<h2>VP8 · three complete encodes per reader</h2>
<table><tr><th>Input reads</th><th>Median worker s</th><th>Worst peak MiB</th><th>Worst cleanup Δ</th></tr>
${series.map(s => `<tr><td>${s.reader}</td><td>${(median(s)/1000).toFixed(3)}</td><td>${Math.max(...s.values.map(v => v.peakMiB)).toFixed(3)}</td><td>${Math.max(...s.values.map(v => v.cleanupMiB)).toFixed(3)}</td></tr>`).join("\n")}
</table><p>Separate Chrome sessions, identical source and output hashes and engine bytes. The earlier per-slice reader failed post-cancellation cleanup at 105.438 MiB.</p></html>\n`;
const base = cases.at(-1)[0].replace("-vp8-recovery.json", "-recovery-comparison");
assert.ok(process.argv.length === 3 && ["--check", "--create"].includes(process.argv[2]));
for (const [ext, contents] of Object.entries({ json: JSON.stringify(report, null, 2) + "\n", csv, html })) {
  const file = new URL("../" + base + "." + ext, import.meta.url);
  if (process.argv[2] === "--create") await writeFile(file, contents, { flag: "wx" });
  else assert.equal(await readFile(file, "utf8"), contents);
}
console.log(JSON.stringify({ base, jobs: rows.length, elapsedReduction, release: false }));
