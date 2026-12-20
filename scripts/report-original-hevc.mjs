// Rebuild the diagnostic from authenticated receipts without touching media.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { hevcWindow, checkHevcOutput } from "./lib/check-original-hevc.mjs";
import { mkvProtectedCopy } from "./lib/mkv-protected-copy-contract.mjs";
import { validateNativeBatch } from "./lib/persistent-chromium-memory.mjs";

const root = new URL("../", import.meta.url);
const MiB = 1048576, round = n => Number(n.toFixed(3));
const pinned = async (file, expected) => {
  const bytes = await readFile(new URL(file, root));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), expected);
  return bytes;
};
const receipts = [
  [
    "Original",
    "evidence/2026-12-20T16-53-13-377Z-mkv-hevc-baseline.json",
    "b27d1f135f394db72533af9b1437c146496634fcc02e3fa418cdd4f870ea4dfb"
  ],
  [
    "Shared repeat",
    "evidence/2026-12-20T16-57-56-023Z-mkv-hevc-repeat.json",
    "7ad32dabbaf59a8fb79a96a157727e5b65291a923d5f3b9c47df40e11b8cacfd"
  ],
  [
    "Shared recovery",
    "evidence/2026-12-20T17-01-49-935Z-mkv-hevc-recovery.json",
    "840794866d3e6856c207dec04de47cd4bacca365f5db8efa037df82a7d27b686"
  ],
  [
    "Single recovery",
    "evidence/2026-12-20T17-08-11-513Z-mkv-hevc-recovery.json",
    "d9ab9c905e31b191a6b8ddeedcca0176a5bfaf84adacf0886e51ce0005aba87e"
  ],
  [
    "Single repeat",
    "evidence/2026-12-20T17-12-00-451Z-mkv-hevc-repeat.json",
    "3ea0071a29a4c85bb9e72f559ed58c4f5f02383d7533898be7202b73e2bc879a"
  ]
];
const rows = [], traces = [], sessions = [];
let sourceBuild, outputSha256;
for (const [label, file, pin] of receipts) {
  const r = JSON.parse(await pinned(file, pin));
  assert.equal(r.archive.file, file.replace(".json", "-native.json.gz"));
  const samples = JSON.parse(gunzipSync(await pinned(r.archive.file, r.archive.sha256), { maxOutputLength: 64 * MiB }));
  assert.ok(r.headless && r.windowsHide && r.blank.stable && r.loaded.stable);
  assert.equal(r.originalBefore.bytes, mkvProtectedCopy.bytes);
  assert.equal(r.originalBefore.sha256, mkvProtectedCopy.sha256);
  assert.deepEqual(r.originalAfter, r.originalBefore);
  assert.deepEqual(r.forbiddenRequests, []);
  assert.ok(r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  const build = { browser: r.browser, module: r.sourcePins["public/engines/remux/within-remux.mjs"],
    wasm: r.sourcePins["public/engines/remux/within-remux.wasm"] };
  sourceBuild ??= build;
  assert.deepEqual(build, sourceBuild);
  for (let i = 0; i < samples.length; i += 256)
    validateNativeBatch({ samples: samples.slice(i, i + 256), overflow: false, observerCpuMs: 0 }, r.browserBirth.pid, i);
  const maxTree = samples.reduce((a, s) => s.processes && (!a || s.privateBytes > a.privateBytes) ? s : a, null);
  const at = Date.parse(maxTree.timestamp);
  sessions.push({ label, file, pin, status: r.status, conversions: r.conversions,
    wholeSessionPeakAboveBlankMiB: round((maxTree.privateBytes - r.blank.privateBytes) / MiB),
    peakAt: maxTree.timestamp, duringConversion: r.jobs.some(j => j.start <= at && j.end >= at) });
  for (const [index, j] of r.jobs.entries()) {
    const memory = hevcWindow(samples, j, r.blank);
    assert.deepEqual(memory, j.memory);
    const cleanup = (j.after.privateBytes - r.loaded.privateBytes) / MiB;
    assert.equal(cleanup, j.cleanupAboveIdleMiB);
    assert.ok(j.outputRemoved && j.after.stable);
    const m = j.metrics, raw = m.hevcExtraction, saved = j.state === "complete";
    const valid = samples.filter(s => Date.parse(s.timestamp) >= j.start && Date.parse(s.timestamp) <= j.end && s.processes);
    const elapsed = j.end - j.start;
    traces.push(valid.map(s => [round((Date.parse(s.timestamp) - j.start) / elapsed), round((s.privateBytes - r.blank.privateBytes) / MiB)]));
    if (saved) {
      const v = j.validation;
      assert.ok(v.passed && !j.binding.convertedCopyCreated && j.binding.uniquePhysicalMatch);
      if (v.probe) checkHevcOutput(v.probe, m.outputBytes, v.sha256, v.annexBHash);
      else assert.ok(v.identicalToFirst && outputSha256);
      outputSha256 ??= v.sha256;
      assert.equal(v.sha256, outputSha256);
      assert.equal(m.inputBytes, mkvProtectedCopy.bytes);
    }
    if (raw && (saved || j.emptyOrAbsent)) {
      assert.deepEqual([raw.input.strategy, raw.input.explicitBufferAllocations, raw.input.inFlight, raw.input.peakInFlight],
        ["persistent-byob", 1, 0, 1]);
      assert.ok(m.mkvInputLifecycle.opened && m.mkvInputLifecycle.opened === m.mkvInputLifecycle.released);
      assert.equal(m.mkvInputLifecycle.releaseFailures, 0);
      assert.deepEqual([m.queuedBytes, m.pendingOperations, m.peakPendingOperations], [0, 0, 1]);
      for (const k of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"])
        assert.ok(m[k] > 0 && m[k] <= 262144);
      if (saved) assert.equal(raw.acknowledgedBytes, m.outputBytes);
    }
    rows.push({ label, job: index + 1, terminal: j.cleanup.terminalState, saved, independentCheck: !!j.validation?.passed,
      seconds: round(m.elapsedMs / 1000), readBytes: m.inputBytes, outputBytesObserved: m.outputBytes,
      outputMiBps: round(m.outputBytes / MiB * 1000 / m.elapsedMs),
      blankMiB: round(r.blank.privateBytes / MiB), loadedMiB: round(r.loaded.privateBytes / MiB),
      incrementalMiB: round(memory.incrementalPrivateMiB), conversionOnlyMiB: round((memory.peak.privateBytes - r.loaded.privateBytes) / MiB),
      cleanupMiB: round(cleanup), rssMiB: round(memory.peakRssBytes / MiB), activeSamples: memory.validSamples,
      missing: memory.unavailableSamples, queuedMax: m.peakQueuedBytes, pendingMax: m.peakPendingOperations,
      workers: m.activeWorkerCount, wasmMiB: m.peakWasmMemoryBytes / MiB, readerOpens: m.mkvInputLifecycle?.opened ?? null,
      nativeWrites: raw?.nativeWrites ?? null, destinationWrites: raw?.destinationWrites ?? null,
      memoryPassed: memory.validSamples > 0 && !memory.unavailableSamples && memory.incrementalPrivateMiB <= 250 && cleanup <= 96,
      removed: j.outputRemoved });
  }
}
const csv = [Object.keys(rows[0]).join(","), ...rows.map(r => Object.values(r).join(","))].join("\n") + "\n";
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>MKV to raw HEVC • full source</title>
<style>
body{max-width:62rem;margin:2rem auto;padding:0 1rem;color:#14344a;font:16px/1.5 system-ui}
small{color:#4c6678}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
th,td{text-align:right;padding:.4rem;border-bottom:1px solid #d5dde2}
th:first-child,td:first-child{text-align:left} .scroll{overflow-x:auto} a{color:#02608a}
svg{width:100%;background:#f6fafb}text{font-size:14px} .fail{color:#a71c2b}
</style><main>
<small>Windows • headless Chrome ${sourceBuild.browser.version} • full input 2,958,573,265 bytes</small>
<h1>MKV to raw HEVC</h1>
<p>Extraction of compressed video, not re-encoding. Raw Annex B omits audio, subtitles, cover art, and the original container timeline. No MP4 claim. All three implementations failed at least one full-source memory gate. No large-file release.</p>
<p>Each verified save contains 2,717,635,525 bytes and matches the digest of the independently normalized source video. A cancelled job has no saved output. Timing excludes inspection and validation.</p>
<div class="scroll"><table><thead><tr><th>Writer / job</th><th>Result</th><th>s</th><th>MiB/s</th><th>Peak MiB</th><th>Cleanup MiB</th></tr></thead><tbody>
${rows.map(r => `<tr><td>${r.label} / ${r.job}</td><td>${r.terminal}</td><td>${r.seconds}</td><td>${r.saved ? r.outputMiBps : "—"}</td><td class="${r.memoryPassed ? "" : "fail"}">${r.incrementalMiB}</td><td>${r.cleanupMiB}</td></tr>`).join("")}
</tbody></table></div>
<h2>Memory during each job</h2>
<p>Peak: full Chrome tree private memory above the same browser’s stable blank. Red line: 250 MiB. Cleanup uses loaded idle as a separate reference. Each trace spans the job from start to terminal state.</p>
${rows.map((r,i) => `<h3>${r.label} / ${r.job} • ${r.activeSamples} samples, ${r.missing} unavailable</h3>
<svg viewBox="0 0 940 176" role="img" aria-label="${r.label} job ${r.job} private memory above blank">
<path stroke="#b42a31" d="M52 80H920" stroke-dasharray="6 4"/><text x="8" y="85">250</text>
<path stroke="#76929f" fill="none" d="M52 8V155H920"/><text x="34" y="159">0</text>
<polyline fill="none" stroke="#006886" stroke-width="2" points="${traces[i].map(([x,y]) => round(52 + 865*x)+","+round(155-y*.3)).join(" ")}"/></svg>`).join("")}
<h2>Whole-session observations</h2><p>Including startup, independent validation and cleanup. No process is subtracted or exempted.</p>
<ul>${sessions.map(s => `<li><a href="${s.file.split("/").at(-1)}">${s.label}</a> · ${s.wholeSessionPeakAboveBlankMiB} MiB over blank · ${s.duringConversion ? "during" : "outside"} conversion</li>`).join("")}</ul></main></html>\n`;
const base = new URL(receipts.at(-1)[1].replace(".json", "-comparison"), root);
const json = { mode: "Public MKV to raw Annex B HEVC video extraction", outputSha256, sessions, rows };
for (const [ext, data] of [["json", JSON.stringify(json, null, 2)+"\n"], ["csv", csv], ["html", html]]) {
  const target = new URL(base.href+"."+ext);
  if (process.argv[2] === "--check") assert.equal(await readFile(target, "utf8"), data);
  else await writeFile(target, data, { flag: "wx" });
}
console.log(JSON.stringify({ sessions: sessions.length, jobs: rows.length, saves: rows.filter(r=>r.saved).length, outputSha256 }));
