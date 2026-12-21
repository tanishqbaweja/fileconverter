// Reconstruct an attempted large AVC copy without regenerating the input.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { trialPolicy, slotSeed, checkSlotStart, nearTenName, nearTenSeconds, nearTenPreflight } from "./lib/mkv-avc-scale.mjs";
import { readArchivedGitSource } from "../tests/helpers/archived-git-source.mjs";
import { summarizeProtectedWindow } from "./lib/mkv-protected-repeat-contract.mjs";
import { reconcileChromiumBirths } from "./lib/reconcile-chromium-births.mjs";
import { checkLateStop, checkSlotReference, slotContent, releaseAdmission } from "./lib/mkv-avc-slot-recovery.mjs";
import { formula } from "./lib/public-stress-measurements.mjs";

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
    postStopOutsideActiveWindow: !job.stopComplete || Date.parse(session.timestamp)>job.stopComplete,
    processesExcluded: false };
}

// Observe the complete idle-to-cleanup trace, not just the periods when
// media is being written. Keep out-of-window events clearly labelled.
export function slotTrace(r,samples) {
  const workers = r.slotWorkers;
  assert.ok(workers?.stopped && !workers.overflow && !workers.forcedGc);
  assert.ok(Number.isFinite(r.tabOrigin));
  assert.ok(samples.every((p,i) => p.sequence === i + 1));
  const active = t => r.jobs.find(j => j.start <= t && t <= (j.end ?? j.stopComplete ?? j.stoppedAt));
  const intervals = new Map();
  let peak, missing = 0;
  const start = Date.parse(r.browserBirth.createdAt);
  for (const sample of samples) {
    const t = Date.parse(sample.timestamp);
    const key = Math.floor((t - start) / 1000);
    let second = intervals.get(key);
    if (!second) {
      second = {second:key, peakMiB:null, activeMiB:null, samples:0, unavailable:0};
      intervals.set(key,second);
    }
    if (sample.privateBytes === null || !sample.processes) {
      missing++;
      second.unavailable++;
      continue;
    }
    assert.equal(sample.processes.reduce((n,p) => n+p.privateBytes,0),sample.privateBytes);
    const increment = (sample.privateBytes-r.blank.privateBytes)/MiB;
    second.samples++;
    if (second.peakMiB === null || second.peakMiB < increment) second.peakMiB = increment;
    if (active(t) && (second.activeMiB === null || second.activeMiB < increment)) second.activeMiB = increment;
    if (!peak || increment > peak.incrementMiB) {
      peak = { sequence:sample.sequence, timestamp:sample.timestamp, incrementMiB:increment,
        activeRound:active(t)?.round ?? null, rssMiB:sample.rssBytes === null ? null : sample.rssBytes/MiB };
    }
  }
  assert.ok(peak && intervals.size <= 30000);
  const bursts = [];
  for (const row of r.burstRoleWitness?.rows ?? []) {
    if (row.status !== "finished") continue;
    for(const c of row.candidates) {
      if (c.role !== "on_device_model.mojom.OnDeviceModelService") continue;
      const same = s => s.processes?.find(p => ["pid","parentPid","creationFileTime","createdAt"].every(k => p[k]===c.identity[k]));
      const before = samples[row.before.sequence-1], after = samples[row.after.sequence-1];
      assert.ok(same(before) && same(after) && c.role === c.cdpType);
      assert.ok(Date.parse(before.timestamp)<=row.requestedAt && row.requestedAt<=row.repliedAt && row.repliedAt<Date.parse(after.timestamp));
      const hits = samples.filter(s => s.privateBytes !== null && same(s));
      const largest = hits.reduce((a,b) => same(a).privateBytes >= same(b).privateBytes ? a : b);
      bursts.push({role:c.role, pid:c.identity.pid, creationFileTime:c.identity.creationFileTime,
        firstMs:Date.parse(c.identity.createdAt)-start, peakSequence:largest.sequence,
        peakMiB:same(largest).privateBytes/MiB, atWholeSessionPeakMiB:same(samples[peak.sequence-1]) ? same(samples[peak.sequence-1]).privateBytes/MiB : null,
        activeSamples:hits.filter(s=>active(Date.parse(s.timestamp))).length});
    }
  }
  return { sampleCount:samples.length, missing, peak, bursts, timeline:[...intervals.values()] };
}

export async function verifiedSlotRecovery() {
  const file = "evidence/2026-12-21T12-11-01-710Z-mkv-avc-mp4.json";
  const pin = "b6e2bcb778dcbc8e0bd1d4ef0e6fcc9bf4aae5029e9e3f80d156c14f2fda23f5";
  const proof = await scaleProof(file,pin);
  assert.ok(proof.recovery && proof.passed && proof.rows.length===5 && !proof.recovered);
  assert.equal(proof.session.missing,0);
  return {file,pin,point:proof.comparison[1]};
}

