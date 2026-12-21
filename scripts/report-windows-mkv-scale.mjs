// Authenticate compact receipts, not media. Recompute with the raw Windows
// process rows; a smaller active-only number can never become the gate.
import "./lib/hidden-unit-subprocesses.mjs";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { gunzipSync } from "node:zlib";
import { unzipSync } from "fflate";
import { linuxScalePlan } from "./lib/linux-mkv-scale.mjs";
import { validateInstalledChromePin } from "./lib/installed-chrome-pin.mjs";
import { deriveScalingRepeatWindow } from "./lib/mkv-large-scaling-repeat-report.mjs";
import { checkWindow, checkSave, checkRetirement } from "./lib/windows-mkv-gates.mjs";
import { validateNativeBatch } from "./lib/persistent-chromium-memory.mjs";
import { replayChromiumBurstRoles, sameChromiumBirth } from "./lib/replay-chromium-burst-role.mjs";
import { verifiedFive } from "./lib/windows-mkv-five-proof.mjs";
import { compareWindowsSizes, renderWindowsSizes, windowsWritingPhases } from "./lib/windows-mkv-scaling-summary.mjs";

const near = process.argv[3] === "--near";
const [run, head, base] = near
  ? ["50757113410", "9e3c19e6487ee92d08a0295c1f490a2269b0c138", "2026-12-21T08-07-36Z-windows-mkv-near10gb"]
  : ["50755481802", "0ddfcbca98bed1229e27819725a4c2c123dfce96", "2026-12-21T07-56-21Z-windows-mkv-5gb"];
const file = suffix => new URL("../evidence/" + base + suffix, import.meta.url);
const cli = process.argv[2];
assert.ok(process.argv.length === (near ? 4 : 3) && ["--check", "--collect"].includes(cli));
const sha = b => createHash("sha256").update(b).digest("hex");
const MiB = 1048576;
async function api(route) {
  assert.equal(cli, "--collect");
  const endpoint = "repos/tanishqbaweja/fileconverter/actions/" + route;
  return (await promisify(execFile)("gh", ["api", endpoint], { windowsHide: true, encoding: "buffer",
    maxBuffer: 34 * MiB, timeout: 45000 })).stdout;
}
async function get() {
  if (cli === "--check") {
    const { archive } = JSON.parse(await readFile(file(".json")));
    return { archive, raw: await readFile(file("-report.json")), packed: await readFile(file("-native.json.gz")) };
  }
  const [jobs, list] = await Promise.all(["jobs", "artifacts"].map(async name =>
    JSON.parse(await api("runs/" + run + "/" + name))[name]));
  assert.equal(jobs.length, 1);
  const [job] = jobs;
  assert.equal(job.head_sha, head);
  assert.equal(job.status, "completed");
  assert.equal(job.name, "windows");
  assert.equal(job.steps.find(s => s.name === "Remove owned runtime").conclusion, "success");
  const a = list.find(x => x.name === (near ? "windows-mkv-near10gb" : "windows-mkv-5gb"));
  assert.ok(a && !a.expired && a.workflow_run.head_sha === head);
  const zip = await api("artifacts/" + a.id + "/zip");
  assert.equal(a.size_in_bytes, zip.length);
  assert.equal(a.digest, "sha256:" + sha(zip));
  const names = new Set(["windows-mkv-report.json", "windows-mkv-native.json.gz"]);
  const entries = unzipSync(zip, { filter(e) {
    assert.ok(names.delete(e.name));
    assert.ok(e.originalSize > 0 && e.originalSize <= (e.name.endsWith(".gz") ? 32 * MiB : MiB));
    return true;
  } });
  assert.equal(names.size, 0);
  const raw = Buffer.from(entries["windows-mkv-report.json"]), packed = Buffer.from(entries["windows-mkv-native.json.gz"]);
  const archive = { id: a.id, digest: a.digest, job: job.id, conclusion: job.conclusion,
    rawSha256: sha(raw), packedSha256: sha(packed) };
  return { archive, raw, packed };
}

