// Offline receipt replay: no input selection and no extracted text.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { mkvProtectedCopy } from "./lib/mkv-protected-copy-contract.mjs";
import { summarizeProtectedWindow } from "./lib/mkv-protected-repeat-contract.mjs";
import { validateNativeBatch } from "./lib/persistent-chromium-memory.mjs";

const sessions = [
  [
    "original",
    "evidence/2026-12-20T17-40-34-029Z-mkv-subrip-original.json",
    "f774e0a46f9762a9c9fdeff1204422d844b03ac78d84af6a4e6b9375d9c070d9"
  ],
  [
    "recovery",
    "evidence/2026-12-20T17-42-27-182Z-mkv-subrip-recovery.json",
    "38fd48cbb736eb46f516561983c5dc354c77374e2521a67438b3dc4a852428aa"
  ],
  [
    "fresh",
    "evidence/2026-12-20T17-44-22-439Z-mkv-subrip-fresh.json",
    "6cee23ab090461f8e86f2aa6c4905a5d2a1d6033da91fd7e55b484f245c787a7"
  ]
];
const root = new URL("../", import.meta.url);
const output = "1a99be62f6be4c826fd18c01324b2226ed788ada80e9b0857356a6bd05d2d130";
const source = { bytes: mkvProtectedCopy.bytes, sha256: mkvProtectedCopy.sha256 };
const rows = [], round = n => Number(n.toFixed(3)), MiB = 1048576;
let build;
const checked = async (file, expected) => {
  const data = await readFile(new URL(file, root));
  assert.equal(createHash("sha256").update(data).digest("hex"), expected, file);
  return data;
};
for (const [mode, file, pin] of sessions) {
  const r = JSON.parse(await checked(file, pin));
  assert.equal(r.status, "passed-mkv-subrip-" + mode);
  assert.ok(r.headless && r.windowsHide && r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  assert.ok(r.blank.stable && r.loaded.stable);
  assert.deepEqual(r.originalBefore, source);
  assert.deepEqual(r.originalAfter, source);
  assert.deepEqual([r.failures, r.forbiddenRequests, r.pageErrors], [[], [], []]);
  const identity = { browser: r.browser, sourcePins: r.sourcePins };
  build ??= identity;
  assert.deepEqual(identity, build);
  assert.deepEqual(r.jobs.map(j => j.state), mode === "recovery" ? ["cancelled", "complete", "error", "complete"] :
    Array(mode === "original" ? 3 : 1).fill("complete"));
  assert.equal(r.conversions, r.jobs.filter(j => j.state === "complete").length);
  assert.equal(r.archive.file, file.replace(".json", "-native.json.gz"));
  const samples = JSON.parse(gunzipSync(await checked(r.archive.file, r.archive.sha256), { maxOutputLength: 32 * MiB }));
  for (let n = 0; n < samples.length; n += 256)
    validateNativeBatch({ samples: samples.slice(n, n + 256), observerCpuMs: 0, overflow: false }, r.browserBirth.pid, n);
  for (const [i, job] of r.jobs.entries()) {
    const { start, end, metrics: m, state, validation: v } = job;
    const memory = summarizeProtectedWindow(samples, { start, end }, r.blank.privateBytes);
    assert.deepEqual(memory, job.memory);
    assert.equal(memory.unavailableSamples, 0);
    assert.equal(memory.incrementalPrivateMiB, job.observedPeakMiB);
    assert.deepEqual(job.choices, ["Choose a track", "Stream 3 · track 3 · en"]);
    assert.ok(job.selection.completeOriginalSelected && !job.selection.sourceCopyCreated && job.outputRemoved);
    assert.deepEqual([m.pendingOperations, m.peakPendingOperations, m.queuedBytes, m.activeWorkerCount], [0, 1, 0, 1]);
    assert.ok(m.maxReadChunkBytes > 0 && m.maxReadChunkBytes <= 262144 && m.maxWriteChunkBytes <= 32768 &&
      m.peakQueuedBytes > 0 && m.peakQueuedBytes <= 32768);
    const cleanup = (job.after.privateBytes - r.loaded.privateBytes) / MiB;
    assert.ok(job.after.stable && cleanup === job.cleanupAboveIdleMiB && cleanup <= 96);
    assert.equal(m.peakWasmMemoryBytes, 0);
    if (state === "complete") {
      assert.equal(m.inputBytes, source.bytes);
      assert.equal(m.outputBytes, 186087);
      assert.ok(job.binding.uniquePhysicalMatch && !job.binding.convertedCopyCreated);
      assert.ok(v.passed && v.bytes === m.outputBytes && v.sha256 === output);
      assert.ok(job.warnings.some(w => /Video, audio.*excluded/.test(w)));
      if (i === (mode === "recovery" ? 1 : 0)) {
        for (const proof of [v.packets, v.reader]) assert.ok(proof.exactTextAndTiming && proof.count === 2590);
        assert.equal(v.packets.packetManifestSha256, "9b5c16f18c8720fecbb7e14b1690a9b3d07c605c8b26e3fa3187aacb93404a3b");
        assert.equal(v.reader.packetManifestSha256, "4e33adfb0674fd960888f2248e15b9278804df2abad4f79f0a224b2377b2b723");
      } else assert.ok(v.sameAsVerifiedOutput);
    } else {
      assert.ok(job.emptyOrAbsent);
      if (state === "error") assert.match(job.error, /destination rejected a bounded write/i);
      else assert.ok(job.acknowledged > 0);
    }
    const active = samples.filter(s => Date.parse(s.timestamp) >= start && Date.parse(s.timestamp) <= end);
    rows.push({ session: mode, job: i + 1, state, seconds: round(m.elapsedMs / 1000),
      sourceBytes: source.bytes, readBytes: m.inputBytes, outputBytes: m.outputBytes,
      validationBytes: v?.bytes ?? null, sha256: v?.sha256 ?? null,
      inputMiBps: round(m.inputBytes / MiB * 1000 / m.elapsedMs),
      blankMiB: r.blank.privateBytes / MiB, loadedMiB: r.loaded.privateBytes / MiB,
      incrementalPrivateMiB: memory.incrementalPrivateMiB, aboveLoadedMiB: (memory.peak.privateBytes - r.loaded.privateBytes) / MiB,
      cleanupMiB: cleanup, rssMiB: Math.max(...active.map(s => s.rssBytes)) / MiB,
      activeSamples: memory.validSamples, missing: memory.unavailableSamples,
      peakPendingOperations: m.peakPendingOperations, peakQueuedBytes: m.peakQueuedBytes,
      readChunkBytes: m.maxReadChunkBytes, writeChunkBytes: m.maxWriteChunkBytes,
      peakWasmMemoryBytes: m.peakWasmMemoryBytes, sharedBytes: m.sharedArrayBufferBytes,
      workers: m.activeWorkerCount, observedPageHeapBytes: job.peakPageHeapObserved, removed: job.outputRemoved });
  }
}
const runs = rows.filter(r => r.session === "original");
assert.equal(runs.length, 3);
const incrementalPrivateMiB = Math.max(...rows.map(r => r.incrementalPrivateMiB));
const summary = { profileId: "mkv-to-srt", passed: true, limitMiB: 250, source, incrementalPrivateMiB,
  checks: { processTreePrivateMemory: true, repeatableOutputHash: true, pendingOperations: true,
    queuedBytes: true, readChunkBytes: true, writeChunkBytes: true, wasmMemoryBytes: true, cleanupRecovery: true },
  browser: build.browser.version, headless: true, windowsHide: true, directDirectoryAdapter: true,
  scope: "Single selected UTF-8 SubRip track. Exact bytes and timing for 2590 cues, not a video output or native picker test.",
  sessions, runs, additional: rows.slice(3) };
const csv = [Object.keys(rows[0]).join(","), ...rows.map(r => Object.values(r).join(","))].join("\n") + "\n";
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>MKV → SRT • Chrome memory and fidelity</title><style>
body{margin:2rem auto;max-width:55rem;padding:0 1rem;color:#183345;font:16px/1.5 system-ui}
small{color:#395b6a}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
td,th{text-align:right;border-bottom:1px solid #d5dee6;padding:.5rem}td:first-child,th:first-child{text-align:left}
.bar{background:#076f7d;height:.7rem}a{color:#00668e}.scale{min-width:8rem;border-right:2px solid #a73725}
.scroll{overflow-x:auto}</style><main><small>20 December 2026 · headless Chrome ${summary.browser} · selected directory adapter</small>
<h1>MKV → SubRip subtitles</h1><p>Six matching 186,087-byte saves. All 2,590 cue payloads and timestamps matched independently.
Video, audio, attachments and other tracks are not part of SRT. Source: 2,958,573,265 bytes. No retained output.</p>
<h2>Peak increase: ${round(incrementalPrivateMiB)} MiB</h2>
<p>Complete Chrome tree private memory during each job minus the stable blank baseline. Bars end at 250 MiB. Cleanup is measured against loaded idle.</p>
<div class="scroll"><table><thead><tr><th>Session / job</th><th>Outcome</th><th>Seconds</th><th>Peak MiB</th><th>0–250</th><th>Cleanup MiB</th></tr></thead>
<tbody>${rows.map(r => `<tr><td>${r.session} / ${r.job}</td><td>${r.state === "error" ? "write rejected" : r.state}</td><td>${r.seconds}</td>
<td>${round(r.incrementalPrivateMiB)}</td><td class="scale"><div class="bar" style="width:${r.incrementalPrivateMiB / 2.5}%"></div></td><td>${round(r.cleanupMiB)}</td></tr>`).join("")}</tbody></table></div>
<p>One pending write at most. ${rows.reduce((n,r) => n+r.activeSamples,0)} active samples; none missing. Cancellation and a rejected write left empty or absent files before removal.</p>
<p>Session receipts: ${sessions.map(([mode,file]) => `<a href="${file.split("/").at(-1)}">${mode}</a>`).join(" · ")}</p></main></html>\n`;
const base = sessions[0][1].replace("-subrip-original.json", "-to-srt-stress");
for (const [ext, data] of [["json", JSON.stringify(summary, null, 2)+"\n"], ["html", html], ["csv", csv]]) {
  const target = new URL(base+"."+ext, root);
  if (process.argv[2] === "--check") assert.equal(await readFile(target, "utf8"), data);
  else await writeFile(target, data, { flag: "wx" });
}
console.log(JSON.stringify({ profileId: summary.profileId, jobs: rows.length, saves: rows.filter(r=>r.state === "complete").length,
  incrementalPrivateMiB, stressFile: base+".json" }));