async function compareSlotScale(r,rows) {
  const { checkedSeries,slotRefs } = await import("./report-mkv-avc-mp4.mjs");
  assert.deepEqual(r.releaseProof,slotRefs);
  const release = await checkedSeries(slotRefs,true,true);
  const atLimit = JSON.parse(await read(slotRefs[0][0]));
  assert.deepEqual(atLimit.staged.build,r.staged.build);
  assert.deepEqual(atLimit.browser,r.browser);
  for (const [name,hash] of Object.entries(atLimit.sourcePins)) {
    if (/^(app|lib|workers|public)\//.test(name))
      assert.equal(r.sourcePins[name],r.releaseAdmission?.changes[name] ?? hash,name);
  }
  const point = (bytes,saves) => {
    assert.ok(saves.length > 0);
    const seconds = saves.map(s=>s.elapsedMs/1000).sort((a,b)=>a-b);
    const median = (seconds[Math.floor((seconds.length-1)/2)] + seconds[Math.floor(seconds.length/2)])/2;
    const output = saves[0].outputBytes;
    assert.ok(saves.every(s=>s.outputBytes===output && s.peakQueuedBytes<=262144));
    return { inputBytes:bytes, outputBytes:output, saves:saves.length,
      worstActiveMiB:Math.max(...saves.map(s=>s.incrementalPrivateMiB)),
      medianSeconds:median, throughputMiBps:bytes/MiB/median };
  };
  const points = [point(release.source.bytes,release.runs)];
  if (r.probeTrial==="slot10gb") {
    const control = await verifiedSlotRecovery();
    assert.deepEqual(r.scaleReference,control);
    points.push(control.point);
    const prior = JSON.parse(await read(control.file));
    assert.deepEqual(r.inputs[0].seedRecipe,prior.inputs[0].seedRecipe);
    assert.deepEqual(r.inputs[0].slotControl,prior.inputs[0].slotControl);
    assert.deepEqual(r.browser,prior.browser);
    assert.deepEqual(r.staged.build,prior.staged.build);
  }
  const completed = rows.filter(row=>row.verified && !row.missing);
  if (completed.length) points.push(point(Number(r.inputs[0].facts.format.size),
    completed.map(s=>({...s,incrementalPrivateMiB:s.peakMiB,peakQueuedBytes:s.peakQueued}))));
  return points;
}

function rateChart(points) {
  const maxima = ["inputBytes","outputBytes","medianSeconds","throughputMiBps","worstActiveMiB"];
  const labels = ["Input GB","Output GB","Median engine s","Input MiB/s","Peak MiB"];
  const maximum = maxima.map(k=>k.endsWith("Bytes") ? 10.3e9 : k==="worstActiveMiB" ? 250 :
    Math.max(1,...points.map(p=>p[k])));
  const fmt = (k,n) => k.endsWith("Bytes") ? (n/1e9).toFixed(3) : n.toFixed(2);
  return `<h3>Verified output by source size</h3>
<p>Each column starts at zero and uses the same scale down the column. Memory is above blank Chrome.
The 5.42 and 10.06 GB sources share the same video pattern and encoding settings.
An attempt without a verified output is omitted from this chart, not from the run table.</p>
<section><table><thead><tr>${labels.map(s=>"<th>"+s+"</th>").join("")}</tr></thead>
<tbody>${points.map(p=>`<tr>${maxima.map((k,i)=>`<td>${fmt(k,p[k])}<br>
<meter aria-label="${labels[i]}" min="0" max="${maximum[i]}" value="${p[k]}"></meter></td>`).join("")}</tr>`).join("")}</tbody>
</table></section>`;
}

function scaleChart(trace,points) {
  const { timeline, peak, bursts } = trace;
  const bottom = Math.min(0, ...timeline.flatMap(row=>row.peakMiB === null ? [] : [row.peakMiB]));
  const top = Math.max(300, Math.ceil(peak.incrementMiB/50)*50);
  const y = n => Math.round((top-n)*190/(top-bottom))+10;
  const width = Math.max(1,timeline.at(-1).second-timeline[0].second+1);
  const plot = (key,color) => timeline.filter(s => s[key] !== null).map(s => {
    const x = 800*(s.second-timeline[0].second)/width;
    return `<path stroke="${color}" stroke-width="${Math.max(1,800/width)}" d="M${x.toFixed(1)} ${y(bottom)} V${y(s[key])}"/>`;
  }).join("");
  return `<h2>Completed saves with the same writer</h2>
<p>Same engine and worker sources. Different synthetic 720p inputs; not a controlled speed comparison.
Only independently verified outputs with complete memory samples are plotted here. Failed attempts remain in the table above.</p>
<section><table><thead><tr><th>Input B</th><th>Output B</th><th>Saves</th><th>Median engine s</th>
<th>Input MiB/s</th><th>Peak MiB</th><th>0–250 MiB</th></tr></thead><tbody>
${points.map(p=>`<tr><td>${p.inputBytes}</td><td>${p.outputBytes}</td><td>${p.saves}</td>
<td>${p.medianSeconds.toFixed(3)}</td><td>${p.throughputMiBps.toFixed(2)}</td><td>${p.worstActiveMiB.toFixed(3)}</td>
<td><meter max="250" value="${p.worstActiveMiB}"></meter></td></tr>`).join("")}</tbody></table></section>
<h2>Complete Chrome session</h2>
<p>One-second peaks above blank Chrome. Teal: active saves. Grey: whole session including startup, independent validation and cleanup.
+250 MiB limit in red. Range: ${bottom.toFixed(1)} to ${top} MiB over ${width} seconds.
Unavailable samples: ${trace.missing} of ${trace.sampleCount}, never imputed.</p>
<svg viewBox="0 0 800 210" role="img" aria-label="Private memory during saves and the complete session">
${plot("peakMiB","#bbc9d2")}${plot("activeMiB","#017b72")}
<path stroke="#a02429" stroke-width="2" d="M0 ${y(250)} h800"/></svg>
<p>Session peak +${peak.incrementMiB.toFixed(3)} MiB, ${peak.activeRound ? "during save "+peak.activeRound : "outside active saves"}.
${bursts.map(b => "Chrome model service at "+(b.firstMs/1000).toFixed(3)+" s: peak "+b.peakMiB.toFixed(3)+" MiB; "+b.activeSamples+" active readings.").join(" ")}
No process is excluded. A session peak outside an active save cannot clear prior failures.</p>`;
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
  if (["slot5gb","slot5gb-recovery","slot10gb","release5gb"].includes(r.probeTrial)) {
    const transfer = m.mkvOutputTransfer;
    assert.deepEqual(transfer.avcSlot, {capacityBytes:262144, allocations:1, released:true});
    assert.ok(!transfer.slotWorker && !transfer.borrowedBytes && transfer.pipeline.readsDuringWrite > 0);
    assert.equal(transfer.pipeline.submitted,transfer.pipeline.completed);
    assert.equal(transfer.pipeline.completedBytes,m.outputBytes);
    assert.equal(transfer.copiedBytes,m.outputBytes);
  }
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

// Preserve the failed terminal status. Only this immutable archive had the
// old cleanup ceiling. Check both the original and later OS inventories.
async function replayCleanup(r, samples, file, pin) {
  assert.equal(pin, "74ae1ecc4eec216ce0de662131c7649b0f41733636309fc1e420d5b707044d86");
  const receipt = await read(file.replace(".json","-cleanup.json"));
  assert.equal(sha(receipt), "2f5125f00516e73b23a996e9d72ce018318476d765cdd4dd5ac8d655f7d5754d");
  const p = JSON.parse(receipt);
  assert.deepEqual([p.file,p.pin,p.archive,p.samples,p.pinsChecked],
    [file,pin,r.archive.sha256,samples.length,Object.keys(r.sourcePins).length]);
  assert.ok(r.failures.length === 2 && r.failures[0].includes("samples.length <= 10000") &&
    r.failures[1].includes("Keep active profile for safe diagnosis"));
  assert.equal(samples.length, r.observer.sequence);
  const identity = r.browserBirth;
  assert.deepEqual(r.browserCleanup.identity, identity);
  const observedPids = [...new Set([identity.pid,...samples.flatMap(s=>s.processes.map(t=>t.pid))])];
  assert.deepEqual(observedPids,r.browserCleanup.observedPids);
  const prior = r.browserCleanup.observations.at(-1);
  assert.equal(prior.unavailable,null);
  for (const [current,proof] of [[prior.current,p.original],[p.current,p.verified]]) {
    assert.deepEqual(reconcileChromiumBirths({identity,observedPids,samples,current}),proof);
    assert.ok(proof.allObservedBirthsAbsent && proof.noProcessesKilled);
  }
  assert.ok(p.serverBirthAbsent && p.ownedRuntimeRemoved && Date.parse(p.removedAt) >= Date.parse(p.acquiredAt)
    && Date.parse(p.acquiredAt) > Date.parse(r.finishedAt));
  assert.equal(p.fixtureBytes,Number(r.inputs[0].facts.format.size));
  return { file:file.replace(".json","-cleanup.json"), removedAt:p.removedAt, observedPids:observedPids.length };
}

const actions = ["fresh","cancel","save","reject","save"];

export async function checkReleasePicker() {
  const raw = await read(releaseAdmission.picker);
  assert.equal(sha(raw),releaseAdmission.pickerHash);
  const p = JSON.parse(raw);
  assert.equal(p.status,"passed-headless-selector-only-not-conversion-acceptance");
  assert.ok(p.publicWorkerReady && p.headless && p.windowsHide && p.ownedRuntimeRemoved &&
    p.birthCleanup.allObservedBirthsAbsent && !p.publicEngineReplacement && !p.conversions);
  assert.deepEqual([p.failures,p.pageErrors,p.forbiddenRequests],[[],[],[]]);
  assert.equal(p.compatibleDefault,"mkv-to-mp4-avc");
  assert.match(p.avcCatalogue,/input limit 5\.0 GiB/);
  assert.match(p.avcPlan,/copy.*H\.264.*copy.*AAC.*edit list/is);
  assert.deepEqual(p.originalBefore,p.originalAfter);
  assert.equal(p.originalBefore.sha256,"31f36695b5b44c62125a9e4264e84dc085accd21c02cc3487aae597f54b9db34");
  assert.equal(p.originalBefore.bytes,2958573265);
  assert.ok(!p.originalOptions.includes(p.compatibleDefault) && !p.originalOptions.includes("mkv-to-mp4"));
  assert.match(p.avcWorkerRefusal.message,/requires H\.264 video.*HEVC is not supported/);
  for (const k of ["inputBytes","outputBytes","peakWasmMemoryBytes","peakPendingOperations"])
    assert.equal(p.avcWorkerRefusal.metrics[k],0);
  for (const name of ["app/converter/ConverterApp.tsx","workers/conversion.worker.ts","lib/capability-registry.ts"])
    assert.equal(p.sourcePins[name],releaseAdmission.changes[name]);
  return p;
}

// The same worker must not survive into the next attempt. Compare Playwright
// identities separately from the native process census and CDP targets.
export function slotJobFacts(r,job) {
  const { phases,playwright } = r.slotWorkers;
  const phase = suffix => phases.find(p=>p.phase===job.round+"-"+suffix);
  const active = phase("writing"), after = phase("cleanup");
  const writer = active?.readers?.length === 1 ? playwright.find(w=>w.id===active.readers[0]) : null;
  const stopped = writer?.role==="conversion" && writer.born<=active.startedAt &&
    writer.closed>=active.startedAt && writer.closed<=after?.completedAt &&
    !after.readers.includes(writer.id);
  const captured = active?.realms ?? [];
  const heap = role => captured.find(t=>t.role===role && t.available)?.usedJSHeapBytes ?? null;
  return { action:job.action, stopped:!!stopped,
    interruption:job.action==="cancel" || job.action==="reject",
    firstObservedBytes:job.writing ?? null,
    interruptionBytes:job.acknowledged ?? job.rejectAt ?? null,
    discarded:job.emptyOrAbsent ?? null,
    workerHeap:heap("conversion"), pageHeap:heap("page"),
    storageAfter:after?.storage?.usage ?? null,
    cancelLatencyMs:job.cancelAt && job.end ? job.end-job.cancelAt : null,
    acknowledgedBytes:(job.terminalMetrics ?? job.metrics).mkvOutputTransfer?.pipeline.completedBytes ?? null };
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
  const recovered = r.memoryDiagnostic ? null : await replayCleanup(r,samples,file,pin);
  if (!recovered) {
    assert.equal(samples.length, r.memoryDiagnostic.samples);
    assert.ok(r.birthCleanup.allObservedBirthsAbsent && r.ownedRuntimeRemoved);
  }
  assert.ok(r.host.safeToStart && r.preLaunch.safeToStart && r.availableBytes >= 24 * 1024 ** 3);
  assert.ok(r.blank.stable && r.loaded.stable && r.headless && r.windowsHide);
  assert.deepEqual(r.forbiddenRequests, []);
  assert.deepEqual(r.pageErrors, []);
  const production = r.probeTrial==="release5gb";
  assert.ok(r.avcMp4 && !r.staged.publicLimitChanged);
  const input = r.inputs[0], bytes = Number(input.facts.format.size);
  assert.ok(input.scaled && input.stress);
  if (production) {
    assert.deepEqual(r.releaseAdmission,releaseAdmission);
    assert.equal(bytes,releaseAdmission.limit);
    assert.equal(r.staged.privateOnly,undefined);
    assert.ok(!r.publicEngineReplacement && r.serverLaunch.arguments.includes("dist/server/wrangler.json"));
    const picker = await checkReleasePicker();
    assert.deepEqual(r.browser,picker.browser);
    assert.notEqual(r.browserBirth.createdAt,picker.browserBirth.createdAt);
    assert.deepEqual(r.scaleReference,await verifiedSlotRecovery());
    if (!r.failures.length) {
      assert.equal(r.jobs[0].automatic,true);
      for (const j of r.jobs) assert.match(j.disclosure,/without re-encoding.*background services/is);
    }
  } else {
    assert.equal(r.releaseAdmission,undefined);
    assert.ok(r.staged.privateOnly && bytes === r.staged.trialBytes);
  }
  // Replay the exact byte-limit policy used in each of the separate trials.
  const policyPath = "lib/mkv-iso-clock-qualification.ts";
  const recovery = production || r.probeTrial === "slot5gb-recovery";
  const nearTen = r.probeTrial === "slot10gb";
  const slot = recovery || nearTen || r.probeTrial === "slot5gb";
  if (recovery) {
    assert.deepEqual(r.slotRecovery,slotContent);
    await checkSlotReference(r);
    assert.deepEqual(r.jobs.map(j=>j.action),actions.slice(0,r.jobs.length));
    assert.equal(r.observer.sequence,samples.length);
    assert.equal(r.observer.processNameOrSandboxExclusions,false);
    assert.equal(r.observer.memoryFormulaChanged,false);
    assert.equal(r.birthCleanup.observedPidCount,r.browserCleanup.observedPids.length);
    assert.deepEqual(r.browserCleanup.identity,r.browserBirth);
    assert.deepEqual([...new Set([r.browserBirth.pid,...samples.flatMap(s=>(s.processes??[]).map(p=>p.pid))])],
      r.browserCleanup.observedPids);
  }
  const revision = slot ? "d32042a8557b6b2c2011830868e47da471590f5e" : "d1a71bf5a73338f599debff4b5443a0ad686358f";
  if (production) {
    for (const [name,hash] of Object.entries(releaseAdmission.changes)) assert.equal(r.sourcePins[name],hash,name);
  } else {
    const policy = readArchivedGitSource(revision, policyPath,r.sourcePins[policyPath]).toString();
    assert.equal(sha(trialPolicy(policy, bytes, nearTen)), r.staged.trialPolicySha256);
  }
  if (slot) {
    const control = input.slotControl;
    if (nearTen) {
      assert.equal(input.name,nearTenName);
      assert.ok(input.nearTen && r.availableBytes>=32*1024**3);
      assert.equal(r.trialStorage.length,r.jobs.length);
      for (const s of r.trialStorage) assert.deepEqual(s,nearTenPreflight(s,bytes));
      if (r.jobs[0].validation?.index) {
        const index = r.jobs[0].validation.index;
        assert.equal(index.fragments,2*nearTenSeconds);
        for (const t of index.tracks) assert.ok(t.entries===index.fragments && t.above8GiB>0 && t.last>=2**33);
      }
    }
    assert.equal(control.seedHash,slotSeed.sha256);
    assert.equal(control.digest,slotSeed.control);
    assert.equal(control.firstEightBytes,checkSlotStart(control.packets));
    assert.equal(input.seconds,nearTen ? nearTenSeconds : slotSeed.seconds);
    assert.equal(input.seedBytes,slotSeed.seedBytes);
    assert.equal(input.seedRecipe[input.seedRecipe.indexOf("-qp")+1],slotSeed.qp);
    assert.ok(bytes >= 5400000000 && r.staged.directReleaseAssets);
    assert.ok(!r.staged.originalPin && !r.launch.some(s => s.includes("disable")));
    assert.ok(r.tabOrigin && r.isoRounds === 3 && r.jobs.length <= (recovery ? 5 : 3));
    for (const file of ["workers/conversion.worker.ts","workers/media-remux.ts","workers/mkv-output-pipeline.ts",
      "workers/mkv-corrected-direct-output.ts","app/converter/ConverterApp.tsx"]) {
      assert.match(r.sourcePins[file],/^[a-f0-9]{64}$/);
      if (!production || !releaseAdmission.changes[file]) readArchivedGitSource(revision,file,r.sourcePins[file]);
    }
  }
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
    // In the extended trial count time spent aborting the transaction,
    // not just the interval up to the monitor's stop decision.
    const end = j.end ?? (nearTen || production ? j.stopComplete : null) ?? j.stoppedAt;
    assert.ok(end >= j.start);
    const active = samples.filter(s => Date.parse(s.timestamp) >= j.start && Date.parse(s.timestamp) <= end);
    const valid = active.filter(s => s.privateBytes !== null && Array.isArray(s.processes));
    assert.ok(valid.length);
    for (const s of valid) assert.equal(s.processes.reduce((sum,p) => sum + p.privateBytes, 0), s.privateBytes);
    const peak = valid.reduce((a,b) => a.privateBytes >= b.privateBytes ? a : b);
    const rss = valid.map(s=>s.rssBytes).filter(Number.isFinite);
    const increment = (peak.privateBytes - blank) / MiB;
    const cleanup = (j.after.privateBytes - idle) / MiB;
    const verified = j.state === "complete" && Array.isArray(j.validation?.errors) && !j.validation.errors.length;
    if (verified) checkCompleted(r, j);
    if (j.memory) assert.deepEqual(j.memory, summarizeProtectedWindow(samples, { start: j.start, end }, blank));
    const m = (nearTen || production) && j.terminalMetrics ? j.terminalMetrics : j.metrics;
    return { round: j.round, state: j.cleanup.terminalState ?? j.state, verified, outputBytes: m.outputBytes, elapsedMs: m.elapsedMs,
      ...(nearTen || production ? { stopDecisionMs:j.stoppedAt ? j.stoppedAt-j.start : null,
        bytesAtDecision:j.stoppedAt ? j.metrics.outputBytes : null,
        stoppedAfterMs:j.stopComplete ? j.stopComplete-j.start : null,
        peakThroughDecisionMiB:j.liveIncrementMiB ?? null,
        peakRssMiB:rss.length ? Math.max(...rss)/MiB : null } : {}),
      ...(recovery || nearTen ? slotJobFacts(r,j) : {}),
      ...(slot ? {reads:m.audioInputTransport?.readCalls, acknowledged:m.mkvOutputTransfer?.pipeline.completed,
        overlap:m.mkvOutputTransfer?.pipeline.readsDuringWrite, slotBytes:m.mkvOutputTransfer?.avcSlot.capacityBytes,
        slotReleased:(j.terminalMetrics ?? m).mkvOutputTransfer?.avcSlot.released} : {}),
      wallMs: end - j.start, peakMiB: increment, activeOnlyMiB: (peak.privateBytes - idle) / MiB,
      cleanupMiB: cleanup, valid: valid.length, missing: active.length - valid.length,
      peakSequence: peak.sequence, peakAt: peak.timestamp, maxRead: m.maxReadChunkBytes,
      maxWrite: m.maxWriteChunkBytes, peakQueued: m.peakQueuedBytes, peakPending: m.peakPendingOperations };
  });
  if ((recovery || nearTen) && !r.failures.length) {
    assert.deepEqual(r.jobs.map(j=>j.action),recovery ? actions : ["save","save","save"]);
    assert.equal(r.conversions,3);
    assert.equal(r.slotWorkers.phases.length,recovery ? 16 : 10);
    for (const [i,row] of rows.entries()) {
      const j = r.jobs[i];
      assert.equal(row.stopped,true);
      assert.equal(row.storageAfter,0);
      assert.equal(j.cleanupAboveIdleMiB,row.cleanupMiB);
      assert.equal(row.state,j.state);
      if (production) {
        assert.ok(j.outputRemoved && j.memory.validSamples===row.valid && !j.memory.unavailableSamples);
        assert.equal(j.memory.incrementalPrivateMiB,row.peakMiB);
        assert.ok(row.valid>0 && row.peakRssMiB>0 && row.workerHeap>0 && row.pageHeap>0);
        assert.equal(row.acknowledgedBytes,row.outputBytes);
      }
      if (row.interruption) checkLateStop(j);
      else if (recovery) assert.equal(j.validation.sha256,slotContent.output);
    }
  }
  const passed = rows.length === (recovery ? 5 : 3) && rows.every(j => (j.verified || j.interruption) && j.peakMiB <= 250 && j.cleanupMiB <= 96 && !j.missing)
    && !r.failures.length && r.jobs.every(j => j.memory);
  assert.equal(r.status, (passed ? "passed" : "failed") + (production ? "-release-mkv-avc-mp4-scale" : slot ? "-mkv-avc-probe-"+r.probeTrial :
    trial ? "-mkv-avc-probe-5gb" : "-private-mkv-avc-mp4-5gb"));
  const last = r.jobs.at(-1);
  const burst = trial && last.stoppedAt ? serviceTrace(r, samples, last, rows.at(-1).peakSequence) : null;
  let abort;
  if ((nearTen || production) && last.stoppedAt) {
    const m = last.terminalMetrics, p = m.mkvOutputTransfer.pipeline;
    assert.equal(last.cleanup.terminalState,"cancelled");
    assert.ok(last.cleanup.cancellationRequested && last.stopComplete>=last.stoppedAt);
    assert.ok(m.outputBytes>=last.metrics.outputBytes && last.liveIncrementMiB>250);
    assert.deepEqual([m.pendingOperations,m.queuedBytes,m.peakPendingOperations,m.peakWasmMemoryBytes],[0,0,1,32*MiB]);
    assert.ok(m.mkvInputLifecycle.opened===m.mkvInputLifecycle.released && !m.mkvInputLifecycle.releaseFailures);
    assert.deepEqual(m.mkvOutputTransfer.avcSlot,{capacityBytes:262144,allocations:1,released:true});
    assert.deepEqual([p.completedBytes,p.completed],[m.outputBytes,p.submitted]);
    assert.equal(rows.at(-1).storageAfter,0);
    assert.equal(rows.at(-1).stopped,true);
    abort = { lastProgressBytes:last.metrics.outputBytes, finalAcknowledgedBytes:m.outputBytes,
      finalAcknowledgements:p.completed-last.metrics.mkvOutputTransfer.pipeline.completed,
      elapsedMs:last.stopComplete-last.stoppedAt, decisionMiB:last.liveIncrementMiB,
      witness:serviceTrace(r,samples,last,last.livePeak.sequence) };
  }
  if (production && passed) {
    assert.equal(r.memoryDiagnostic.missingSamples,0);
    assert.equal(r.memoryDiagnostic.validSamples,samples.length);
    assert.equal(rows.filter(row=>row.verified).length,3);
  }
  return { file, pin, passed, publicAcceptance: production && passed,
    ...(production ? {production:releaseAdmission,abort} : {}),
    ...(trial ? { probeBytes: 5000000 } : {}), ...(burst ? { burst } : {}),
    ...(recovered ? {recovered} : {}),
    ...(recovery ? {recovery:slotContent} : {}),
    ...(nearTen ? {nearTen:true,storage:r.trialStorage,reference:r.scaleReference,abort} : {}),
    ...(slot ? {slotBytes:262144, session:slotTrace(r,samples), comparison:await compareSlotScale(r,rows)} : {}),
    browser: r.browser.version, bytes, seconds: input.seconds,
    sha256: input.sha256, blankMiB: blank / MiB, idleMiB: idle / MiB, rows, failures: r.failures,
    outputSha256: r.jobs[0]?.validation?.sha256, index: r.jobs[0]?.validation?.index };
}

