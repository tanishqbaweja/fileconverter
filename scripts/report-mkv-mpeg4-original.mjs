// Offline full-source diagnostic. Never runs conversions or touches media.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { createGunzip } from "node:zlib";
import { validateNativeBatch } from "./lib/persistent-chromium-memory.mjs";
import { LOSSLESS_NATIVE_LIMITS as limits } from "./lib/lossless-native-memory-journal.mjs";
import { samplePhase, requireMpeg4Recovery } from "./lib/check-mkv-mpeg4-original.mjs";

const MiB = 1048576, round = n => Number(n.toFixed(3));
const stamp = "2026-12-20T16-43-03-385Z";
const pin = "0744ab015b2271924c684ddae0f3a297e72a131ea5ef4fa6e8038471cfb0d293";
const base = new URL("../evidence/" + stamp + "-mkv-mpeg4-original", import.meta.url);
const file = ext => new URL(base.href + ext);
const bytes = await readFile(file(".json"));
assert.ok(process.argv.length === 2 || (process.argv.length === 3 && process.argv[2] === "--check"));
assert.equal(createHash("sha256").update(bytes).digest("hex"), pin);
const r = JSON.parse(bytes), { fullJob: job, archive, browserBirth, blank, loaded } = r;
assert.deepEqual(r.originalAfter, r.originalBefore);
assert.deepEqual(r.forbiddenRequests, []);
assert.ok(r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent && job.outputRemoved);
assert.ok(job.workerClosedAt >= job.start && job.end >= job.start);
assert.ok(archive.complete && archive.replayed);
assert.equal(r.status, "failed-private-mkv-mpeg4-aac");
assert.equal(r.conversions, 0);
assert.equal(job.cleanup.terminalState, "cancelled");
assert.ok(job.cleanup.cancellationRequested);
assert.deepEqual([job.terminal.queuedBytes, job.terminal.pendingOperations], [0, 0]);
const readers = job.terminal.mkvInputLifecycle;
assert.ok(readers.opened && readers.released === readers.opened && readers.releaseFailures === 0);
assert.ok(job.cleanupAboveIdleMiB <= 96);
assert.deepEqual([job.metrics.peakQueuedBytes, job.metrics.peakPendingOperations, job.metrics.peakWasmMemoryBytes],
  [262144, 1, 64 * MiB]);
assert.equal(archive.file, "evidence/" + stamp + "-mkv-mpeg4-original-native.ndjson.gz");
await requireMpeg4Recovery(r);
const raw = createHash("sha256"), packed = createHash("sha256");
const input = createReadStream(file("-native.ndjson.gz"), { highWaterMark: limits.readChunkBytes });
const decoder = createGunzip({ chunkSize: limits.readChunkBytes });
let total = 0, compressed = 0, seq = 0, carry = "", previous = null;
let peak = null, rss = null, count = 0, missing = 0, maxGap = 0, before;
const buckets = new Map();
input.on("error", err => decoder.destroy(err));
input.on("data", chunk => { packed.update(chunk); compressed += chunk.length; });
const utf8 = new TextDecoder("utf-8", { fatal: true });
try {
  for await (const chunk of input.pipe(decoder)) {
    raw.update(chunk); total += chunk.length;
    assert.ok(total <= limits.fileBytes);
    carry += utf8.decode(chunk, { stream: true });
    let end;
    while ((end = carry.indexOf("\n")) >= 0) {
      assert.ok(end < limits.recordBytes);
      const { sample: s, observerCpuMs } = JSON.parse(carry.slice(0, end));
      carry = carry.slice(end + 1);
      seq = validateNativeBatch({ samples: [s], observerCpuMs, overflow: false }, browserBirth.pid, seq);
      const at = Date.parse(s.timestamp);
      assert.ok(at >= (previous ?? at));
      maxGap = Math.max(maxGap, at - (previous ?? at)); previous = at;
      assert.equal(samplePhase(job, at), s.phase);
      if (at < job.start && s.processes) before = s;
      if (s.phase !== "conversion") continue;
      if (!s.processes) { missing++; continue; }
      count++;
      if (!peak || s.privateBytes > peak.privateBytes) peak = s;
      if (!rss || s.rssBytes > rss.rssBytes) rss = s;
      const index = Math.floor((at - job.start) / 5000);
      assert.ok(index >= 0 && index < 4400);
      if (!buckets.has(index) || s.privateBytes > buckets.get(index).privateBytes)
        buckets.set(index, { at, privateBytes: s.privateBytes, rssBytes: s.rssBytes });
    }
    assert.ok(carry.length <= limits.recordBytes);
  }
} finally { input.destroy(); decoder.destroy(); }
assert.equal(carry + utf8.decode(), "");
assert.deepEqual([total, raw.digest("hex"), compressed, packed.digest("hex"), seq, maxGap],
  [archive.rawBytes, archive.rawSha256, archive.bytes, archive.sha256, archive.records, archive.maximumGapMs]);