const { archive, raw, packed } = await get();
assert.equal(sha(raw), archive.rawSha256);
assert.equal(sha(packed), archive.packedSha256);
const r = JSON.parse(raw);
assert.deepEqual([r.head, r.run, r.nativeSha256], [head, run, sha(packed)]);
assert.equal(r.passed, archive.conclusion === "success");
assert.equal(r.passed, !r.failures.length);
assert.ok(r.syntheticOnly && r.headless && !r.publicAcceptance && !r.nativeConversion &&
  !r.localFailureOverridden && !r.browserServicesDisabled && !r.gpuRequested);
const native = JSON.parse(gunzipSync(packed, { maxOutputLength: 192 * MiB }));
assert.equal(native.length, r.sessions.length);
if (!r.sessions.length) {
  console.log("No conversion:", r.failures.map(s => s.slice(0, 650)), archive);
  process.exitCode = 1;
  throw new Error("Setup stopped before any browser session; no scale result");
}
const plan = await linuxScalePlan(near ? "near10gb" : "5gb");
if (near) {
  const prior = await verifiedFive();
  assert.deepEqual(r.prior, prior);
  assert.equal(prior.browser.version, r.browser.version);
  for (const file of ["launcher", "library"]) assert.equal(prior.browser[file].sha256, r.browser[file].sha256);
  assert.deepEqual(r.workers, prior.workers);
  assert.equal(r.page.sha256, prior.page);
  assert.equal(r.generator.revision, prior.generator);
}
assert.deepEqual(plan, r.plan);
assert.equal(r.generator.sourceSha256, plan.sourceSha256);
assert.equal(r.generator.probe, "fe5f8d41d50faf86054455b7a97d47b754aaf39fbe6883f4c0496767224a2629");
assert.equal(r.generator.revision, "7e3781e3ca8a9f5cc6ba14e05cc5fd12498bbaa9");
assert.ok(r.generator.freeBytes >= plan.requiredDiskBytes && r.generator.memory.safeToStart);
assert.ok(r.serverClosed && r.scratchRemoved);
assert.equal(r.recovery, "c7567132d63a1496fba6f43b1f9d7d492a3e9296a797a0d7fb55d96633699e3a");
const recovery = await readFile(new URL("../evidence/2026-12-21T07-27-47-265Z-mkv-transfer-small.json", import.meta.url));
assert.equal(sha(recovery), r.recovery);
const [arm] = JSON.parse(recovery).arms;
assert.equal(r.page.sha256, arm.productionPageBinding.sha256);
assert.deepEqual(r.workers, [arm.releaseWorker, arm.fileWorker].map(({ asset, sha256 }) => ({ asset, sha256 })));
assert.equal(r.served.filter(s => /\.(?:mjs|wasm)$/.test(s.relative)).length, 2);
assert.ok(r.page.securityHeadersVerified && r.served.every(s => s.securityHeadersVerified));
validateInstalledChromePin(r.browser);
assert.ok([1,2].includes(native.length));
if (r.passed) assert.deepEqual(r.sessions.map(s => s.jobs.length), [3, 1]);
if (native.length === 2) assert.notDeepEqual(r.sessions[0].identity, r.sessions[1].identity);
const rows = [], series = [], processes = [], launchWindows = [];
for (const [index, s] of r.sessions.entries()) {
  const samples = native[index];
  assert.ok(s.closed && s.profileRemoved && s.birthCleanup.allObservedBirthsAbsent);
  assert.equal(s.denied, 0);
  assert.ok(s.host.safeToStart && s.requests > 0 && s.requests <= 256);
  assert.equal(s.count, index === 0 ? 3 : 1);
  assert.equal(s.census.backend, "SystemProcessInformation-x64");
  assert.equal(s.census.intervalMs, 50);
  assert.equal(s.census.generatedSha256, "16efcfcb53a434413e980f766a254a1c28c2c66d3c14989a2246f4627489e527");
  assert.equal(s.census.sequence, samples.length);
  assert.equal(s.census.memoryFormulaChanged, false);
  assert.equal(s.census.processNameOrSandboxExclusions, false);
  // The monitor checks the fallback-query counter on each live batch.
  // Its archived ownership summary retains identity proofs, not that counter.
  assert.ok(Array.isArray(s.census.proofs) && s.census.proofs.length <= 32);
  for (const p of s.census.proofs) {
    assert.equal(p.source, "SystemProcessInformation");
    assert.equal(p.earliestFileTime, p.latestFileTime);
    if (p.reason === "predates-current-parent") assert.ok(BigInt(p.latestFileTime) < BigInt(p.boundaryFileTime));
    else {
      assert.equal(p.reason, "previous-owned-pid-reused");
      assert.notEqual(p.latestFileTime, p.boundaryFileTime);
    }
  }
  assert.ok(samples.length <= 10000 && s.workers.stopped && !s.workers.overflow);
  for (let i = 0; i < samples.length; i += 256)
    validateNativeBatch({ samples: samples.slice(i, i+256), overflow: false, observerCpuMs: s.census.observerCpuMs }, s.identity.pid, i);
  for (const b of [s.blank, s.loaded, ...s.jobs.map(j => j.after).filter(Boolean)]) {
    assert.ok(b.stable && b.minimumElapsedMs === 8000 && b.spreadBytes <= b.privateBytes * 0.02);
    assert.ok(samples.some(p => p.timestamp >= b.firstTimestamp && p.timestamp <= b.lastTimestamp && p.privateBytes === b.privateBytes));
  }
  assert.equal(s.roles.blank.timestamp, s.blank.lastTimestamp);
  const roles = replayChromiumBurstRoles(s.roles, samples);
  const birth = Date.parse(s.identity.createdAt);
  const deltas = samples.filter(p => p.privateBytes !== null).map(p => ({
    age: Date.parse(p.timestamp)-birth, mib: (p.privateBytes-s.blank.privateBytes)/MiB,
  }));
  const overlaps = age => s.jobs.some(j => age+birth >= j.start && age+birth <= j.end);
  launchWindows.push({ session: index+1, lastSampleMs: deltas.at(-1).age,
    activeOverLimit: deltas.filter(x => x.mib > 250 && overlaps(x.age)).length,
    outsideActiveOverLimit: deltas.filter(x => x.mib > 250 && !overlaps(x.age)).length,
    classified: roles.map(p => ({ role: p.role, birthAfterLaunchMs: Date.parse(p.createdAt)-birth })),
  });
  for (const [i, j] of s.jobs.entries()) {
    assert.equal(j.pageStart, s.jobs[0].pageStart);
    assert.equal(j.index, i);
    if (i > 0) assert.ok(j.start > Date.parse(s.jobs[i-1].after.lastTimestamp));
    assert.ok(j.start > Date.parse(s.loaded.lastTimestamp));
    assert.ok(j.outputRemoved);
    const m = j.metrics ?? {}, t = m.mkvOutputTransfer;
    const w = deriveScalingRepeatWindow(samples, { start: j.start, end: j.end }, s.blank.privateBytes);
    assert.ok(w);
    const atPeak = w.peak.processes.map(p => ({
      pid: p.pid, birth: p.creationFileTime,
      role: p.pid === s.identity.pid ? "browser" : roles.find(b => sameChromiumBirth(b,p))?.role ?? null,
      privateMiB: p.privateBytes / MiB, rssMiB: p.rssBytes / MiB,
    })).sort((a,b) => b.privateMiB - a.privateMiB);
    processes.push(atPeak);
    const active = samples.filter(p => Date.parse(p.timestamp) >= j.start && Date.parse(p.timestamp) <= j.end);
    const clean = j.after ? (j.after.privateBytes - s.loaded.privateBytes) / MiB : null;
    if (j.completeByteMatch) checkSave(plan, j);
    if (j.memory) assert.deepEqual(j.memory, checkWindow(samples, j, s.blank));
    const verified = Boolean(j.completeByteMatch && j.memory && j.idleStatus === "standby" &&
      j.cleanup?.terminalState === "complete" && clean !== null && clean <= 96);
    if (verified) {
      checkRetirement(s.workers, i);
      assert.equal(clean, j.cleanupAboveLoadedMiB);
    } else assert.ok(!r.passed && i === s.jobs.length - 1);
    const row = { session: index+1, save: i+1, passed: verified,
      inputBytes: plan.sourceBytes, verifiedOutputBytes: j.completeByteMatch ? m.outputBytes : null,
      workerMs: j.completeByteMatch ? m.elapsedMs : null,
      MiBps: j.completeByteMatch ? plan.sourceBytes * 1000 / MiB / m.elapsedMs : null,
      blankMiB: s.blank.privateBytes / MiB, loadedMiB: (s.loaded.privateBytes - s.blank.privateBytes) / MiB,
      peakMiB: w.incrementalPrivateMiB, overLoadedMiB: (w.peak.privateBytes-s.loaded.privateBytes) / MiB,
      rssPeakMiB: Math.max(...active.filter(p => p.rssBytes !== null).map(p => p.rssBytes)) / MiB,
      cleanupMiB: clean, valid: w.validSamples, missing: w.unavailableSamples, peakSequence: w.peak.sequence,
      startAfterLaunchMs: j.start - birth, endAfterLaunchMs: j.end - birth,
      peakAfterLaunchMs: Date.parse(w.peak.timestamp) - birth,
      overLimit: active.filter(p => p.privateBytes !== null && p.privateBytes - s.blank.privateBytes > 250*MiB).length,
      readCalls: t?.minimumReads?.calls ?? null, fileWrites: t?.pipeline?.completed ?? null,
      inputWaitMs: t?.minimumReads?.waitMs ?? null, callbacks: t?.packing?.callbacks ?? null,
      maximumReadBytes: m.maxReadChunkBytes ?? null, maximumWriteBytes: m.maxWriteChunkBytes ?? null,
      wasm: m.peakWasmMemoryBytes, shared: m.sharedArrayBufferBytes, queue: m.peakQueuedBytes,
      peakPending: m.peakPendingOperations, workers: m.activeWorkerCount };
    rows.push(row);
    series.push(active.map(p => [(Date.parse(p.timestamp)-j.start)/1000,
      p.privateBytes === null ? null : (p.privateBytes-s.blank.privateBytes)/MiB]));
  }
  assert.equal(rows.filter(v => v.session === index+1).reduce((n, v) => n + v.overLimit, 0),
    launchWindows.at(-1).activeOverLimit);
}
assert.ok(rows.length);
const columns = Object.keys(rows[0]);
const csv = [columns.join(","), ...rows.map(x => columns.map(k => x[k]).join(","))].join("\n") + "\n";
const summary = { run, head, archive, version: r.browser.version, rows, processes, launchWindows,
  passed: r.passed, publicAcceptance: false, originalLocalFailureStillApplies: true };