// Only the normal production build can supply a public registry entry.
// Keep interruptions in the peak, but never include them as completed runs.
export async function releaseStress(file,pin) {
  const proof = await scaleProof(file,pin);
  assert.ok(proof.production && proof.publicAcceptance && proof.passed && !proof.recovered);
  const raw = await read(file);
  assert.equal(sha(raw),pin);
  const r = JSON.parse(raw);
  const runs = [], additional = [];
  for (const [i,row] of proof.rows.entries()) {
    const j = r.jobs[i], m = j.metrics;
    const result = { round:j.round, action:j.action, state:j.state, removed:j.outputRemoved,
      sourceBytes:m.inputBytes, outputBytes:m.outputBytes, elapsedMs:m.elapsedMs, wallMs:row.wallMs,
      incrementalPrivateMiB:row.peakMiB, cleanupAboveIdleMiB:row.cleanupMiB,
      peakPrivateBytes:j.memory.peak.privateBytes, peakRssBytes:row.peakRssMiB*MiB,
      conversionOnlyPrivateMiB:row.activeOnlyMiB, cleanupPrivateBytes:j.after.privateBytes,
      cleanupDeltaFromLoadedMiB:row.cleanupMiB, validSamples:row.valid,
      peakWasmMemoryBytes:m.peakWasmMemoryBytes, sharedArrayBufferBytes:m.sharedArrayBufferBytes,
      activeWorkerCount:m.activeWorkerCount, peakPendingOperations:m.peakPendingOperations,
      peakQueuedBytes:m.peakQueuedBytes, maxReadChunkBytes:m.maxReadChunkBytes, maxWriteChunkBytes:m.maxWriteChunkBytes,
      acknowledgedBytes:row.acknowledgedBytes, slotReleased:row.slotReleased,
      workerExited:row.stopped, storageAfter:row.storageAfter };
    if (row.interruption) {
      checkLateStop(j);
      additional.push({...result, partialDiscarded:j.emptyOrAbsent});
    } else {
      assert.ok(row.verified && j.validation.sha256===slotContent.output);
      runs.push({...result, validationBytes:j.binding.logicalBytes, sha256:j.validation.sha256,
        validatedBy:i===0 ? "full decode and all packets" : "whole file SHA-256, edits and fragment indexes"});
    }
  }
  assert.deepEqual(runs.map(j=>j.round),[1,3,5]);
  assert.deepEqual(additional.map(j=>j.round),[2,4]);
  return {
    profileId:"mkv-to-mp4-avc", source:{bytes:proof.bytes,sha256:proof.sha256}, formula,
    limitMiB:250, passed:true, runs, additional, browser:proof.browser, headless:true,
    blankBaseline:{stable:true,privateBytes:r.blank.privateBytes},
    loadedIdle:{stable:true,privateBytes:r.loaded.privateBytes}, cleanupRecoveryLimitMiB:96,
    peakPrivateBytes:Math.max(...r.jobs.map(j=>j.memory.peak.privateBytes)),
    incrementalPrivateMiB:Math.max(...proof.rows.map(row=>row.peakMiB)),
    sessionPeak:proof.session.peak, processTreeSamples:proof.session.sampleCount,
    checks:{processTreePrivateMemory:true,repeatableOutputHash:true,pendingOperations:true,queuedBytes:true,
      readChunkBytes:true,writeChunkBytes:true,wasmMemoryBytes:true,cleanupRecovery:true},
    publishedAssets:true,directDirectoryAdapter:true,
    references:[[file,pin],[releaseAdmission.picker,releaseAdmission.pickerHash]],
    scope:"Production H.264/AAC MKV to fragmented MP4 remux. No re-encoding, HEVC, 10 GB or native picker claim.",
  };
}