assert.ok(before && peak && rss);
assert.deepEqual([count, missing, peak.sequence, peak.privateBytes, rss.sequence, rss.rssBytes],
  [job.memory.validSamples, job.memory.unavailableSamples, job.memory.peak.sequence, job.memory.peak.privateBytes,
    job.memory.rssPeak.sequence, job.memory.peakRssBytes]);
const delta = bytes => (bytes - blank.privateBytes) / MiB;
const cancelAt = Number(/Full Chrome tree exceeded 250 MiB: ([\d.]+)/.exec(job.interruption)?.[1]);
assert.ok(cancelAt > 250 && cancelAt <= delta(peak.privateBytes));
assert.equal(job.memory.incrementalPrivateMiB, delta(peak.privateBytes));
assert.ok(delta(peak.privateBytes) > 250);
assert.equal(missing, 0);
const birth = p => p.pid + ":" + p.creationFileTime;
const labels = new Map(r.observer.birthTypeCapture.records.map(p => [birth(p), p]));
const pre = new Map(before.processes.map(p => [birth(p), p.privateBytes]));
const processes = peak.processes.map(p => {
  const match = labels.get(birth(p));
  const role = match?.status === "classified" ? match.utilitySubtype ?? match.type : p.type;
  return { pid: p.pid, role, privateMiB: round(p.privateBytes / MiB), rssMiB: round(p.rssBytes / MiB),
    atStart: pre.has(birth(p)), changeSinceSelectionMiB: round((p.privateBytes - (pre.get(birth(p)) ?? 0)) / MiB) };
}).sort((a, b) => b.changeSinceSelectionMiB - a.changeSinceSelectionMiB);
const rows = [...buckets.values()].map(p => [
  round((p.at - job.start) / 1000), round(delta(p.privateBytes)), round(p.privateBytes / MiB), round(p.rssBytes / MiB),
]);
const summary = { status: r.status, protectedSourceBytes: r.originalBefore.bytes, completedSaves: r.conversions,
  failure: job.interruption ?? null, terminalState: job.cleanup.terminalState,
  activeSeconds: round((job.end - job.start) / 1000), mediaSecondsObserved: job.metrics.mediaProcessedUs / 1e6,
  outputBytesObserved: job.metrics.outputBytes, blankMiB: round(blank.privateBytes / MiB), loadedMiB: round(loaded.privateBytes / MiB),
  wholeTreePeakMiB: round(peak.privateBytes / MiB), incrementalMiB: round(delta(peak.privateBytes)),
  conversionOnlyMiB: round((peak.privateBytes - loaded.privateBytes) / MiB), peakRssMiB: round(rss.rssBytes / MiB),
  peakSeconds: round((Date.parse(peak.timestamp) - job.start) / 1000), validSamples: count, missingSamples: missing,
  cleanupAboveLoadedMiB: round(job.cleanupAboveIdleMiB), workerClosed: true, originalUnchanged: true, ownedOutputAndProfileRemoved: true,
  processesAtPeak: processes, receiptSha256: pin, journalSha256: archive.sha256 };
