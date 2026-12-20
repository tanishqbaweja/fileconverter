// Independent reconstruction of both large, private, CPU-only WebM runs.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { readAvcWebm, verifyAvcWebmJob } from "./lib/avc-webm-evidence.mjs";
const cases = [
  ["evidence/2026-12-20T22-53-51-790Z-avc-webm-vp9-stress.json", "a8ce8bbb02a04cff9ff065c1b536f93e26a3acff0ea9533295352cce8459fd07", "vp9"],
  ["evidence/2026-12-20T23-00-11-151Z-avc-webm-vp8-stress.json", "2d0875f70706ec1b8fe5595c46606e6b39ad38afda2c845d81a6daa07f94e617", "vp8"],
];
const rows = [], sessions = [];
let initial;
for (const [file, pin, codec] of cases) {
  const { report: r, samples } = await readAvcWebm(file, pin);
  assert.equal(r.status, "passed-private-avc-webm-" + codec + "-stress");
  assert.deepEqual([r.failures, r.forbiddenRequests, r.pageErrors], [[], [], []]);
  assert.deepEqual([r.jobs.length, r.conversions], [3, 3]);
  assert.equal(r.staged.archiveSha256, "4890e519e355f60fff2cf2736ea4cdde912a318e21df1fb80cc2f743deb73c69");
  assert.equal(r.staged.build.head, "bb4413d7026ae28078bce301b644cd00cf0442d4");
  assert.equal(r.staged.build.run, "50690598918");
  assert.equal(r.staged.manifestSha256, "545eb4b703ffd5b79aa4e5d1308bf647ff7c912e38082aa389fa63007c9de6eb");
  if (initial) {
    assert.notEqual(r.browserBirth.createdAt, initial.browserBirth.createdAt);
    for (const key of ["inputs", "sourcePins", "browser"]) assert.deepEqual(r[key], initial[key]);
    assert.deepEqual(r.staged.build, initial.staged.build);
  }
  initial = r;
  sessions.push({ file, pin, archive: r.archive, browser: r.browser.version, codec });
  for (const [index, j] of r.jobs.entries()) {
    const row = verifyAvcWebmJob(r, samples, index);
    assert.equal(row.mode, "solo");
    assert.equal(row.id, codec === "vp9" ? "h264-to-webm-vp9" : "h264-to-webm");
    assert.deepEqual([row.state, row.frames, row.fps, row.seconds], ["complete", 1560, 24, 65]);
    assert.deepEqual(j.validation, r.jobs[0].validation);
    const active = samples.filter(s => Date.parse(s.timestamp) >= j.start && Date.parse(s.timestamp) <= j.end);
    const m = j.metrics;
    assert.ok(active.every(s => s.rssBytes > 0));
    rows.push({ ...row, save: index + 1, sourceMiBPerSecond: row.bytes / 1048576 * 1000 / row.elapsedMs,
      blankPrivate: r.blank.privateBytes, loadedPrivate: r.loaded.privateBytes, peakPrivate: j.memory.peak.privateBytes,
      activeAboveIdleMiB: (j.memory.peak.privateBytes - r.loaded.privateBytes) / 1048576,
      peakRss: Math.max(...active.map(s => s.rssBytes)), maxRead: m.maxReadChunkBytes, maxWrite: m.maxWriteChunkBytes,
      maxQueued: m.peakQueuedBytes, maxPending: m.peakPendingOperations, shared: m.sharedArrayBufferBytes });
  }
}
const report = { sessions, rows, release: false, interpretation:
  "Private production-browser trial only. Independent FFprobe timestamps and FFmpeg decode, 65 seconds at 24 fps. No user files, native picker, audio, published replacement or speed-superiority claim." };
const csv = [Object.keys(rows[0]).join(","), ...rows.map(row => Object.values(row).join(","))].join("\n") + "\n";
const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<title>Private raw AVC → WebM | 145.8 MB trials</title>
<style>body{font:16px/1.55 system-ui;max-width:1060px;margin:6% auto;padding:0 1em;color:#17374d}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}th,td{text-align:right;padding:.5em;border-bottom:1px solid #d2dedf}meter{width:100%;min-width:6em}small{color:#40586a}</style>
<h1>H.264 to WebM · 145,801,019 bytes</h1>
<p>CPU-only browser encoding. Six independently decoded outputs, 1,560 pictures each. All 65 seconds at 24 fps. No audio in the original elementary stream. One fresh headless Chrome session per codec. No release approval.</p>
<table><tr><th>Profile</th><th>Save</th><th>Worker s</th><th>MiB/s</th><th>Output B</th><th>SSIM</th><th>Peak MiB</th><th>0–250 MiB</th><th>Cleanup Δ</th></tr>
${rows.map(r => `<tr><td>${r.id}</td><td>${r.save}</td><td>${(r.elapsedMs / 1000).toFixed(3)}</td><td>${r.sourceMiBPerSecond.toFixed(2)}</td><td>${r.output}</td><td>${r.ssim.toFixed(5)}</td><td>${r.peakMiB.toFixed(3)}</td><td><meter max="250" value="${r.peakMiB}"></meter></td><td>${r.cleanupMiB.toFixed(3)}</td></tr>`).join("\n")}
</table><p>Peak private memory above clean blank Chrome, complete process tree. Cleanup relative to loaded idle in MiB. Reads, writes and queues ≤256 KiB. At most one outstanding write. No converted files kept.</p>
<small>Worker time excludes setup, independent validation and cleanup. SSIM is measured on every decoded frame after scaling the reference. Handled timestamps have rounding errors below 0.5 ms.</small></html>\n`;
const base = cases[1][0].replace("-vp8-stress.json", "-repeat-comparison");
assert.ok(process.argv.length === 3 && ["--check", "--create"].includes(process.argv[2]));
for (const [ext, contents] of Object.entries({ json: JSON.stringify(report, null, 2) + "\n", csv, html })) {
  const file = new URL("../" + base + "." + ext, import.meta.url);
  if (process.argv[2] === "--create") await writeFile(file, contents, { flag: "wx" });
  else assert.equal(await readFile(file, "utf8"), contents);
}
console.log(JSON.stringify({ base, outputs: rows.length, frames: rows.reduce((n, r) => n + r.frames, 0), release: false }));