export function renderScale(report) {
  const { rows } = report;
  const keys = Object.keys(rows[0]);
  const csv = [keys.join(","), ...rows.map(j => keys.map(k => j[k] ?? "").join(","))].join("\n") + "\n";
  const fmt = n => n.toFixed(2);
  const memory = n => Number.isFinite(n) ? fmt(n/MiB) : "Unavailable";
  const abort = report.abort;
  const stop = abort ? `<h2>Memory limit exceeded</h2>
<p>The monitor triggered at +${fmt(abort.decisionMiB)} MiB. The peak in the table includes
the following ${abort.elapsedMs} ms through terminal cancellation. Last reported: ${abort.lastProgressBytes} bytes.
Another ${abort.finalAcknowledgements} writes settled; all ${abort.finalAcknowledgedBytes} bytes were discarded.
${abort.witness ? "The on-device model service was identified by process birth and CDP. It accounted for "+
fmt(abort.witness.wholeSessionAfterStop.serviceMiB)+" MiB at the session peak." : "No confirmed service attribution."}</p>` : "";
  const recoveryDetails = report.recovery || report.nearTen ? stop+`<h2>Recovery and worker cleanup</h2>
<p>Sampled JavaScript heap while writing, not the process-tree peak. Storage after removing
the browser destination is in bytes. A missing reading is not zero.</p>
<section><table><thead><tr><th>Attempt</th><th>State</th><th>Writes acknowledged</th>
<th>Worker MiB</th><th>Page MiB</th><th>Worker exited</th><th>Storage B</th></tr></thead>
<tbody>${rows.map(j=>`<tr><td>${j.round} · ${j.action}</td><td>${j.state}</td><td>${j.acknowledged ?? "Unavailable"}</td>
<td>${memory(j.workerHeap)}</td><td>${memory(j.pageHeap)}</td><td>${j.stopped ? "Yes" : "Unverified"}</td>
<td>${j.storageAfter ?? "Unavailable"}</td></tr>`).join("")}</tbody></table></section>` : "";
  const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Within · ${report.nearTen ? 10 : 5} GB AVC scaling</title>
<style>body{margin:3rem auto;padding:0 1rem;max-width:64rem;color:#16334a;font:16px/1.55 system-ui}
table{border-collapse:collapse;min-width:100%;font-variant-numeric:tabular-nums}section{overflow:auto}
th,td{padding:.6rem;text-align:left;border-bottom:1px solid #cee}meter{width:10rem}a{color:#056550}</style>
<main><p>Within · Headless Windows Chrome ${report.browser} · ${report.production ? "Production package" : "Private trial"}</p>
<h1>H.264 MKV → MP4 · ${report.recovered ? "three verified saves, original cleanup gate failed" : report.passed ? "three verified saves" : "repeat gate failed"}</h1>
${report.nearTen ? `<p>Same video pattern and audio settings as the <a href="${report.reference.file.slice(9)}">5.42 GB comparison</a>. A partial write is not a saved output.
${report.index ? "Seek entries beyond 8 GiB by track: "+report.index.tracks.map(t=>t.above8GiB).join(", ")+ "." : "No verified 8 GiB index."}</p>` : ""}${report.recovery ? `<p>Fresh browser, same tab throughout. Cancel safely and a one-shot rejection by the browser file stream after 4 GiB, each followed by a full save. Interruption rows show acknowledged bytes only, not playable outputs. <a href="${report.recovery.file.slice(9)}">Earlier decoded control</a>.</p>` : ""}<p>${report.bytes.toLocaleString("en-US")} bytes · ${report.seconds} seconds · H.264 at 25 fps and stereo AAC.
${report.production ? "The production build used its normal per-file limit and automatic MP4 choice." : "The loopback build admitted this exact input size."} It used the ${report.probeBytes ? "private 5,000,000-byte probe" : "shipped MP4 engine"} and a browser file handle.
${report.production ? "No HEVC, re-encoding, 10 GB or native picker claim." : "No HEVC, re-encoding, public limit change or native picker claim."}</p>
${report.recovered ? `<p>The original cleanup check could handle only 10,000 samples. Both the original and later process inventories confirm all ${report.recovered.observedPids} observed browser identities exited. <a href="${report.recovered.file.slice(9)}">Post-run deletion receipt</a>. The failed status stands.</p>` : ""}<p>Stable blank: ${fmt(report.blankMiB)} MiB. Loaded: ${fmt(report.idleMiB)} MiB.
Peak above blank includes the entire Chrome process tree. Meter scale: 0–500 MiB, budget 250 MiB.
Cleanup allowance: 96 MiB above loaded. Timing excludes validation.</p>
<section><table><thead><tr><th>Run</th><th>Verified</th><th>Written B</th><th>Wall s</th>
<th>MiB/s</th><th>Peak MiB</th><th>Above blank</th><th>Cleanup MiB</th><th>Valid / missing</th></tr></thead>
<tbody>${rows.map(j => `<tr><td>${j.round}${j.action ? " · "+j.action : ""}</td><td>${j.verified ? "Yes" : j.interruption && j.discarded ? "Discarded" : "No"}</td><td>${j.outputBytes}</td>
<td>${fmt(j.wallMs / 1000)}</td><td>${fmt(j.outputBytes / MiB / (j.wallMs / 1000))}</td><td>${fmt(j.peakMiB)}</td>
<td><meter min="0" max="500" high="250" optimum="100" value="${j.peakMiB}"></meter></td>
<td>${fmt(j.cleanupMiB)}</td><td>${j.valid} / ${j.missing}</td></tr>`).join("\n")}</tbody></table></section>
${recoveryDetails}${report.nearTen ? rateChart(report.comparison) : ""}${report.session ? scaleChart(report.session,report.comparison) : ""}${report.burst ? `<h2>Why the second save stopped</h2>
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
  if (mode === "--write-release" || mode === "--check-release") {
    const report = await releaseStress(file,pin);
    const target = new URL(file.replace(/-mkv-avc-mp4\.json$/, "-mkv-to-mp4-avc-stress.json"),root);
    const data = JSON.stringify(report,null,2)+"\n";
    if (mode === "--write-release") await writeFile(target,data,{flag:"wx"});
    else assert.equal(await readFile(target,"utf8"),data);
    console.log(JSON.stringify({file:target.pathname.split("/").at(-1),sha256:sha(data),peak:report.incrementalPrivateMiB}));
  } else {
    assert.ok(mode === "--write" || mode === "--check");
    const proof = await scaleProof(file, pin);
    for (const [ext, data] of Object.entries(renderScale(proof))) {
      const target = new URL(file.replace(".json", "-scale." + ext), root);
      if (mode === "--write") await writeFile(target, data, { flag: "wx" });
      else assert.equal((await readFile(target)).toString(), data);
    }
    console.log(proof.rows);
  }
}