const csv = ["active_seconds,incremental_private_MiB,tree_private_MiB,concurrent_tree_RSS_MiB", ...rows.map(row => row.join(","))].join("\n") + "\n";
const escape = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const x = t => 50 + t / summary.activeSeconds * 800;
const limit = Math.max(summary.incrementalMiB, 250) * 1.1;
const y = n => 245 - n / limit * 215;
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Full-source MKV video test</title><style>
body{max-width:56rem;margin:2rem auto;font:16px/1.55 system-ui;color:#152536;padding:0 1rem}
table{width:100%;border-collapse:collapse}th,td{text-align:right;padding:.4rem;border-bottom:1px solid #d7dee5}
th:first-child,td:first-child{text-align:left;overflow-wrap:anywhere}svg{width:100%}text{font-size:14px}small{color:#425567}
</style><main><small>${escape(r.startedAt)} • Headless Chrome • private CPU build</small>
<h1>HEVC → MPEG-4 Part 2 with AAC</h1>
<p>Chrome exceeded the 250 MiB limit. The live check requested cancellation at ${round(cancelAt)} MiB.
Memory kept rising until the worker stopped. No full MP4 was saved.</p>
<p>${summary.mediaSecondsObserved} seconds of media reported, ${summary.outputBytesObserved.toLocaleString("en-US")} output bytes observed.
Original intact; output and profile removed.</p>
<h2>${summary.incrementalMiB} MiB above blank</h2>
<p>${summary.wholeTreePeakMiB} MiB peak private − ${summary.blankMiB} MiB blank.
Loaded idle: ${summary.loadedMiB} MiB. Peak RSS: ${summary.peakRssMiB} MiB.
${count} valid active samples, ${missing} missing.</p>
<svg viewBox="0 0 900 275" role="img" aria-label="Peak incremental private memory per five-second interval">
<path stroke="#90a0a8" fill="none" d="M50 15V245H850"/>
<path stroke="#b42a31" stroke-dasharray="6 4" d="M50 ${y(250)}H850"/>
<text x="6" y="${y(250)+5}">250</text><text x="50" y="266">0 s</text>
<text x="850" y="266" text-anchor="end">${summary.activeSeconds} s</text>
<polyline points="${rows.map(([t,v]) => round(x(t))+","+round(y(v))).join(" ")}" fill="none" stroke="#006c87" stroke-width="3"/>
<circle fill="#102c46" cx="${x(summary.peakSeconds)}" cy="${y(summary.incrementalMiB)}" r="5"/></svg>
<small>Highest simultaneous tree increase per 5 s. Dashed line: 250 MiB limit. Dot: absolute peak.</small>
<h2>Processes at the peak • ${summary.peakSeconds} s</h2>
<table><thead><tr><th>Role</th><th>PID</th><th>Private MiB</th><th>Change since selection</th></tr></thead><tbody>
${processes.map(p => `<tr><td>${escape(p.role)}</td><td>${p.pid}</td><td>${p.privateMiB}</td><td>${p.changeSinceSelectionMiB}${p.atStart ? "" : " (new)"}</td></tr>`).join("")}
</tbody></table><p>All processes count, including unknown roles. Change compares matching process births with the last pre-start sample; it does not set the acceptance baseline.</p></main></html>\n`;
for (const [ext, output] of [["-summary.json", JSON.stringify(summary, null, 2) + "\n"], ["-summary.csv", csv], ["-summary.html", html]]) {
  if (process.argv[2] === "--check") assert.equal(await readFile(file(ext), "utf8"), output);
  else await writeFile(file(ext), output, { flag: "wx" });
}
console.log(JSON.stringify({ ...summary, processesAtPeak: processes.slice(0, 3) }));