if (near) {
  const priorBytes = await readFile(new URL("../evidence/" + r.prior.base + ".json", import.meta.url));
  assert.equal(sha(priorBytes), r.prior.hash);
  summary.scaling = compareWindowsSizes(JSON.parse(priorBytes), summary);
  summary.writingPhases = windowsWritingPhases(r);
}
const fmt = n => n == null ? "—" : n.toFixed(3);
const scaleY = Math.max(270, ...rows.map(x => x.peakMiB+10));
const scaleX = Math.max(...series.map(x => x.at(-1)[0]));
const x = t => (40 + t / scaleX * 760).toFixed(2), y = n => (235 - n / scaleY * 210).toFixed(2);
const colors = ["#0a676e","#ae4a02","#624b9e","#2859ac"];
const curves = series.map((values,i) => {
  let pen = "M", d = "";
  for (const [t,n] of values) {
    if (n === null) { pen = "M"; continue; }
    d += pen + x(t) + " " + y(n);
    pen = "L";
  }
  return '<path d="' + d + '" fill="none" stroke="' + colors[i] + '" stroke-width="1.5"/>';
});
const sizeLabel = near ? "9.51 GB" : "5.35 GB";
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Windows ${sizeLabel} MKV → MP4</title>
<style>body{max-width:58rem;margin:5% auto;padding:0 4%;font:16px/1.6 system-ui;color:#183545}table{width:100%;border-collapse:collapse}td,th{text-align:right;padding:7px;border-bottom:1px solid #ccc}td:first-child{text-align:left}svg{width:100%}</style>
<h1>Windows · ${sizeLabel} MKV → MP4</h1>
<p>Headless Chrome ${r.browser.version}, synthetic HEVC/AAC remux. No re-encoding.
${r.passed ? "Hosted 3+1 series passed." : "Hosted series failed."} Not a release. The separate local Windows failure remains.</p>
<p>Verified bytes require the full SHA-256 of the <a href="${plan.file.slice("evidence/".length)}">independently decoded ${plan.decodedFrames.toLocaleString("en-US")}-frame MP4</a>.
That reference also checks all ${near ? "902,400" : "507,600"} AAC packets, startup trim and decoded PCM.
This job checks every output byte, not another decode. A partial file is not a save.
Time excludes input generation, validation and cleanup. Peak is above blank; cleanup is above loaded idle.</p>
<table><tr><th>Session · save</th><th>Verified bytes</th><th>Seconds</th><th>Peak MiB</th><th>Cleanup MiB</th><th>Missing</th><th>Result</th></tr>
${rows.map((v,i) => `<tr><td style="color:${colors[i]}">${v.session} · ${v.save}</td><td>${v.verifiedOutputBytes ?? "—"}</td><td>${fmt(v.workerMs && v.workerMs/1000)}</td><td>${fmt(v.peakMiB)}</td><td>${fmt(v.cleanupMiB)}</td><td>${v.missing}</td><td>${v.passed ? "Pass" : "Held"}</td></tr>`).join("")}</table>
${near ? renderWindowsSizes(summary.scaling) : ""}<h2>Whole Chrome tree · private MiB above blank</h2>
<svg viewBox="0 0 830 270" role="img" aria-label="Private memory by elapsed seconds, 250 MiB ceiling">
<path d="M40 10V235H802" fill="none" stroke="#52606b"/>
<text x="2" y="${y(250)}">250</text><path d="M40 ${y(250)}H802" stroke="#a13124" stroke-dasharray="7 5"/>
${[0,.25,.5,.75,1].map(t => `<text text-anchor="middle" x="${x(t*scaleX)}" y="258">${(t*scaleX).toFixed(1)}s</text>`).join("")}${curves.join("")}</svg>
<p><a href="${base}.csv">Measurements</a> · <a href="${base}.json">Peak processes and launch timing</a> · <a href="${base}-report.json">Receipt</a> · <a href="${base}-native.json.gz">Native samples</a> · <a href="https://github.com/tanishqbaweja/fileconverter/actions/runs/${run}">Hosted job</a></p></html>\n`;
for (const [suffix, bytes] of Object.entries({ "-report.json": raw, "-native.json.gz": packed, ".csv": csv,
  ".html": html, ".json": JSON.stringify(summary,null,2)+"\n" })) {
  if (cli === "--collect") await writeFile(file(suffix), bytes, { flag: "wx" });
  else assert.deepEqual(await readFile(file(suffix)), Buffer.from(bytes));
}
console.log(JSON.stringify(rows));
