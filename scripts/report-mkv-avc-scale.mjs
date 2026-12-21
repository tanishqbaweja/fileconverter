// Reconstruct an attempted large AVC copy without regenerating the input.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { trialPolicy } from "./lib/mkv-avc-scale.mjs";
import { readArchivedGitSource } from "../tests/helpers/archived-git-source.mjs";
import { summarizeProtectedWindow } from "./lib/mkv-protected-repeat-contract.mjs";

const root = new URL("../", import.meta.url);
const read = name => readFile(new URL(name, root));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const MiB = 1048576;

// Correlate a sampled process with its bracketed CDP identity. This never
// subtracts the service, changes the blank, or substitutes a later peak.
export function serviceTrace(r, samples, job, activePeak) {
  const witness = r.burstRoleWitness;
  const role = "on_device_model.mojom.OnDeviceModelService";
  const row = witness?.rows.find(w => w.status === "finished" && w.candidates.some(c => c.role === role));
  if (!row) return null;
  const candidate = row.candidates.find(c => c.role === role);
  const bySeq = sequence => samples.find(s => s.sequence === sequence);
  const same = (s, identity) => s.processes?.find(p =>
    ["pid","parentPid","createdAt","creationFileTime"].every(k => p[k] === identity[k]));
  const before = bySeq(row.before.sequence), after = bySeq(row.after.sequence);
  assert.ok(before && after && same(before,witness.root) && same(after,witness.root));
  assert.equal(candidate.cdpType, role);
  assert.ok(same(before,candidate.identity) && same(after,candidate.identity));
  assert.ok(Date.parse(before.timestamp) <= row.requestedAt && row.requestedAt <= row.repliedAt &&
    row.repliedAt < Date.parse(after.timestamp));
  assert.equal(witness.processesExcluded, false);
  assert.equal(witness.memoryFormulaChanged, false);
  const start = Date.parse(candidate.identity.createdAt);
  assert.ok(start >= job.start && start <= job.stoppedAt);
  const session = samples.filter(s => s.privateBytes !== null).reduce((a,b) => a.privateBytes >= b.privateBytes ? a : b);
  const peak = bySeq(activePeak);
  assert.ok(Date.parse(peak.timestamp) <= job.stoppedAt);
  assert.ok(Date.parse(session.timestamp) > job.stoppedAt);
  const sample = s => {
    const p = same(s, candidate.identity);
    assert.ok(p);
    assert.equal(s.processes.reduce((a,b) => a+b.privateBytes,0),s.privateBytes);
    return { sequence: s.sequence, relativeToStopMs: Date.parse(s.timestamp) - job.stoppedAt,
      treeAboveBlankMiB: (s.privateBytes - r.blank.privateBytes) / MiB, serviceMiB: p.privateBytes / MiB };
  };
  const crossing = samples.find(s => Date.parse(s.timestamp) >= job.start && s.privateBytes - r.blank.privateBytes > 250 * MiB);
  assert.equal(crossing.sequence, job.livePeak.sequence);
  assert.ok(job.cleanup.cancellationRequested && job.cleanup.terminalState === "cancelled");
  return { role, identity: candidate.identity, serviceBornAfterBrowserMs: start - Date.parse(witness.root.createdAt),
    firstOverLimit: sample(crossing), throughStop: sample(peak), wholeSessionAfterStop: sample(session),
    postStopOutsideActiveWindow: true, processesExcluded: false };
}

