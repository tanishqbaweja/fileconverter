// Recompute the matched CPU-only Linux writer trial from its bounded native
// time series. Never restore input, browser profile, or any converted file.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { gunzipSync } from "node:zlib";
import { unzipSync } from "fflate";
import { linuxScalePlan, verifyScaleSave } from "./lib/linux-mkv-scale.mjs";
import { medianObservation } from "./lib/linux-mkv-roles.mjs";
import { summarizeProtectedWindow } from "./lib/mkv-protected-repeat-contract.mjs";
import { snapshotRecovery, readSnapshotRecovery, assertSnapshotMetrics, readPipelineMkvRecovery } from "./lib/mkv-current-production-recovery.mjs";
import { loadQualifiedHeaderNativeCache } from "./lib/mkv-header-native-cache.mjs";
import { regionAnalysis, regionTable } from "./lib/linux-renderer-analysis.mjs";

const MiB = 1048576;
const snapshot = process.argv[3] === "--snapshot";
const minimum = process.argv[3] === "--minimum";
const standby = minimum || process.argv[3] === "--standby";
const regions = standby || process.argv[3] === "--regions";
const scheduled = regions || snapshot || process.argv[3] === "--scheduled";
const cooperative = scheduled || process.argv[3] === "--cooperative";
const burst = cooperative || process.argv[3] === "--series";
const repeat = burst || process.argv[3] === "--repeat";
const [run, head, base] = minimum
  ? [50752004570, "4ea1f1a1cfbcf5905ef092451ce59b2f2eefed76", "2026-12-21T07-31-46Z-mkv-minimum-series"]
  : standby
  ? [50726690862, "eae773479cec5e95f5962588f493d192a7a723b6", "2026-12-21T04-14-59Z-mkv-standby-series"]
  : regions
  ? [50724727732, "7ba952462457b881def3ca39df7a7d03d3658bd2", "2026-12-21T03-58-05Z-mkv-renderer-regions"]
  : snapshot
  ? [50722354719, "a05278336edc8777afae870a6bf48194cbb0e4a2", "2026-12-21T03-36-43Z-mkv-snapshot-pair"]
  : scheduled
  ? [50719598149, "8cf4b342e1459c2211b0981f867e8f4b020be321", "2026-12-21T03-13-12Z-mkv-scheduled-series"]
  : cooperative
  ? [50709341518, "5be1fc8bd2b22ea490bafef19d33f770eeb6689a", "2026-12-21T01-43-19Z-mkv-cooperative-series"]
  : burst
  ? [50706273210, "cbc43c71444379aab1d383e587737cbf31bdf6b6", "2026-12-21T01-15-38Z-mkv-transfer-series"]
  : repeat
  ? [50704141178, "d240df3ceefd9c4fe9d66fca5afb64534f04b3bb", "2026-12-21T00-56-33Z-mkv-writer-repeat"]
  : [50703274589, "93fde998bb3879c5e30f1ac728982cc30917a0f5", "2026-12-21T00-48-22Z-mkv-writer-pair"];
const file = suffix => new URL("../evidence/" + base + suffix, import.meta.url);
const sha = b => createHash("sha256").update(b).digest("hex");
const arms = skipped => skipped ? ["control"] : repeat && !snapshot ? ["transfer"] : ["control", "transfer"];
const members = names => names.flatMap(k => [k + ".json", k + "-native.json.gz"]);
const collect = process.argv[2] === "--collect";
assert.ok(process.argv.length === (repeat ? 4 : 3) && (collect || process.argv[2] === "--check"));
async function api(endpoint) {
  assert.ok(collect);
  return (await promisify(execFile)("gh", ["api", "repos/tanishqbaweja/fileconverter/actions/" + endpoint],
    { windowsHide: true, encoding: "buffer", maxBuffer: 34 * MiB, timeout: 90000 })).stdout;
}
async function archive() {
  if (!collect) {
    const meta = JSON.parse(await readFile(file(".json"))).archive;
    const parts = members(arms(snapshot && meta.snapshotStep === "skipped"));
    return { meta, data: Object.fromEntries(await Promise.all(parts.map(async k => [k, await readFile(file("-" + k))]))) };
  }
  const [jobs, list] = await Promise.all(["jobs", "artifacts"].map(async key => JSON.parse(await api("runs/" + run + "/" + key))[key]));
  assert.equal(jobs.length, burst ? 2 : 1);
  if (burst) {
    const blank = jobs.find(j => j.name === "blank-census");
    assert.ok(blank && blank.conclusion === "skipped" && blank.head_sha === head);
  }
  const job = jobs.find(j => j.name === "pilot (near10gb)");
  assert.ok(job);
  assert.equal(job.head_sha, head);
  assert.equal(job.status, "completed");
  assert.equal(job.steps.find(s => s.name === "Remove owned runtime").conclusion, "success");
  const artifact = list.find(a => a.name === "linux-mkv-native-near10gb");
  assert.ok(artifact && !artifact.expired && artifact.workflow_run.head_sha === head);
  const zip = await api("artifacts/" + artifact.id + "/zip");
  assert.equal("sha256:" + sha(zip), artifact.digest);
  assert.equal(zip.length, artifact.size_in_bytes);
  const files = unzipSync(zip, { filter(entry) {
    assert.match(entry.name, /^linux-mkv-(transfer-)?(report\.json|native\.json\.gz)$/);
    assert.ok(entry.originalSize > 0 && entry.originalSize <= (entry.name.endsWith(".gz") ? 16 * MiB : 256 * 1024));
    return true;
  } });
  const data = {}, receipts = {};
  const snapshotStep = job.steps.find(s => s.name === "Compare file-worker snapshots in a fresh Chrome on this runner")?.conclusion;
  if (snapshot) {
    assert.ok(["success","failure","skipped"].includes(snapshotStep));
    assert.equal(job.steps.find(s => s.name === "Run the requested production pipeline").conclusion,
      snapshotStep === "skipped" ? "failure" : "success");
    assert.equal(Object.keys(files).length, snapshotStep === "skipped" ? 2 : 4);
  }
  const parts = members(arms(snapshot && snapshotStep === "skipped"));
  for (const key of parts) {
    const path = "linux-mkv-" + (key.startsWith("transfer") ? "transfer-" : "") +
      (key.endsWith(".gz") ? "native.json.gz" : "report.json");
    data[key] = Buffer.from(files[path]);
    receipts[key] = sha(data[key]);
  }
  return { data, meta: { job: job.id, conclusion: job.conclusion, artifact: artifact.id, sha256: sha(zip), receipts,
    ...(snapshot ? { snapshotStep } : {}) } };
}

