// Recreate a compact comparison without starting Chrome or opening a media file.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { checkMpeg4RateAndQuality } from "./lib/check-mkv-mpeg4-aac.mjs";
import { replay, sameSettings } from "./lib/mkv-mpeg4-aac-replay.mjs";

const receipts = [
  ["Frame clock", "evidence/2026-12-20T15-32-21-017Z-mkv-mpeg4-aac.json",
    "0d98a82298482f300791d528101ba08619662f5f89744c378462bf30f874ff93"],
  ["Corrected clock", "evidence/2026-12-20T15-39-37-795Z-mkv-mpeg4-aac.json",
    "bf8f54cc3c08a50a94e786560b20e1c9cf410c810fcfa1d5f4d55492691bcdae"],
  ["RD", "evidence/2026-12-20T15-46-59-709Z-mkv-mpeg4-aac-rd.json",
    "c5b5090a0ac64f756bebeee6b1f4e973e9577f6b4d8588aa26eca70eacb8791b"],
  ["RD + trellis", "evidence/2026-12-20T15-48-32-081Z-mkv-mpeg4-aac-trellis.json",
    "ba249d014c956dee6f4496c612be001858408bf07e8ef83ea7811cbe6fcaf3c0"],
  ["Four vectors", "evidence/2026-12-20T16-00-35-749Z-mkv-mpeg4-aac-motion.json",
    "ba4567c13442955e16c1593d5f8f4216c3acf26f7cededed67a0c91779908cb5"],
  ["Four vectors + B", "evidence/2026-12-20T16-02-06-993Z-mkv-mpeg4-aac-bidir.json",
    "83a209527182c9fe4db0493f63384cbe2817eed99b3f5768646408fcc395c501"],
  ["Single vector + B", "evidence/2026-12-20T16-09-24-952Z-mkv-mpeg4-aac-bframes.json",
    "a3aafb0679c49d0c8afa37d774bfc59599f33d646e7a182ff7f3eae4b451da99"],
  ["Single vector + B + RD", "evidence/2026-12-20T16-10-47-963Z-mkv-mpeg4-aac-bframesrd.json",
    "cf30726e5b4486848ffaffbff4e5cd3a24c1b7073358b3c191df7679829383c6"],
];
const rows = [];
const round = n => Number(n.toFixed(3));
let baseline;
for (const [label, file, hash] of receipts) {
  const report = await replay(file, hash);
  if (baseline) sameSettings(baseline, report);
  else baseline = report;
  const { build } = report.staged;
  for (const [i, j] of report.jobs.entries()) {
    const { metrics: m, validation: v } = j;
    const source = report.inputs[i].facts, [video] = v.structure.streams;
    const quality = checkMpeg4RateAndQuality(video, v.ssim);
    const { rateWithin15Percent: rateOk, ssimAtLeast098: qualityOk } = quality;
    // The first fixture result predates the rate gate. It still fails on replay.
    if (v.quality) {
      assert.deepEqual(v.quality, quality);
      assert.equal(v.passed, rateOk && qualityOk);
    }
    assert.equal(j.state, "complete");
    assert.equal(m.inputBytes, Number(source.size));
    assert.equal(m.outputBytes, Number(v.structure.format.size));
    assert.equal(m.mkvInputLifecycle.opened, m.mkvInputLifecycle.released);
    assert.equal(m.mkvInputLifecycle.releaseFailures, 0);
    assert.deepEqual([m.audioInputTransport.explicitBufferAllocations, m.pendingOperations, m.queuedBytes], [1, 0, 0]);
    for (const key of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"])
      assert.ok(m[key] > 0 && m[key] <= 262144);
    assert.ok(j.binding.uniquePhysicalMatch && !j.binding.convertedCopyCreated);
    if (v.pictures) {
      const b = v.pictures.output;
      assert.equal(b.I + b.P + b.B, v.pts.count);
      assert.equal(v.decodeOrder.count, v.pts.count);
      assert.equal(v.decodeOrder.reordered > 0, b.B > 0);
      assert.ok(b.longestBRun <= 2);
    }
    rows.push({
      label, run: build.run, input: j.sourceCodec, frames: v.pts.count, bFrames: v.pictures?.output.B ?? null,
      inputBytes: m.inputBytes, outputBytes: m.outputBytes, videoBps: quality.actual, targetBps: quality.target,
      ssim: v.ssim, rateOk, qualityOk, result: !rateOk ? "bitrate" : !qualityOk ? "quality" : "pass",
      ptsErrorSeconds: v.pts.maxErrorSeconds, aacPackets: v.aac.packets, skipSamples: v.aac.initialSkipSamples,
      seconds: round(m.elapsedMs / 1000), fps: round(1000 * v.pts.count / m.elapsedMs),
      inputMiBPerSecond: round(1000 * m.inputBytes / (1048576 * m.elapsedMs)),
      blankMiB: round(report.blank.privateBytes / 1048576), idleMiB: round(report.loaded.privateBytes / 1048576),
      loadedOverBlankMiB: round((report.loaded.privateBytes - report.blank.privateBytes) / 1048576),
      peakAboveBlankMiB: round(j.memory.incrementalPrivateMiB),
      peakAboveIdleMiB: round((j.memory.peak.privateBytes - report.loaded.privateBytes) / 1048576),
      rssAtPrivatePeakMiB: round(j.memory.peak.rssBytes / 1048576), cleanupOverIdleMiB: round(j.cleanupAboveIdleMiB),
      activeSamples: j.memory.validSamples, unavailable: j.memory.unavailableSamples, peakQueueBytes: m.peakQueuedBytes,
      readMax: m.maxReadChunkBytes, writeMax: m.maxWriteChunkBytes, pendingMax: m.peakPendingOperations,
      wasmBytes: m.peakWasmMemoryBytes, sharedBytes: m.sharedArrayBufferBytes, workers: m.activeWorkerCount,
    });
  }
}
const base = receipts.at(-1)[1].replace(".json", "-comparison");
const summary = {
  scope: "Private MKV → MPEG-4 Part 2 + AAC. One headless session per engine, one run per fixture. No speedup or release claim.",
  browser: baseline.browser.version, publicAcceptance: false,
  memory: "Complete Chrome tree peak private bytes during conversion minus same clean session stable blank, divided by 1048576.",
  receipts, rows,
};
const csv = [Object.keys(rows[0]), ...rows.map(r => Object.values(r))].map(row => row.join(",")).join("\n") + "\n";
const meter = (value, max) => '<meter min="0" max="' + max + '" value="' + value + '"></meter> ' + value;
const html = `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>MKV encoder comparison · 20 Dec 2026</title>
<style>
body{margin:3vw;font:16px/1.5 system-ui;color:#203645}p{max-width:90ch}h1,h2{line-height:1.1}
table{border-collapse:collapse;font-variant-numeric:tabular-nums}td,th{padding:.48em .7em;border-bottom:1px solid #cddddd;text-align:right;white-space:nowrap}
th:first-child{text-align:left}a{color:#00625c}meter{width:7em}td:last-child{color:#942a1f}td.pass:last-child{color:#00625c}
</style><h1>MKV video with copied AAC · 20 Dec 2026</h1>
<p>${summary.scope} Chrome ${summary.browser}. Video target 2 Mbit/s ±15%; decoded picture SSIM ≥0.98;
full-tree private increase ≤250 MiB. All listed files matched input presentation timestamps, compressed AAC and full decoded audio.
Times exclude browser startup and validation. Click an engine label for the raw test and journal reference.</p>
${["hevc", "h264"].map((codec,i) => `<h2>${i ? "H.264 · 640×360 · 96 frames" : "HEVC · 1280×720 · 288 frames"}</h2>
<table><thead><tr><th>Encoder</th><th>Mbit/s</th><th>SSIM</th><th>Seconds</th><th>FPS</th><th>MiB over blank</th><th>Output B</th><th>Result</th></tr></thead>
<tbody>${rows.filter(r => r.input === codec).map((r,j) => `<tr>
<th><a href="${receipts[j][1].slice(9)}">${r.label}</a></th><td>${round(r.videoBps / 1e6)}</td><td>${r.ssim}</td>
<td>${meter(r.seconds,Math.max(...rows.map(row => row.seconds)))}</td><td>${r.fps}</td>
<td>${meter(r.peakAboveBlankMiB,250)}</td><td>${r.outputBytes.toLocaleString("en-US")}</td>
<td class="${r.result}">${r.result === "pass" ? "Pass" : "Failed " + r.result}</td></tr>`).join("")}</tbody></table>`).join("")}
<p>${summary.memory} See <a href="${base.slice(9)}.csv">CSV</a> and <a href="${base.slice(9)}.json">JSON</a>.
The earliest result predates bitrate enforcement and is rechecked here. Blank B-frame counts mean not measured.</p></html>\n`;
for (const [ext, content] of Object.entries({ json: JSON.stringify(summary, null, 2) + "\n", csv, html })) {
  const path = new URL("../" + base + "." + ext, import.meta.url);
  if (process.argv.includes("--preview")) continue;
  if (!process.argv.includes("--check")) {
    try { await writeFile(path, content, { flag: "wx" }); }
    catch (e) { if (e.code !== "EEXIST") throw e; }
  }
  assert.equal(await readFile(path, "utf8"), content, base + "." + ext);
}
console.log(JSON.stringify({ base, rows: rows.length, activeSamples: rows.reduce((n, r) => n + r.activeSamples, 0) }));