function checkCompleted(r, job) {
  const input = r.inputs[0], m = job.metrics, v = job.validation;
  const control = r.jobs[0];
  assert.equal(job.state, "complete");
  assert.ok(job.binding.uniquePhysicalMatch && !job.binding.nativeConversionUsed && !job.binding.convertedCopyCreated);
  assert.equal(job.binding.logicalBytes, m.outputBytes);
  assert.equal(m.inputBytes, Number(input.facts.format.size));
  assert.ok(Math.abs(m.outputBytes - m.inputBytes) < m.inputBytes * 0.01);
  assert.equal(m.outputBytes, control.metrics.outputBytes);
  assert.equal(v.sha256, control.validation.sha256);
  assert.notEqual(v.sha256, input.sha256);
  assert.match(v.sha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(v.errors, []);
  assert.deepEqual([m.activeWorkerCount, m.peakWasmMemoryBytes, m.sharedArrayBufferBytes], [1, 32 * MiB, 4]);
  assert.deepEqual([m.peakPendingOperations, m.pendingOperations, m.queuedBytes], [1,0,0]);
  assert.deepEqual([m.audioInputTransport.peakInFlight, m.audioInputTransport.inFlight], [1,0]);
  for (const key of ["maxReadChunkBytes","maxWriteChunkBytes","peakQueuedBytes"]) assert.ok(m[key] > 0 && m[key] <= 262144);
  const lifecycle = m.mkvInputLifecycle;
  assert.ok(lifecycle.opened && lifecycle.opened === lifecycle.released && !lifecycle.releaseFailures);
  if (job !== control) {
    assert.ok(v.identicalToDecodedControl && v.timelineAndIndexVerified);
    return;
  }
  assert.equal(Number(v.format.size), m.outputBytes);
  assert.equal(v.format.tags.major_brand, "iso5");
  assert.deepEqual(v.codecs, ["h264", "aac"]);
  assert.deepEqual(v.streams.map(s => s.decoded), input.facts.streams.map(s => s.decoded));
  const [video, audio] = v.streams.map(s => s.packetProof);
  assert.ok(video.packetBytesIdentical && audio.packetBytesIdentical);
  assert.deepEqual([video.packets, audio.packets], input.facts.streams.map(s => Number(s.nb_read_packets)));
  assert.equal(video.packets, input.seconds * 25);
  assert.deepEqual([video.maximumPtsDeltaUs, video.maximumDtsDeltaUs, video.maximumDurationDeltaUs], [0,0,0]);
  assert.ok(audio.maximumPtsErrorSeconds <= 0.001 && audio.maximumDtsErrorSeconds <= 0.001);
  assert.equal(audio.initialSkipSamples, 1024);
  assert.equal(v.timeline.tracks[1].edits.at(-1).mediaTimeTicks, "1024");
  assert.deepEqual(v.index.tracks.map(t => t.id), [1,2]);
  for (const t of v.index.tracks) assert.ok(t.above4GiB > 0 && t.last >= 2 ** 32 && t.last < m.outputBytes);
}

export async function scaleProof(file, pin) {
  assert.match(file, /^evidence\/\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-mkv-avc-mp4\.json$/);
  const raw = await read(file);
  assert.equal(sha(raw), pin);
  const r = JSON.parse(raw);
  assert.equal(r.archive.file, file.replace(".json", "-native.json.gz"));
  const packed = await read(r.archive.file);
  assert.equal(sha(packed), r.archive.sha256);
  const samples = JSON.parse(gunzipSync(packed, { maxOutputLength: 128 * MiB }));
  assert.ok(samples.length && samples.length <= 30000);
  assert.equal(samples.length, r.memoryDiagnostic.samples);
  assert.ok(r.host.safeToStart && r.preLaunch.safeToStart && r.availableBytes >= 24 * 1024 ** 3);
  assert.ok(r.blank.stable && r.loaded.stable && r.headless && r.windowsHide);
  assert.ok(r.birthCleanup.allObservedBirthsAbsent && r.ownedRuntimeRemoved);
  assert.deepEqual(r.forbiddenRequests, []);
  assert.deepEqual(r.pageErrors, []);
  assert.ok(r.avcMp4 && r.staged.privateOnly && !r.staged.publicLimitChanged);
  const input = r.inputs[0], bytes = Number(input.facts.format.size);
  assert.ok(input.scaled && input.stress && bytes === r.staged.trialBytes);
  // Replay the exact byte-limit policy used in both December 21 trials.
  const policyPath = "lib/mkv-iso-clock-qualification.ts";
  const policy = readArchivedGitSource("d1a71bf5a73338f599debff4b5443a0ad686358f", policyPath,
    r.sourcePins[policyPath]).toString();
  assert.equal(sha(trialPolicy(policy, bytes)), r.staged.trialPolicySha256);
  const trial = r.probeTrial === "5gb";
  const release = await read("public/engines/mkv-avc-mp4/build-manifest.json");
  assert.equal(sha(release), trial ? r.staged.originalPin : r.staged.pin);
  if (trial) {
    const proof = JSON.parse(await read("evidence/2026-12-21-avc-probe-build.json"));
    assert.equal(proof.pin, "59eb3882337aa85428532de71fcb743703be3caa9e7c14c108a067ba230e9955");
    assert.equal(sha(JSON.stringify(proof.build, null, 2) + "\n"), proof.pin);
    assert.equal(r.staged.pin, proof.pin);
    assert.deepEqual(r.staged.build, proof.build);
    const prior = await read("evidence/2026-12-21T10-53-55-483Z-mkv-avc-mp4.json");
    assert.equal(sha(prior), "44791e47613bb8a97a703472543ad6e7fc51dcccb488be72003ca62531993ee4");
    const control = JSON.parse(prior);
    assert.deepEqual(r.inputs, control.inputs);
    assert.deepEqual(r.browser, control.browser);
    assert.equal(r.staged.sourceDigest, control.staged.sourceDigest);
    assert.ok(!r.staged.directReleaseAssets);
  }
  assert.equal(r.served.length, 2);
  for (const asset of r.served) {
    assert.match(asset.relative, /^engines\/mkv-avc-mp4\/within-mkv-avc-mp4\.(wasm|mjs)$/);
    assert.ok(asset.securityHeadersVerified && r.engineRequests.includes("/" + asset.relative));
    assert.deepEqual(r.staged.build.files[asset.relative.split("/").at(-1)], { bytes: asset.bytes, sha256: asset.sha256 });
    if (!trial) assert.equal(sha(await read("public/" + asset.relative)), asset.sha256);
  }
  const blank = r.blank.privateBytes, idle = r.loaded.privateBytes;
  const rows = r.jobs.map((j, index) => {
    assert.ok(j.outputRemoved && j.selection.productionInputElementUsed && !j.selection.contentPayloadsSent);
    assert.equal(j.selection.selectedFileBytes, bytes);
    assert.equal(j.id, "mkv-to-mp4-avc");
    assert.equal(j.round, index + 1);
    const end = j.end ?? j.stoppedAt;
    assert.ok(end >= j.start);
    const active = samples.filter(s => Date.parse(s.timestamp) >= j.start && Date.parse(s.timestamp) <= end);
    const valid = active.filter(s => s.privateBytes !== null && Array.isArray(s.processes));
    assert.ok(valid.length);
    for (const s of valid) assert.equal(s.processes.reduce((sum,p) => sum + p.privateBytes, 0), s.privateBytes);
    const peak = valid.reduce((a,b) => a.privateBytes >= b.privateBytes ? a : b);
    const increment = (peak.privateBytes - blank) / MiB;
    const cleanup = (j.after.privateBytes - idle) / MiB;
    const verified = j.state === "complete" && Array.isArray(j.validation?.errors) && !j.validation.errors.length;
    if (verified) checkCompleted(r, j);
    if (j.memory) assert.deepEqual(j.memory, summarizeProtectedWindow(samples, { start: j.start, end }, blank));
    const m = j.metrics;
    return { round: j.round, state: j.cleanup.terminalState ?? j.state, verified, outputBytes: m.outputBytes, elapsedMs: m.elapsedMs,
      wallMs: end - j.start, peakMiB: increment, activeOnlyMiB: (peak.privateBytes - idle) / MiB,
      cleanupMiB: cleanup, valid: valid.length, missing: active.length - valid.length,
      peakSequence: peak.sequence, peakAt: peak.timestamp, maxRead: m.maxReadChunkBytes,
      maxWrite: m.maxWriteChunkBytes, peakQueued: m.peakQueuedBytes, peakPending: m.peakPendingOperations };
  });
  const passed = rows.length === 3 && rows.every(j => j.verified && j.peakMiB <= 250 && j.cleanupMiB <= 96 && !j.missing)
    && !r.failures.length && r.jobs.every(j => j.memory);
  assert.equal(r.status, (passed ? "passed" : "failed") + (trial ? "-mkv-avc-probe-5gb" : "-private-mkv-avc-mp4-5gb"));
  const last = r.jobs.at(-1);
  const burst = trial && last.stoppedAt ? serviceTrace(r, samples, last, rows.at(-1).peakSequence) : null;
  return { file, pin, passed, publicAcceptance: false, ...(trial ? { probeBytes: 5000000 } : {}), ...(burst ? { burst } : {}),
    browser: r.browser.version, bytes, seconds: input.seconds,
    sha256: input.sha256, blankMiB: blank / MiB, idleMiB: idle / MiB, rows, failures: r.failures,
    outputSha256: r.jobs[0]?.validation?.sha256, index: r.jobs[0]?.validation?.index };
}

export function renderScale(report) {
  const { rows } = report;
  const keys = Object.keys(rows[0]);
  const csv = [keys.join(","), ...rows.map(j => keys.map(k => j[k] ?? "").join(","))].join("\n") + "\n";
  const fmt = n => n.toFixed(2);
  const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Within · 5 GB AVC scaling</title>
<style>body{margin:3rem auto;padding:0 1rem;max-width:64rem;color:#16334a;font:16px/1.55 system-ui}
table{border-collapse:collapse;min-width:100%;font-variant-numeric:tabular-nums}section{overflow:auto}
th,td{padding:.6rem;text-align:left;border-bottom:1px solid #cee}meter{width:10rem}a{color:#056550}</style>
<main><p>Within · Headless Windows Chrome ${report.browser} · Private trial</p>
<h1>H.264 MKV → MP4 · ${report.passed ? "three verified saves" : "repeat gate failed"}</h1>
<p>${report.bytes.toLocaleString("en-US")} bytes · ${report.seconds} seconds · H.264 at 25 fps and stereo AAC.
The loopback build admitted this exact input size. It used the ${report.probeBytes ? "private 5,000,000-byte probe" : "shipped MP4 engine"} and a browser file handle.
No HEVC, re-encoding, public limit change or native picker claim.</p>
<p>Stable blank: ${fmt(report.blankMiB)} MiB. Loaded: ${fmt(report.idleMiB)} MiB.
Peak above blank includes the entire Chrome process tree. Meter scale: 0–500 MiB, budget 250 MiB.
Cleanup allowance: 96 MiB above loaded. Timing excludes validation.</p>
<section><table><thead><tr><th>Run</th><th>Verified</th><th>Written B</th><th>Wall s</th>
<th>MiB/s</th><th>Peak MiB</th><th>Above blank</th><th>Cleanup MiB</th><th>Valid / missing</th></tr></thead>
<tbody>${rows.map(j => `<tr><td>${j.round}</td><td>${j.verified ? "Yes" : "No"}</td><td>${j.outputBytes}</td>
<td>${fmt(j.wallMs / 1000)}</td><td>${fmt(j.outputBytes / MiB / (j.wallMs / 1000))}</td><td>${fmt(j.peakMiB)}</td>
<td><meter min="0" max="500" high="250" optimum="100" value="${j.peakMiB}"></meter></td>
<td>${fmt(j.cleanupMiB)}</td><td>${j.valid} / ${j.missing}</td></tr>`).join("\n")}</tbody></table></section>
${report.burst ? `<h2>Why the second save stopped</h2>
<p>Chrome started its on-device model service ${fmt(report.burst.serviceBornAfterBrowserMs / 1000)} seconds after launch.
The process was identified by CDP between two native observations of the same process birth. No process was excluded.
The cancelled row gives the last reported byte count, not a playable file. Wall time ends at the stop decision.</p>
<section><table><thead><tr><th>Observation</th><th>ms from stop</th><th>Service alone</th><th>Tree above blank</th></tr></thead><tbody>
${[["First breach",report.burst.firstOverLimit],["Peak through stop",report.burst.throughStop],
    ["Whole-session peak after stop",report.burst.wholeSessionAfterStop]].map(([label,p]) =>
    `<tr><td>${label}</td><td>${p.relativeToStopMs}</td><td>${fmt(p.serviceMiB)} MiB</td>
    <td>${fmt(p.treeAboveBlankMiB)} MiB</td></tr>`).join("")}</tbody></table></section>
` : ""}<p>${report.index ? "MP4 index: " + report.index.fragments + " fragments. Entries beyond 4 GiB by track: " +
    report.index.tracks.map(t => t.above4GiB).join(", ") + "." : "Full index validation unavailable."}
Media and temporary profiles removed. <a href="${report.file.slice(9)}">Browser receipt</a></p></main></html>\n`;
  return { json: JSON.stringify(report, null, 2) + "\n", csv, html };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode, file, pin] = process.argv.slice(2);
  assert.ok(mode === "--write" || mode === "--check");
  const proof = await scaleProof(file, pin);
  for (const [ext, data] of Object.entries(renderScale(proof))) {
    const target = new URL(file.replace(".json", "-scale." + ext), root);
    if (mode === "--write") await writeFile(target, data, { flag: "wx" });
    else assert.equal((await readFile(target)).toString(), data);
  }
  console.log(proof.rows);
}