const birth = p => p.pid + ":" + p.startTicks;
const map = row => new Map(row.processes.map(p => [birth(p), p]));
const clean = v => v?.privateCleanBytes ?? 0;
const dirty = v => v?.privateDirtyBytes ?? 0;
const total = v => v?.privateBytes ?? 0;

function atStable(samples, window) {
  assert.ok(window.stable && window.minimumElapsedMs >= 8000 && window.sampleCount >= 5);
  assert.ok(window.spreadBytes >= 0 && window.spreadBytes <= window.privateBytes * 0.02);
  return medianObservation(samples, window);
}

function roles(report, samples) {
  const labels = new Map();
  for (const [phase, info] of Object.entries(report.phases)) {
    const proof = info.witness;
    if (!proof) continue;
    const observed = samples[proof.sequence - 1], table = map(observed);
    assert.ok(proof.durationMs >= 0 && proof.durationMs <= 1000);
    assert.equal(proof.roles.length, table.size);
    if (phase !== "terminal") assert.equal(atStable(samples, report[phase]).sequence, proof.sequence);
    for (const p of proof.roles) {
      const id = birth(p);
      assert.ok(table.has(id));
      if (!p.type) continue;
      assert.ok(p.sameBirth);
      assert.match(p.type, /^[\w. -]{1,96}$/);
      if (labels.has(id)) assert.equal(labels.get(id), p.type);
      labels.set(id, p.type);
    }
  }
  if (labels.has(birth(report.birth))) assert.equal(labels.get(birth(report.birth)), "browser");
  return labels;
}

function breakdown(loaded, peak, after, labels) {
  const before = map(loaded), high = map(peak), last = map(after);
  const keys = new Set([...before.keys(), ...high.keys(), ...last.keys()]);
  return [...keys].map(id => {
    const a = before.get(id), b = last.get(id);
    return { id, type: labels.get(id) ?? "unclassified",
      loadedMiB: a ? total(a) / MiB : null, peakSnapshotMiB: high.has(id) ? total(high.get(id)) / MiB : null,
      afterMiB: b ? total(b) / MiB : null, deltaMiB: (total(b) - total(a)) / MiB,
      cleanDeltaMiB: (clean(b) - clean(a)) / MiB, dirtyDeltaMiB: (dirty(b) - dirty(a)) / MiB };
  }).sort((a,b) => b.deltaMiB - a.deltaMiB);
}

