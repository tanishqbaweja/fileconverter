// Replay the paired browser receipts without retaining a single media file.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { summarizeProtectedWindow } from "./lib/mkv-protected-repeat-contract.mjs";
import { formula, sha, checkRun } from "./lib/public-stress-measurements.mjs";

const MiB = 1048576;
const route = "3gp-to-m4v";
const load = name => readFile(new URL("../evidence/" + name, import.meta.url));
async function replay([stamp, mode, pin], sources) {
  const stem = stamp + "-3gp-m4v-" + mode;
  const raw = await load(stem + ".json");
  assert.equal(sha(raw), pin);
  const r = JSON.parse(raw);
  assert.equal(r.status, "passed-3gp-m4v-" + mode);
  assert.deepEqual([r.failures, r.pageErrors, r.forbiddenRequests], [[], [], []]);
  assert.ok(r.headless && r.windowsHide && r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  assert.ok(r.blank.stable && r.loaded.stable);
  const packed = await load(stem + "-native.json.gz");
  assert.equal(sha(packed), r.archive.sha256);
  const samples = JSON.parse(gunzipSync(packed, { maxOutputLength: 64 * MiB }));
  sources.push({ file: stem + ".json", sha256: pin, archive: r.archive });
  const [s] = r.sources;
  assert.deepEqual([s.probe.streams[0].width, s.probe.streams[0].height, s.probe.streams[0].r_frame_rate], [1920,1080,'24/1']);
  assert.ok(s.bytes >= 128 * MiB);
  assert.equal(s.probe.format.tags.major_brand, "3gp4");
  assert.equal(s.probe.streams[0].nb_read_packets, "1440");
  assert.deepEqual(r.jobs.map(j => j.action), mode === "repeat" ? ["save","save","save"] :
    ["fresh","cancel","save","reject","save"]);
  const rows = r.jobs.map(j => {
    const m = j.metrics;
    const window = { start: j.start, end: j.end };
    const memory = summarizeProtectedWindow(samples, window, r.blank.privateBytes);
    assert.deepEqual(memory, j.memory);
    assert.equal(memory.unavailableSamples, 0);
    const active = samples.filter(row => Date.parse(row.timestamp) >= j.start && Date.parse(row.timestamp) <= j.end);
    const cleanupAboveIdleMiB = (j.after.privateBytes - r.loaded.privateBytes) / MiB;
    assert.ok(j.after.stable && cleanupAboveIdleMiB === j.cleanupAboveIdleMiB && cleanupAboveIdleMiB <= 96);
    assert.ok(j.profileId === route && j.outputRemoved);
    assert.deepEqual([m.queuedBytes, m.pendingOperations], [0, 0]);
    const common = { state: j.state, action: j.action, elapsedMs: j.end - j.start, removed: true,
      incrementalPrivateMiB: memory.incrementalPrivateMiB, peakPrivateBytes: memory.peak.privateBytes,
      peakRssBytes: Math.max(...active.map(row => row.rssBytes)), samples: memory.validSamples,
      conversionOnlyPrivateMiB: (memory.peak.privateBytes - r.loaded.privateBytes) / MiB,
      cleanupAboveIdleMiB, cleanupPrivateBytes: j.after.privateBytes };
    if (j.action === "cancel" || j.action === "reject") {
      assert.equal(j.state, j.action === "cancel" ? "cancelled" : "error");
      if (j.action === "cancel") assert.ok(j.acknowledged >= MiB);
      else assert.match(j.error, /destination rejected a bounded write/i);
      assert.ok(j.emptyOrAbsent);
      return common;
    }
    const v = j.validation;
    assert.equal(j.state, "complete");
    assert.equal(v.header, s.header);
    assert.equal(v.frames, s.frames);
    assert.equal(v.packets, s.packets);
    assert.equal(v.probe.format.format_name, "m4v");
    assert.equal(v.probe.streams.length, 1);
    for (const key of ["width", "height", "pix_fmt", "r_frame_rate", "codec_name", "nb_read_packets"])
      assert.equal(v.probe.streams[0][key], s.probe.streams[0][key]);
    assert.equal(Number(v.probe.format.size), m.outputBytes);
    const life = m.mkvInputLifecycle, reader = m.audioInputTransport;
    assert.ok(life.opened && life.opened === life.released && !life.releaseFailures);
    assert.deepEqual([reader.strategy, reader.explicitBufferAllocations, reader.explicitAllocatedBufferBytes,
      reader.peakInFlight, reader.inFlight], ["persistent-byob", 1, 262144, 1, 0]);
    const { peakPendingOperations, peakQueuedBytes, maxReadChunkBytes, maxWriteChunkBytes,
      sharedArrayBufferBytes, peakWasmMemoryBytes, activeWorkerCount } = m;
    return { ...common, sourceBytes: s.bytes, outputBytes: m.outputBytes, validationBytes: Number(v.probe.format.size),
      sha256: v.sha256, engineMs: m.elapsedMs, peakPendingOperations, peakQueuedBytes, maxReadChunkBytes,
      maxWriteChunkBytes, sharedArrayBufferBytes, peakWasmMemoryBytes, activeWorkerCount };
  });
  return { rows, source: s, blank: r.blank, loaded: r.loaded, pins: r.sourcePins, version: r.browser.version };
}

export async function reportFor(inputs) {
  const sources = [];
  const primary = await replay(inputs[0], sources);
  const recovery = await replay(inputs[1], sources);
  assert.deepEqual(primary.source, recovery.source);
  assert.deepEqual(primary.pins, recovery.pins);
  assert.equal(primary.version, recovery.version);
  const all = [...primary.rows, ...recovery.rows];
  for (const row of all.filter(r => r.state === "complete")) checkRun(row, primary.rows[0], primary.source.bytes);
  const peak = Math.max(...all.map(r => r.incrementalPrivateMiB));
  const receipt = { profileId: route, browser: primary.version, limitMiB: 250, formula, passed: true, incrementalPrivateMiB: peak,
    source: { bytes: primary.source.bytes, sha256: primary.source.sha256, packets: primary.source.packets,
      frames: primary.source.frames, pictures: 1440, frameRate: "24/1", dimensions: [1920, 1080] },
    checks: { processTreePrivateMemory: true, repeatableOutputHash: true, pendingOperations: true,
      queuedBytes: true, readChunkBytes: true, writeChunkBytes: true, wasmMemoryBytes: true, cleanupRecovery: true,
      packetIdentity: true, frameIdentity: true, cancellation: true, writeFailure: true },
    headless: true, directDirectoryAdapter: true, conversion: "stream-copy", audioExcluded: true,
    cleanupRecoveryLimitMiB: 96, blankBaseline: primary.blank, loadedIdle: primary.loaded,
    cleanBlank: recovery.blank, cleanLoaded: recovery.loaded,
    runs: primary.rows, additional: recovery.rows, receipts: [...sources] };
  return receipt;
}

export const stem = "2026-12-21T09-37-03-496Z-3gp-to-m4v-stress";
export const receipts = [
  ["2026-12-21T09-37-03-496Z", "repeat", "9920908277fa68ba3089e766a03d96dca38d3ab69517e62f90647d46812b23fb"],
  ["2026-12-21T09-40-12-533Z", "recovery", "7da90b5c771c06a8f1f18f661e29b2018d9640316169f5edd6992c3871cea964"],
];

const evidence = new URL("../evidence/", import.meta.url);
export function render(report, labels = {}) {
  const rows = [...report.runs, ...report.additional];
  const columns = ["action", "state", "sourceBytes", "outputBytes", "elapsedMs", "engineMs", "incrementalPrivateMiB",
    "conversionOnlyPrivateMiB", "cleanupAboveIdleMiB", "peakRssBytes", "peakQueuedBytes", "peakPendingOperations", "samples"];
  const csv = [columns.join(","), ...rows.map(row => columns.map(key => row[key] ?? "").join(","))].join("\n") + "\n";
  const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${labels.title ?? "3GP to M4V"} | Headless Chrome verification</title>
<style>body{font:16px/1.55 system-ui;color:#123348;max-width:64rem;margin:3rem auto;padding:0 1rem}
h1,h2{line-height:1.1}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td{padding:.5rem;text-align:left;border-bottom:1px solid #aed1d9}meter{width:100%;accent-color:#067568}
section{overflow:auto}small{color:#40596c}a{color:#006650}</style>
<main><p>Within · Chrome ${report.browser} · Windows · Headless</p>
<h1>${labels.heading ?? "3GP to elementary MPEG-4 video"}</h1>
<p>${report.source.bytes.toLocaleString("en-US")} bytes in. Each successful save produced ${report.runs[0].outputBytes.toLocaleString("en-US")} bytes. No transcoding.
${labels.detail ?? "One exact decoder header plus the original video packets; all 1,440 decoded pictures matched.\nAAC and container timestamps excluded. The encoded rate is 24 fps; the raw stream has no container clock."}</p>
<h2>Private memory above blank Chrome</h2>
<p>Bars end at 250 MiB. Cleanup is measured from the loaded site, with a separate 96 MiB maximum.
The first three conversions share a browser. The remaining five use a new browser.</p>
<section><table><thead><tr><th>Job</th><th>State</th><th>Wall s</th><th>Active samples</th><th>Peak MiB</th>
<th>0 to 250 MiB</th><th>Cleanup MiB</th></tr></thead><tbody>
${rows.map((r,i) => `<tr><td>${i+1} · ${r.action}</td><td>${r.state}</td><td>${(r.elapsedMs/1000).toFixed(3)}</td>
<td>${r.samples}</td><td>${r.incrementalPrivateMiB.toFixed(3)}</td><td><meter max="250" value="${r.incrementalPrivateMiB}"></meter></td>
<td>${r.cleanupAboveIdleMiB.toFixed(3)}</td></tr>`).join("\n")}
</tbody></table></section><p>Wall time: click to terminal state, excluding fixture creation, independent validation and cleanup.
No output retained. Not native-dialog, multi-gigabyte or headed evidence.</p>
<p>${report.receipts.map(s => `<a href="${s.file}">${s.file}</a>`).join(" · ")}</p></main></html>\n`;
  return { csv, html, json: JSON.stringify(report, null, 2) + "\n" };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = render(await reportFor(receipts));
  assert.ok(process.argv[2] === "--write" || process.argv[2] === "--check");
  for (const [extension, contents] of Object.entries(files)) {
    const target = new URL(stem + "." + extension, evidence);
    if (process.argv[2] === "--write") await writeFile(target, contents, { flag: "wx" });
    else assert.equal(await readFile(target, "utf8"), contents);
  }
  console.log(stem, sha(files.json));
}
