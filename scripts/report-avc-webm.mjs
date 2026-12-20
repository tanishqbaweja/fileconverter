// Independent replay of the private threaded and JSPI WebM qualification.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { readAvcWebm, verifyAvcWebmJob } from "./lib/avc-webm-evidence.mjs";
import { summarizeProtectedWindow } from "./lib/mkv-protected-repeat-contract.mjs";

const cases = [
  ["evidence/2026-12-20T22-35-09-815Z-avc-webm-default.json", "a060701eb90ededf4e2187b7de65e5f8fbebea5e6ccfc9315c3b426cd36b1c33"],
  ["evidence/2026-12-20T22-41-29-742Z-avc-webm-matrix.json", "adfb4a51d6ce30967a1c42b95cdd0adec008bcba4b9006d53be7aebb5ac0ec01"],
  ["evidence/2026-12-20T22-43-35-232Z-avc-webm-caps.json", "50c81d5b10dcf8d3d07c4d7602782f7e255c29c93331158f0dcac85a0654ae0b"],
  ["evidence/2026-12-20T22-51-15-526Z-avc-webm-matrix.json", "bde127aaacc61e142612342614a5efe4f4a3bf071b9ed46f206a4f440adb1d5f"],
];
const jobs = [
  {
    "run": 50688923822,
    "head": "e34507e53821a64dc05f9fd7abba3a537f5e6ba6",
    "job": 156411355984,
    "conclusion": "success",
    "startedAt": "2026-12-20T22:31:09Z",
    "completedAt": "2026-12-20T22:34:48Z",
    "ownedCleanup": true,
    "artifact": {
      "digest": "sha256:286b8b255b473b35c7eb058cc2dc04980468994f29f6ffea3ead865d6d7559c2",
      "id": 17391582305,
      "name": "private-avc-webm-50688923822",
      "size_in_bytes": 2500906
    }
  },
  {
    "run": 50689560363,
    "head": "e7e8d95d56021fd64415015865e41dfa808ad3cc",
    "job": 156413410977,
    "conclusion": "success",
    "startedAt": "2026-12-20T22:37:17Z",
    "completedAt": "2026-12-20T22:41:31Z",
    "ownedCleanup": true,
    "artifact": {
      "digest": "sha256:1393ca50765022c09e206f039aef825c366b5cf68ba7007a91fa8af5a92f223a",
      "id": 17392190235,
      "name": "private-avc-webm-50689560363",
      "size_in_bytes": 2502329
    }
  },
  {
    "run": 50690598918,
    "head": "bb4413d7026ae28078bce301b644cd00cf0442d4",
    "job": 156416746119,
    "conclusion": "success",
    "startedAt": "2026-12-20T22:47:19Z",
    "completedAt": "2026-12-20T22:50:52Z",
    "ownedCleanup": true,
    "artifact": {
      "digest": "sha256:4890e519e355f60fff2cf2736ea4cdde912a318e21df1fb80cc2f743deb73c69",
      "id": 17391469551,
      "name": "private-avc-webm-50690598918",
      "size_in_bytes": 1059551
    }
  }
];
const rows = [], sessions = [];
for (const [index, [file, pin]] of cases.entries()) {
  const { report: r, samples } = await readAvcWebm(file, pin);
  const build = jobs.find(j => String(j.run) === r.staged.build.run);
  assert.equal(build.head, r.staged.build.head);
  assert.equal(build.artifact.digest, "sha256:" + r.staged.archiveSha256);
  assert.equal(build.artifact.id, r.staged.artifactId);
  assert.equal(build.ownedCleanup, true);
  assert.equal(r.browser.version, "159.0.8154.110");
  assert.deepEqual(r.forbiddenRequests, []);
  assert.ok(r.headless && r.windowsHide && r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  if (index < 2) assert.equal(r.status, "failed-private-avc-webm");
  if (index === 0) assert.match(r.failures[0], /vp9_superframe/);
  if (index === 1) assert.match(r.failures[0], /cleanupAboveIdleMiB/);
  if (index >= 2) assert.deepEqual(r.failures, []);
  sessions.push({ file, pin, status: r.status, native: r.archive, build: build.run });
  for (const [i, j] of r.jobs.entries()) {
    const { start, end, metrics: m, validation: v } = j;
    const mem = summarizeProtectedWindow(samples, { start, end }, r.blank.privateBytes);
    assert.deepEqual(mem, j.memory);
    assert.equal(mem.unavailableSamples, 0);
    const cleanup = (j.after.privateBytes - r.loaded.privateBytes) / 1048576;
    assert.equal(cleanup, j.cleanupAboveIdleMiB);
    if (index === 1 && i === 1) {
      assert.equal(cleanup, 101.51953125);
      assert.equal(v.clock.count, 96);
      assert.equal(v.pictures.frames, 96);
      assert.throws(() => verifyAvcWebmJob(r, samples, i), /cleanupAboveIdleMiB/);
    } else verifyAvcWebmJob(r, samples, i);
    const active = samples.filter(s => Date.parse(s.timestamp) >= start && Date.parse(s.timestamp) <= end);
    assert.ok(active.every(s => s.rssBytes > 0));
    rows.push({ session: index + 1, codec: j.variant.codec, quality: j.variant.quality, cap: j.variant.cap,
      result: j.state !== "complete" ? "encoder error" : cleanup > 96 ? "cleanup failed" : "validated",
      frames: v?.clock.count ?? null, fps: v?.clock.fps ?? null, duration: v?.clock.seconds ?? null,
      maximumErrorMs: v?.clock.maximumErrorMs ?? null, ssim: v?.pictures.summary ?? null,
      minimumSsim: v?.pictures.lowest ?? null, inputBytes: j.selection.selectedFileBytes, outputBytes: m.outputBytes,
      outputSha256: v?.sha256 ?? null, workerMs: m.elapsedMs, workers: m.activeWorkerCount, wasmMiB: m.peakWasmMemoryBytes / 1048576,
      sharedBytes: m.sharedArrayBufferBytes, blankMiB: r.blank.privateBytes / 1048576, loadedMiB: r.loaded.privateBytes / 1048576,
      peakRssMiB: Math.max(...active.map(s => s.rssBytes)) / 1048576,
      peakMiB: mem.incrementalPrivateMiB, cleanupMiB: cleanup, validReadings: mem.validSamples, missing: mem.unavailableSamples,
      maxRead: m.maxReadChunkBytes, maxWrite: m.maxWriteChunkBytes, maxQueued: m.peakQueuedBytes, maxPending: m.peakPendingOperations });
  }
}
const result = { scope: "Private browser encoding, no public approval. The 384-byte partial is not a completed video.",
  blankLimitMiB: 250, cleanupLimitMiB: 96, jobs, sessions, rows };
const csv = [Object.keys(rows[0]).join(","), ...rows.map(r => Object.values(r).join(","))].join("\n") + "\n";
const html = `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>AVC → WebM | Timing and memory</title>
<style>body{font:16px/1.5 system-ui;color:#183147;max-width:1080px;margin:5% auto;padding:0 1em}table{width:100%;font-variant-numeric:tabular-nums;border-collapse:collapse}td,th{padding:.45em;border-bottom:1px solid #ccd;text-align:right}meter{min-width:110px}tr.fail{color:#942b28;background:#fff2ed}small{color:#526478}</style>
<h1>H.264 → WebM · browser qualification</h1>
<p>Private test only. All runs use one known 96-picture 24 fps H.264 elementary stream. The 15 fps cap should keep 60 pictures in four seconds; a higher ceiling must not add pictures.</p>
<table><tr><th>Run</th><th>Codec</th><th>Cap</th><th>Frames</th><th>fps</th><th>SSIM</th><th>Worker s</th><th>Peak MiB</th><th>0–250 MiB</th><th>Cleanup Δ</th><th>Result</th></tr>
${rows.map(r => `<tr class="${r.result === "validated" ? "" : "fail"}"><td>${r.session}</td><td>${r.codec}</td><td>${r.cap || "—"}</td><td>${r.frames ?? "—"}</td><td>${r.fps ?? "—"}</td><td>${r.ssim?.toFixed(5) ?? "—"}</td><td>${(r.workerMs/1000).toFixed(3)}</td><td>${r.peakMiB.toFixed(3)}</td><td><meter max="250" value="${r.peakMiB}"></meter></td><td>${r.cleanupMiB.toFixed(3)}</td><td>${r.result}</td></tr>`).join("\n")}
</table><p>Peak: full Chrome process tree above the original stable blank. Cleanup: MiB above loaded idle, limit 96. No background process was subtracted.</p>
<small>1: initial build, missing VP9 filter. 2: corrected packaging with eight helper threads. 3: four helper threads and higher quality. 4: one unshared codec worker, no helper pool. Worker timings exclude browser setup and independent validation.</small></html>\n`;
const base = cases.at(-1)[0].replace(".json", "-comparison");
assert.ok(process.argv.length === 3 && ["--check", "--create"].includes(process.argv[2]));
for (const [ext, contents] of Object.entries({ json: JSON.stringify(result, null, 2) + "\n", csv, html })) {
  const file = new URL("../" + base + "." + ext, import.meta.url);
  if (process.argv[2] === "--create") await writeFile(file, contents, { flag: "wx" });
  else assert.equal(await readFile(file, "utf8"), contents);
}
console.log(JSON.stringify({ base, rows: rows.length, sessions: sessions.length, publicAcceptance: false }));