const { data, meta } = await archive();
const skipped = snapshot && meta.snapshotStep === "skipped";
const names = arms(skipped), parts = members(names);
if (snapshot) assert.equal(meta.conclusion, meta.snapshotStep === "success" ? "success" : "failure");
const expected = await linuxScalePlan("near10gb");
const rows = [], details = [], timeline = {};
let first;
for (const key of parts) assert.equal(sha(data[key]), meta.receipts[key]);
for (const writer of names) {
  const r = JSON.parse(data[writer + ".json"]);
  const candidate = writer === "transfer";
  assert.equal(r.writer, snapshot ? candidate ? "snapshot" : "snapshot-control" : repeat ? "repeat" : writer);
  assert.deepEqual(r.scale, expected);
  assert.ok(r.syntheticOnly && r.privateResidentOnly && r.privateEngine && !r.windowsAcceptance && !r.release && !r.gpuRequested);
  assert.ok(r.freeBytes >= expected.requiredDiskBytes && r.availablePhysicalKiB >= 2097152);
  assert.equal(r.denied, 0);
  assert.ok(r.serverClosed && r.profileRemoved && r.ownedBrowserClosed && r.ownedScratchRemoved);
  assert.equal(r.sourceSha256, expected.sourceSha256);
  if (first) {
    for (const k of ["version", "served", "validatorHead", "input", "sourceSha256", "selection"])
      assert.deepEqual(r[k], first[k], k);
    assert.notEqual(birth(first.birth), birth(r.birth));
    if (snapshot) {
      assert.deepEqual(r.productionPins, first.productionPins);
      assert.deepEqual(first.scheduledReader, r.scheduledReader);
      assert.ok(first.jobs[0].end < r.jobs[0].start);
    } else assert.ok(first.end < r.start);
  } else first = r;
  const packed = data[writer + "-native.json.gz"];
  assert.equal(r.nativeSha256, sha(packed));
  const samples = JSON.parse(gunzipSync(packed, { maxOutputLength: 96 * MiB }));
  if (scheduled) {
    const benchmark = "evidence/2026-12-21-linux-scheduled-rollups.json";
    const pin = sha(await readFile(new URL("../" + benchmark, import.meta.url)));
    assert.equal(pin, "f4bc003e7b81c9a978431a1b066ffc5d6326bee9b52b40f328102278f218b74a");
    if (regions) {
      assert.deepEqual(r.scheduledReader, { benchmark, pin, periodMs: 100, maxAttempts: 3,
        readerSha256: minimum ? "bcd5b4eac53df343cc1ed6d99fa1159b3c7afb81c353300741879c96fed49a99" : "153bb88db859cc498d1d9317ba9d41898e10d4e244ed644b1796eb5cec4bca0b",
        samplerSha256: minimum ? "323419cd8560cea2446278829bf887bd6833f1403d7b90d93736c2029a4ec3b1" : "ceee220dfa297757e2fa3f4992635b1a2ffdb1777bb45babb316ec8084d74e34" });
      if (minimum) assert.deepEqual(r.faultCensus, { sameStatRecords: true, childCountersIncluded: false, acceptanceMetric: false });
      assert.equal(r.rendererRegions.helperSha256, "2c3ef53f7c664757a3561ced5c5975446d35c75f6e3b2543d7db72ee47104544");
    } else assert.deepEqual(r.scheduledReader, { benchmark, pin, periodMs: 100, maxAttempts: 3,
      readerSha256: "d9b6d0ed620fafc08379e7f097c9b630481551d6b1855d4d906820a20b6f5d1c",
      samplerSha256: "0a81d5565567176161dd98c018374f53e4c6960098421252df8604d1fd85fe23" });
    for (const [i, s] of samples.entries()) {
      assert.ok(s.scheduledReadMs > 0 && Number.isFinite(s.scheduledReadMs));
      assert.equal(s.elapsedMs, Date.parse(s.timestamp));
      assert.ok(!i || s.elapsedMs > samples[i - 1].elapsedMs);
    }
  }
  assert.equal(samples.length, r.samples);
  assert.equal(samples.filter(s => s.sampleError).length, r.missing);
  assert.equal(samples.filter(s => s.failedAttempt).length, r.recoveredReads);
  for (const [i, row] of samples.entries()) {
    assert.equal(row.sequence, i + 1);
    if (row.sampleError) {
      assert.deepEqual([row.privateBytes, row.rssBytes, row.processes], [null, null, null]);
      continue;
    }
    if (row.failedAttempt) {
      const bad = row.failedAttempt;
      assert.match(bad.sampleError, /^(?:second census: Tree changed|owned \d+:\d+: (?:ENOENT|ESRCH))$/);
      assert.deepEqual([bad.privateBytes, bad.rssBytes, bad.processes], [null, null, null]);
      assert.equal(row.totalReadMs, row.elapsedMs + row.nativeElapsedMs - bad.elapsedMs);
      assert.ok(row.totalReadMs >= 0 && row.totalReadMs < 100);
      if (bad.failedRetry) {
        assert.ok(burst && Number.isFinite(row.monotonicMs) && row.monotonicMs >= 0 && row.monotonicMs < 100);
        const second = bad.failedRetry;
        assert.equal(second.sequence, row.sequence);
        assert.match(second.sampleError, /^(?:second census: Tree changed|owned \d+:\d+: (?:ENOENT|ESRCH))$/);
        assert.deepEqual([second.privateBytes, second.rssBytes, second.processes], [null, null, null]);
        assert.ok(second.elapsedMs >= bad.elapsedMs && row.elapsedMs >= second.elapsedMs);
      }
    }
    assert.equal(row.swapBytes, 0);
    assert.equal(map(row).size, row.processes.length);
    assert.ok(map(row).has(birth(r.birth)));
    for (const p of row.processes) assert.equal(p.privateBytes, p.privateCleanBytes + p.privateDirtyBytes + p.privateHugeBytes);
    for (const k of ["privateBytes", "rssBytes"]) assert.equal(row[k], row.processes.reduce((v,p) => v + p[k], 0));
  }
  if (!repeat) {
    analyze(r, samples, writer, candidate);
    continue;
  }
  assert.ok(r.jobs.length > 0 && r.jobs.length <= 3);
  assert.equal(r.reference.hash, "89da822b68ad7d532883ff0a22b2faab291e9ce28395dcf50fb5435c8d8091e7");
  assert.equal(sha(await readFile(new URL("../evidence/2026-12-21T00-48-22Z-mkv-writer-pair.json", import.meta.url))), r.reference.hash);
  const control = snapshot && !candidate;
  assert.equal(r.pilotPassed, control ? !skipped : meta.conclusion === "success");
  if (r.pilotPassed || (burst && !cooperative)) assert.equal(r.jobs.length, control ? 1 : 3);
  if (cooperative) {
    const prior = r.cooperativeShutdown;
    assert.equal(prior.recoveryPath, minimum ? "evidence/2026-12-21T07-27-47-265Z-mkv-transfer-small.json" : standby ? "evidence/2026-12-21T04-12-10-767Z-mkv-transfer-small.json" :
      snapshot ? snapshotRecovery.file : "evidence/2026-12-21T01-40-18-358Z-mkv-transfer-small.json");
    const bytes = await readFile(new URL("../" + prior.recoveryPath, import.meta.url));
    assert.equal(sha(bytes), prior.digest);
    assert.equal(prior.digest, minimum ? "c7567132d63a1496fba6f43b1f9d7d492a3e9296a797a0d7fb55d96633699e3a" : standby ? "5a02d8b1587dedf5c74b5ff91b542b649880934f8ca12739db1db40d2cc9eb62" :
      snapshot ? snapshotRecovery.sha256 : "86192a8052bb871eed9942699bb5299c551bd5948c76c21e40b4dd28df346163");
    if (standby) {
      const small = JSON.parse(bytes);
      const { lifetimeFile, lifetimeHash, pins } = r.standby;
      assert.equal(lifetimeFile, minimum ? "evidence/2026-12-21T07-24-39-246Z-mkv-transfer-lifetime.json" : "evidence/2026-12-21T04-10-07-565Z-mkv-transfer-lifetime.json");
      assert.equal(lifetimeHash, minimum ? "efe2f7d1cd16432b2dbb6cb176a7eb5b50b7deed382941ab96349f48b88a1491" :
        "885f532143ca45a8eaf32819ef64bb3b465f0fda5cdd3d935b890c4c88eed932");
      const life = await readFile(new URL("../" + lifetimeFile, import.meta.url));
      assert.equal(sha(life), lifetimeHash);
      const loaded = JSON.parse(life);
      assert.equal(Object.keys(pins).length, minimum ? 16 : 15);
      if (minimum) {
        assert.ok(pins["workers/mkv-minimum-read.ts"]);
        assert.equal(loaded.arms[0].releaseWorker.sha256, small.arms[0].releaseWorker.sha256);
        assert.deepEqual(loaded.arms[0].fileWorker, small.arms[0].fileWorker);
      }
      for (const k of Object.keys(small.sourcePins).filter(k => /^(workers|lib|app)\//.test(k))) {
        assert.equal(small.sourcePins[k], pins[k], k);
        assert.equal(loaded.sourcePins[k], pins[k], k);
      }
      readPipelineMkvRecovery(bytes, (await loadQualifiedHeaderNativeCache(process.cwd())).proof, small.sourcePins,
        { file: prior.recoveryPath, sha256: prior.digest }, small.arms[0].browser);
      assert.equal(r.phases.loaded.readers, 1);
      const startup = r.workerLifetimes.phases[0];
      assert.equal(startup.phase, "loaded");
      assert.equal(startup.readers.length, 1);
      assert.equal(startup.realms.length, 1);
    }
    if (snapshot) readSnapshotRecovery(bytes, (await loadQualifiedHeaderNativeCache(process.cwd())).proof, r.productionPins);
    assert.equal(prior.sourceSha256, JSON.parse(bytes).sourcePins["workers/conversion.worker.ts"]);
    assert.ok(r.workerLifetimes.passive && r.workerLifetimes.stopped && !r.workerLifetimes.overflow);
  }
  for (const [i, job] of r.jobs.entries()) {
    assert.equal(job.index, i);
    assert.equal(job.pageStart, r.jobs[0].pageStart);
    if (i) assert.ok(Date.parse(r.jobs[i - 1].after.lastTimestamp) < job.start);
    assert.deepEqual(job.loaded, r.loaded);
    assert.deepEqual(job.blank, r.blank);
    const interrupted = !r.pilotPassed && i === r.jobs.length - 1;
    if (standby && job.idleStatus !== undefined) {
      assert.equal(job.idleStatus, "standby");
      const idle = retiredWorkers({ ...r, ...job });
      assert.deepEqual(idle.browser, { active: [], retired: (i+1)*3 });
      assert.deepEqual(idle.playwright, idle.browser);
      assert.deepEqual(idle.liveWorkerIds, []);
      assert.deepEqual(idle.handleIds, []);
    } else if (standby) assert.ok(interrupted);
    if (snapshot) {
      if (candidate) assertSnapshotMetrics(job.metrics);
      else assert.equal(job.metrics.mkvOutputTransfer.snapshot, undefined);
    }
    const name = snapshot ? control ? "transfer" : "snapshot-" + (i + 1) : "save-" + (i + 1);
    analyze({ ...r, ...job, phases: { ...r.phases, ...job.phases }, pilotPassed: !interrupted,
      failures: interrupted ? r.failures : [] }, samples, name, true);
  }
}

function retiredWorkers(r) {
  const { targets, playwright, phases, maximumWorkers } = r.workerLifetimes;
  assert.equal(maximumWorkers, 16);
  const checkpoint = phases.find(s => s.phase === (r.index + 1) + "-cleanup");
  if (!checkpoint) return null;
  assert.ok(checkpoint.startedAt >= r.end && checkpoint.completedAt >= checkpoint.startedAt);
  const counts = rows => {
    assert.ok(rows.length <= maximumWorkers);
    const active = rows.filter(x => x.born <= checkpoint.startedAt && (x.closed === null || x.closed > checkpoint.startedAt));
    const completed = rows.filter(x => x.born <= checkpoint.startedAt && x.closed !== null && x.closed <= checkpoint.startedAt);
    return { active: active.map(w => w.role), retired: completed.length };
  };
  for (const w of checkpoint.realms) {
    assert.ok(!w.available && w.usedJSHeapBytes === null);
    if (w.worker !== null) assert.equal(targets.find(t => t.id === w.worker)?.role, w.role);
  }
  return { browser: counts(targets), playwright: counts(playwright),
    liveWorkerIds: checkpoint.realms.map(w => w.worker), handleIds: checkpoint.readers };
}

// Only link consecutive readings of exactly the same renderer birth.
// A process that disappears, has no role witness or has an unreadable
// neighbour is not a zero. This diagnostic never changes the tree sum.
function rendererChanges(active, labels) {
  let largest = null, highest = null;
  for (const [i, row] of active.entries()) {
    if (!row.processes) continue;
    for (const p of row.processes) {
      const id = birth(p);
      if (labels.get(id) !== "renderer") continue;
      const privateMiB = p.privateBytes / MiB;
      if (!highest || highest.privateMiB < privateMiB)
        highest = { id, sequence: row.sequence, privateMiB };
      const previous = active[i-1]?.processes?.find(q => birth(q) === id);
      if (!previous) continue;
      const deltaMiB = (p.privateBytes - previous.privateBytes) / MiB;
      if (!largest || deltaMiB > largest.deltaMiB) {
        const next = active[i+1]?.processes?.find(q => birth(q) === id);
        largest = { id, sequence: row.sequence, ms: row.elapsedMs - active[i-1].elapsedMs,
          deltaMiB, dirtyDeltaMiB: (p.privateDirtyBytes - previous.privateDirtyBytes) / MiB,
          nextDeltaMiB: next ? (next.privateBytes - p.privateBytes) / MiB : null };
      }
    }
  }
  return { highest, largest };
}

function analyze(r, samples, writer, candidate) {
  assert.ok(r.outputRemoved);
  const blank = atStable(samples, r.blank), loaded = atStable(samples, r.loaded);
  const active = samples.filter(s => s.elapsedMs >= r.start && s.elapsedMs <= r.end);
  const valid = active.filter(s => !s.sampleError);
  assert.ok(valid.length > 0);
  const peak = valid.reduce((a,b) => a.privateBytes >= b.privateBytes ? a : b);
  const peakMiB = (peak.privateBytes - blank.privateBytes) / MiB;
  const after = r.after ? atStable(samples, r.after) : null;
  const labels = roles(r, samples);
  const processes = after ? breakdown(loaded, peak, after, labels) : null;
  const cleanupMiB = after ? (after.privateBytes - loaded.privateBytes) / MiB : null;
  if (after) {
    assert.equal(cleanupMiB, r.cleanupAboveLoadedMiB);
    assert.equal(processes.reduce((n,p) => n + p.deltaMiB, 0), cleanupMiB);
  }
  const m = r.metrics, t = m.mkvOutputTransfer;
  assert.equal(m.activeWorkerCount, candidate ? 2 : 1);
  assert.ok(m.peakWasmMemoryBytes > 0 && m.peakWasmMemoryBytes <= 64 * MiB);
  assert.equal(m.peakPendingOperations, 1);
  assert.equal(m.pendingOperations, 0);
  assert.equal(m.queuedBytes, 0);
  for (const k of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"]) assert.ok(m[k] > 0 && m[k] <= MiB);
  assert.equal(t.strategy, "copy");
  if (candidate) {
    assert.ok(t.slotWorker.stopped && t.slotWorker.slotBytes === MiB);
    assert.equal(t.slotWorker.sent, t.pipeline.submitted);
    assert.equal(t.slotWorker.returned, t.pipeline.completed);
  } else assert.equal(t.slotWorker, undefined);
  if (r.completeByteMatch) {
    verifyScaleSave(expected, r);
    if (minimum) {
      assert.equal(t.minimumReads.maxBytes, 262144);
      assert.deepEqual([t.minimumReads.short, t.minimumReads.allocations], [0, 1]);
      assert.equal(t.minimumReads.bytes, m.mediaReadBytes);
      assert.ok(t.minimumReads.calls > 0 && t.minimumReads.waitMs > 0 && t.minimumReads.waitMs < m.elapsedMs);
      assert.ok(t.packing.callbacks > t.pipeline.submitted);
      assert.equal(t.packing.discardedBytes, 0);
    }
    assert.equal(t.pipeline.completed, t.pipeline.submitted);
    assert.equal(t.pipeline.completedBytes, m.outputBytes);
    assert.equal(t.copiedBytes, m.outputBytes);
  }
  if (r.memory) assert.deepEqual(summarizeProtectedWindow(samples, { start: r.start, end: r.end }, blank.privateBytes), r.memory);
  if (r.pilotPassed || (burst && (!cooperative || (after && cleanupMiB > 96)))) {
    // The third save finished and matched, but failed the separate idle gate.
    // Recheck its entire active window too, not just the two passing jobs.
    assert.ok(r.completeByteMatch && r.memory && after && peakMiB <= 250);
    assert.equal(r.pilotPassed, cleanupMiB <= 96);
    if (r.pilotPassed) assert.deepEqual(r.failures, []);
    else {
      assert.equal(r.failures.length, 1);
      assert.match(r.failures[0], /report\.cleanupAboveLoadedMiB <= 96/);
    }
    assert.equal(active.length, valid.length);
    assert.equal(r.activeSamples, active.length);
    assert.equal(r.activeRetries, active.filter(s => s.failedAttempt).length);
    assert.equal(samples.some(s => s.failedAttempt?.elapsedMs >= r.start &&
      s.failedAttempt.elapsedMs <= r.end && s.elapsedMs > r.end), false);
    assert.equal(r.cleanup.terminalState, "complete");
  } else assert.ok(r.failures.length);
  const costs = scheduled ? active.map(s => s.scheduledReadMs).sort((a,b) => a - b) : [];
  const cost = fraction => costs[Math.ceil(fraction * costs.length) - 1];
  rows.push({ writer, passed: r.pilotPassed, inputBytes: expected.sourceBytes, outputBytes: r.completeByteMatch ? m.outputBytes : null,
    workerMs: r.completeByteMatch ? m.elapsedMs : null, MiBps: r.completeByteMatch ? expected.sourceBytes / MiB * 1000 / m.elapsedMs : null,
    loadedMiB: (loaded.privateBytes - blank.privateBytes) / MiB, peakMiB, activeAboveLoadedMiB: (peak.privateBytes - loaded.privateBytes) / MiB,
    rssPeakMiB: Math.max(...valid.map(s => s.rssBytes)) / MiB, cleanupMiB, active: active.length, missing: active.length - valid.length,
    retries: active.filter(s => s.failedAttempt).length, queue: m.peakQueuedBytes, writes: t.pipeline.completed,
    wasm: m.peakWasmMemoryBytes, shared: m.sharedArrayBufferBytes, workers: m.activeWorkerCount,
    ...(snapshot ? { heapBindings: t.snapshot?.heapBindings ?? 0,
      snapshotCopies: t.snapshot?.acknowledged ?? 0, transferredBuffers: t.snapshot ? 0 : t.slotWorker.sent + t.slotWorker.returned,
      workerSlots: t.snapshot?.slotAllocations ?? 0, peakSequence: peak.sequence } : {}),
    ...(scheduled ? { medianReadMs: cost(.5), p95ReadMs: cost(.95), longestReadMs: cost(1),
      longestStartGapMs: active.length < 2 ? null : Math.max(...active.slice(1).map((s,i) => s.elapsedMs - active[i].elapsedMs)),
      cutShort: !r.completeByteMatch, stableBlankMiB: blank.privateBytes / MiB } : {}),
    ...(burst ? { thirdReads: active.filter(s => s.failedAttempt?.failedRetry).length,
      elapsedWindowMs: r.end - r.start, maxRead: m.maxReadChunkBytes, maxWrite: m.maxWriteChunkBytes,
      pendingPeak: m.peakPendingOperations, outputRemoved: r.outputRemoved } : {}) });
  details.push({ writer, chrome: r.version, root: birth(r.birth), sourceSha256: r.sourceSha256, outputSha256: r.outputSha256 ?? null,
    processes, cleanupVerified: r.ownedScratchRemoved && r.profileRemoved && r.outputRemoved,
    ...(cooperative ? { retirement: retiredWorkers(r) } : {}),
    ...(minimum ? { read: t.minimumReads, writes: t.packing, savedBytes: t.pipeline.completedBytes } : {}),
    ...(regions ? { regions: regionAnalysis(r, active, loaded, labels, peak) } : {}),
    ...(snapshot ? { renderer: rendererChanges(active, labels), state: r.cleanup?.terminalState,
      acknowledgedBytes: t.pipeline.completedBytes } : {}),
    failures: r.failures.map(e => e.split("    at ")[0].trim()) });
  const begin = repeat ? r.start - 500 : loaded.elapsedMs;
  timeline[writer] = samples.filter(s => s.elapsedMs >= begin && s.elapsedMs <= (after?.elapsedMs ?? r.end))
    .map(s => [(s.elapsedMs - r.start) / 1000, s.sampleError ? null : (s.privateBytes - blank.privateBytes) / MiB]);
}
const [controlSave, firstSnapshot] = rows;
const firstPair = snapshot && firstSnapshot?.outputBytes && controlSave.outputBytes === firstSnapshot.outputBytes &&
  details[0].outputSha256 === details[1].outputSha256 ? {
    order: ["transfer", "snapshot-1"], outputSha256: details[0].outputSha256,
    workerMsDelta: firstSnapshot.workerMs - controlSave.workerMs,
    workerTimePercentDelta: 100 * (firstSnapshot.workerMs / controlSave.workerMs - 1),
    peakMiBDelta: firstSnapshot.peakMiB - controlSave.peakMiB,
    cleanupMiBDelta: firstSnapshot.cleanupMiB === null ? null : firstSnapshot.cleanupMiB - controlSave.cleanupMiB,
    bothPassed: controlSave.passed && firstSnapshot.passed,
    generalSpeedClaim: false,
  } : null;
const summary = { head, run, archive: meta, privateOnly: true, windowsAcceptance: false, publicAcceptance: false,
  ...(snapshot ? { firstPair } : {}),
  scope: regions ? "Diagnostic only. Same tab and original baselines. The renderer probe adds measurement work; no speed or release claim." :
    skipped ? "Control failed. No snapshot results; no comparison." :
    snapshot ? "One transfer control, then up to three worker snapshots in a fresh browser on the same CPU runner. Each session retains its own original blank and loaded baseline. One matched first-save timing, not a general speed claim." :
    repeat ? "Transferred slot in one Linux Chrome session, using the same blank and loaded baseline for all saves. Stop at first failure." :
    "Fresh headless Linux Chrome sessions on one runner, control before transfer. A single observation per arm, not a repeat or causal speed finding.",
  rows, details };
const columns = Object.keys(rows[0]);
const csv = [columns.join(","), ...rows.map(r => columns.map(k => r[k]).join(","))].join("\n") + "\n";
const fmt = (value, digits = 2) => typeof value === "number" ? value.toFixed(digits) : "—";
const colors = snapshot ? ["#6c7583", "#056768", "#ad4a12", "#5c4fad"] :
  repeat ? ["#056768", "#ad4a12", "#5c4fad"] : ["#ad4a12", "#056768"];
const title = minimum ? "minimum reads and packed MP4 writes" : standby ? "on-demand converter restart" : regions ? "renderer memory backing" : snapshot ? "transferred buffer vs file-worker snapshot" :
  scheduled ? "cooperative shutdown · scheduled process reads" :
  cooperative ? "cooperative shutdown" : repeat ? "same-session transfer results" : "writer comparison";
const chart = () => {
  const series = Object.values(timeline).flat();
  const width = Math.ceil(Math.max(...series.map(p => p[0]))), min = Math.floor(Math.min(...series.map(p => p[0])));
  const top = Math.max(275, Math.ceil(Math.max(...series.map(p => p[1] ?? 0)) / 25) * 25);
  const floor = Math.min(0, Math.floor(Math.min(...series.map(p => p[1] ?? 0)) / 25) * 25);
  const x = t => fmt(54 + (t - min) * 750 / (width - min));
  const y = n => fmt(16 + (top - n) * 228 / (top - floor));
  const path = name => {
    let cmd = "M", d = "";
    for (const [t,n] of timeline[name]) {
      if (n === null) { cmd = "M"; continue; }
      d += cmd + x(t) + " " + y(n);
      cmd = "L";
    }
    return d;
  };
  return `<svg viewBox="0 0 830 290" role="img" aria-label="Full Linux tree private resident MiB above each blank by second relative to conversion start">
  ${[0,100,200,250].map(n => `<path d="M54 ${y(n)}H804" stroke="${n === 250 ? "#a44024" : "#d7e0e6"}"/><text x="44" y="${y(n)}" text-anchor="end">${n}</text>`).join("")}
  ${Array.from({length: Math.floor(width / 10) + 1}, (_,i) => `<text x="${x(i * 10)}" y="268" text-anchor="middle">${i * 10}s</text>`).join("")}
  <g stroke-width="2" fill="none">${rows.map((row,i) => `<path d="${path(row.writer)}" stroke="${colors[i]}"/>`).join("")}</g></svg>`;
};
const bounds = pair => pair ? pair.min + "–" + pair.max : "unavailable";
const inputTable = () => `<h2>Input, output and renderer observations</h2>
<p>Counts cover work done before a stop as well as successful saves. Input wait can overlap writes.
Fault ranges bracket the largest renderer rise after the first second, not the whole job.
The Linux counters cover that process only and do not measure allocated bytes.</p>
<div class="scroll"><table><tr><th>Job</th><th>Reads</th><th>Read wait s</th><th>AVIO calls</th><th>Writes</th>
<th>Minor faults</th><th>Major faults</th></tr>${details.map((d,i) => {
    const f = d.regions.largestAfterFirstSecond?.faults;
    return `<tr><td>${d.writer}</td><td>${d.read.calls}</td><td>${fmt(d.read.waitMs/1000,3)}</td><td>${d.writes.callbacks}</td><td>${rows[i].writes}</td><td>${bounds(f?.minor)}</td><td>${bounds(f?.major)}</td></tr>`;
  }).join("")}</table></div>`;
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>9.51 GB MKV · ${title}</title>
<style>body{font:16px/1.5 system-ui;color:#193344;margin:4% auto;max-width:970px;padding:0 18px}h1,h2{line-height:1.2}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}th,td{text-align:right;padding:8px;border-bottom:1px solid #ccd7db}td:first-child,th:first-child{text-align:left}a{color:#056768}svg{width:100%;font-size:13px;fill:#415a66}.scroll{overflow:auto}</style>
<h1>9.51 GB MKV → MP4 · ${title}</h1>
<p>Lossless stream copy, not re-encoding. ${summary.scope} Not a public release or Windows private-commit result.</p>
<div class="scroll"><table><tr><th>Writer</th><th>Hash matched B</th><th>Worker s</th><th>MiB/s</th><th>Peak MiB</th><th>Cleanup Δ MiB</th><th>Result</th></tr>
${rows.map(r => `<tr><td><a href="${base}-${snapshot && r.writer === "transfer" ? "control" : repeat ? "transfer" : r.writer}.json">${r.writer}</a></td><td>${r.outputBytes ?? "—"}</td><td>${fmt(r.workerMs && r.workerMs/1000,3)}</td><td>${fmt(r.MiBps)}</td><td>${fmt(r.peakMiB)}</td><td>${fmt(r.cleanupMiB)}</td><td>${r.passed ? "Pass" : "Held"}</td></tr>`).join("")}</table></div>
<p>Active limit: 250 MiB above blank. Cleanup: 96 MiB above loaded idle. Time excludes generation and independent hash validation. The slot is 1 MiB in ${repeat ? "every save" : "both arms"}.</p>
${firstPair ? `<p><strong>First saves only:</strong> snapshot minus transfer: ${fmt(firstPair.workerMsDelta / 1000,3)} s (${fmt(firstPair.workerTimePercentDelta,1)}%), ${fmt(firstPair.peakMiBDelta)} MiB peak, ${fmt(firstPair.cleanupMiBDelta)} MiB after cleanup. The control ran first. A negative value means less time or memory.</p>` : ""}${snapshot ? `<h2>File-worker handoff and renderer growth</h2>
<p>The control sends and returns the output buffer. The candidate binds the existing shared Wasm heap and sends ranges. It resumes FFmpeg after a copy into one worker-owned slot. Only a completed write advances progress. Incomplete files are not counted.</p>
<div class="scroll"><table><tr><th>Writer</th><th>Buffer transfers</th><th>Copy replies</th><th>Disk writes</th><th>Renderer high MiB</th><th>Largest rise MiB</th><th>Over ms</th></tr>
${rows.map((r,i) => {
  const { highest, largest } = details[i].renderer;
  return `<tr><td>${r.writer}</td><td>${r.transferredBuffers}</td><td>${r.snapshotCopies}</td><td>${r.writes}</td><td>${fmt(highest?.privateMiB)}</td><td>${fmt(largest?.deltaMiB)}</td><td>${largest?.ms ?? "—"}</td></tr>`;
}).join("")}</table></div>
<p>Only consecutive valid observations of a birth-matched renderer contribute to the change column. High is absolute renderer memory. The acceptance test includes the whole tree, regardless of process role.</p>` : ""}<h2>Private resident memory above blank (MiB)</h2>
${rows.map((r,i) => `<span style="color:${colors[i]}">● ${r.writer[0].toUpperCase() + r.writer.slice(1)}</span>`).join(" · ")} · Seconds from start through cleanup; missing readings break the line.
${chart()}${scheduled ? `
<h2>Whole-tree sampling cost</h2>
<p>All readings during each save, including work on failed attempts. Target interval 100 ms; at most three complete attempts within that interval for process churn. A missing active reading fails the save. Reader timing is not conversion speed.</p>
<div class="scroll"><table><tr><th>Save</th><th>Valid / total</th><th>Recovered</th><th>Median ms</th><th>p95 ms</th><th>Max ms</th><th>Longest start gap ms</th></tr>
${rows.map(r => `<tr><td>${r.writer}</td><td>${r.active - r.missing} / ${r.active}</td><td>${r.retries}</td><td>${fmt(r.medianReadMs)}</td><td>${fmt(r.p95ReadMs)}</td><td>${fmt(r.longestReadMs)}</td><td>${fmt(r.longestStartGapMs,0)}</td></tr>`).join("")}</table></div>
<p><a href="2026-12-21-linux-scheduled-rollups.json">Matched reader benchmark</a> · ${snapshot ? rows.slice(0,2).map((r,i) => `<a href="${base}-${i ? "transfer" : "control"}-native.json.gz">${i ? "Snapshot" : "Control"} samples</a> (blank ${fmt(r.stableBlankMiB)} MiB)`).join(" · ") : `<a href="${base}-transfer-native.json.gz">All process samples</a>. Baseline ${fmt(rows[0].stableBlankMiB)} MiB private resident`}, taken before loading the site. Correctness requires matching the entire 9,512,261,399-byte MP4 against the hash of the independently validated reference.</p>` : ""}
${minimum ? inputTable() : ""}${regions ? regionTable(details) : ""}${cooperative ? `<h2>Worker retirement at cleanup</h2>
<p>The converter now closes itself after replying. The page still owns termination.
Before closing the browser we compared its dedicated-worker targets with Playwright handles.
${standby ? "A converter runs at loaded idle, then no workers are expected between saves." : "One new idle converter is expected."} This diagnostic did not attach to worker heaps.</p>
<div class="scroll"><table><tr><th>Save</th><th>Closed targets</th><th>Closed handles</th><th>Live targets</th><th>Live handles</th></tr>
${details.map(({ writer, retirement: r }) => `<tr><td>${writer}</td><td>${r?.browser.retired ?? "—"}</td><td>${r?.playwright.retired ?? "—"}</td><td>${r?.liveWorkerIds.length ?? "—"}</td><td>${r?.handleIds.length ?? "—"}</td></tr>`).join("")}</table></div>
` : ""}<h2>Largest process changes after cleanup</h2>
<p>MiB relative to loaded idle. The job's peak includes all processes. A role is shown only after a matching process birth on both sides of a browser query.</p>
<div class="scroll"><table><tr><th>Writer</th><th>Role</th><th>PID:start</th><th>Clean Δ</th><th>Dirty Δ</th><th>Total Δ</th></tr>
${details.map(d => [...(d.processes ?? [])].sort((a,b) => Math.abs(b.deltaMiB)-Math.abs(a.deltaMiB)).slice(0,4)
  .map(p => `<tr><td>${d.writer}</td><td>${p.type}</td><td>${p.id}</td><td>${fmt(p.cleanDeltaMiB)}</td><td>${fmt(p.dirtyDeltaMiB)}</td><td>${fmt(p.deltaMiB)}</td></tr>`).join("")).join("")}</table></div>
<p><a href="${base}.json">Receipts and full breakdown</a> · <a href="${base}.csv">CSV</a> · <a href="https://github.com/tanishqbaweja/fileconverter/actions/runs/${run}">CPU job</a></p>
</html>\n`;

if (collect) for (const key of parts) await writeFile(file("-" + key), data[key], { flag: "wx" });
for (const [suffix, body] of Object.entries({ csv, html, json: JSON.stringify(summary, null, 2) + "\n" })) {
  if (collect) await writeFile(file("." + suffix), body, { flag: "wx" });
  else assert.equal(await readFile(file("." + suffix), "utf8"), body);
}
console.log(JSON.stringify(rows));
