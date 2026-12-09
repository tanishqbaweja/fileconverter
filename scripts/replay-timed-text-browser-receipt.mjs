// Replay raw native rows and return a portable compact receipt. Read-only.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { assertTimedTextLaunch, assertTimedTextTerminal } from "./lib/timed-text-browser-control.mjs";
import { assertTimedTextBrowserPinsEqual, TIMED_TEXT_BROWSERS } from "./lib/timed-text-browser-pins.mjs";
import { timedTextCo64Seed } from "./lib/timed-text-browser-fixture.mjs";

const MIB = 1048576;
const sha = contents => createHash("sha256").update(contents).digest("hex");
const directory = path.resolve(import.meta.dirname, "../output/playwright");
assert.equal((await realpath(directory)).toLowerCase(), directory.toLowerCase());
const filenames = process.argv.slice(2);
assert.ok(filenames.length > 0 && filenames.length <= 4 && new Set(filenames).size === filenames.length);
async function read(name, maxBytes) {
  assert.match(name, /^\d{4}-\d{2}-\d{2}T[0-9Z-]+-timed-text(?:-[a-z0-9]+)*\.(json|json\.gz)$/);
  const file = path.join(directory, name), info = await lstat(file);
  assert.ok(info.isFile() && info.size > 0 && info.size <= maxBytes);
  assert.equal(await realpath(file), file);
  return readFile(file);
}

const results = [];
for (const file of filenames) {
  const bytes = await read(file, 4 * MIB);
  assert.ok(file.endsWith(".json"));
  const report = JSON.parse(bytes);
  assert.ok(TIMED_TEXT_BROWSERS.includes(report.browserId));
  assert.equal(report.status, `passed-private-headless-${report.co64 ? "physical-co64-" : ""}${report.container}-control-not-public-qualification`);
  assert.deepEqual(report.failures, []);
  assert.equal(report.headless, true);
  for (const key of ["headedVerified", "browserServicesDisabled", "nativePickerVerified", "externalDestinationVerified", "publicPromotion", "protectedOriginalRead"])
    assert.equal(report[key], false, key);
  assert.equal(report.privateMiBLimit, 250);
  assert.equal(report.cleanupMiBLimit, 96);
  assert.deepEqual(report.forbiddenRequests, []);
  assert.ok(report.requestCount > 0 && report.browserGone && report.scratchRemoved);
  assert.equal(report.serverCleanup.ownedRootAbsent, true);
  assert.ok(report.browserCleanup.status === "owned-observed-pids-absent" || report.birthReconciliation?.allObservedBirthsAbsent);
  if (report.browserCleanup.status === "owned-observed-pids-absent") assert.deepEqual(report.browserCleanup.observations.at(-1).current, []);
  assertTimedTextBrowserPinsEqual(report.browserId, report.browserPin, report.browserPin);
  assert.match(report.productionWorker.sha256, /^[a-f0-9]{64}$/);
  if (report.co64) {
    const recipe = timedTextCo64Seed(report.container), scale = report.fixture.physicalScale;
    assert.equal(scale.loops, recipe.loops);
    assert.equal(scale.videoFrames, recipe.frames * recipe.loops);
    assert.equal(scale.videoCodec, recipe.codec);
    assert.equal(scale.allLateSelectedCuesPhysicallyAboveFourGiB, true);
    assert.equal(scale.lateCueCount, 6144);
    assert.equal(scale.timelineCalibrationCues, 20);
    assert.equal(report.fixture.expected.cues, scale.lateCueCount + scale.timelineCalibrationCues);
    assert.ok(scale.firstCueOffset >= 2 ** 32 && scale.lastCueEnd > scale.firstCueOffset && scale.lastCueEnd <= report.fixture.inputBytes);
    assert.equal(scale.offsetTable.type, "co64");
    assert.equal(scale.offsetTable.selectedTrackId, report.fixture.selectedTrackId);
    assert.ok(scale.offsetTable.lastChunkOffset >= 2 ** 32 && scale.offsetTable.lastChunkOffset < report.fixture.inputBytes);
    assert.ok(scale.offsetTable.offsetTableAt < report.fixture.inputBytes && scale.offsetTable.readBytes <= 512 * 24);
    assert.match(scale.sourceSha256, /^[a-f0-9]{64}$/);
    assert.equal(scale.browserReencodedVideo, false);
    assert.equal(scale.protectedOriginalSelected, false);
  }

  assert.equal(report.rawMemoryFile, file.replace(/\.json$/, "-native-memory.json.gz"));
  const journalBytes = await read(report.rawMemoryFile, 4 * MIB);
  assert.equal(sha(journalBytes), report.rawMemorySha256);
  const journal = JSON.parse(gunzipSync(journalBytes, { maxOutputLength: 32 * MIB }));
  assert.ok(Array.isArray(journal) && journal.length >= 8 && journal.length <= 3600);
  const observedPids = new Set();
  let sequence = 0, timestamp = 0;
  for (const row of journal) {
    assert.ok(Number.isSafeInteger(row.sequence) && row.sequence > sequence);
    sequence = row.sequence;
    const next = Date.parse(row.timestamp);
    assert.ok(next > timestamp);
    timestamp = next;
    if (row.privateBytes === null) {
      assert.equal(row.rssBytes, null);
      assert.equal(row.processes, null);
      assert.ok(row.sampleError);
      continue;
    }
    const pids = new Set();
    let total = 0, rss = 0;
    for (const process of row.processes) {
      assert.ok(Number.isSafeInteger(process.pid) && process.pid > 0 && !pids.has(process.pid));
      assert.ok(Number.isSafeInteger(process.privateBytes) && process.privateBytes >= 0 && Number.isSafeInteger(process.rssBytes) && process.rssBytes >= 0);
      pids.add(process.pid); observedPids.add(process.pid);
      if (process.pid === report.browserBirth.pid) {
        assert.equal(process.parentPid, report.browserBirth.parentPid);
        assert.equal(Date.parse(process.createdAt), Date.parse(report.browserBirth.createdAt));
      }
      total += process.privateBytes; rss += process.rssBytes;
    }
    assert.ok(pids.has(report.browserBirth.pid));
    assert.equal(total, row.privateBytes);
    assert.equal(rss, row.rssBytes);
  }
  assert.deepEqual([...observedPids].sort(), [...report.browserCleanup.observedPids].sort());
  const verifyWindow = (from, to, actual) => {
    assert.ok(report.blank.stable && report.blank.privateBytes > 0 && to > from);
    const window = journal.filter(row => Date.parse(row.timestamp) >= from && Date.parse(row.timestamp) <= to);
    const available = window.filter(row => row.privateBytes !== null);
    assert.ok(available.length > 0);
    const values = available.map(row => row.privateBytes);
    const peak = Math.max(...values), increment = (peak - report.blank.privateBytes) / MIB;
    const timestamps = [from, ...available.map(row => Date.parse(row.timestamp)), to];
    const gap = Math.max(...timestamps.slice(1).map((time, i) => time - timestamps[i]));
    assert.ok(increment <= 250 && gap <= 1000);
    assert.equal(actual.peakPrivateBytes, peak);
    assert.equal(actual.incrementalPrivateMiB, increment);
    assert.equal(actual.validSamples, values.length);
    assert.equal(actual.unavailableSamples, window.length - values.length);
    assert.equal(actual.maxSampleGapMs, gap);
  };
  assert.ok(Date.parse(report.blank.lastTimestamp) <= report.controlWindow.startedAtMs);
  verifyWindow(report.controlWindow.startedAtMs, report.controlWindow.endedAtMs, report.memory);
  const outcomes = ["complete", "complete", "complete", "cancelled", "complete", "error", "complete"];
  assert.equal(report.cases.length, outcomes.length);
  assert.ok(report.fixture.trackIds.includes(report.fixture.selectedTrackId) && report.fixture.trackIds.length > 1);
  assert.notEqual(report.fixture.expected.sha256, report.fixture.decoyOracle.sha256);
  assert.equal(new Set(report.cases.map(row => row.launch.jobId)).size, outcomes.length);
  for (const [index, row] of report.cases.entries()) {
    const kind = outcomes[index], output = report.fixture.expected;
    assertTimedTextLaunch(row.launch, report.fixture, report.fixture.selectedTrackId, kind === "error" ? "write" : null);
    assertTimedTextTerminal({ jobState: row.terminal, selectedProfileId: report.profileId, opfsName: null,
      metrics: row.metrics, error: row.error }, kind, output.bytes, report.profileId);
    if (report.co64) assert.ok(row.metrics.inputBytes <= 4 * MIB);
    if (kind === "complete") {
      assert.deepEqual(row.validated, { bytes: output.bytes, sha256: output.sha256, maximumReadBytes: 65536 });
      assert.equal(row.binding.logicalBytes, output.bytes);
      assert.equal(row.binding.uniquePhysicalMatch, true);
      assert.equal(row.binding.convertedCopyCreated, false);
      assert.equal(row.binding.nativeConversionUsed, false);
      assert.ok(row.binding.maximumBrowserSampleBytes <= 4096 && row.binding.totalBrowserSampleBytes <= 12288);
    } else assert.equal(row.validated, undefined);
    if (kind === "cancelled") assert.ok(row.trigger.armedMetrics.outputBytes >= 65536);
    assert.equal(row.noLogicalFilesAfter, true);
    assert.equal(row.cleanupOverLoadedIdleMiB, (row.cleanup.privateBytes - report.loaded.privateBytes) / MIB);
    assert.ok(row.cleanup.stable && row.cleanupOverLoadedIdleMiB <= 96);
    verifyWindow(row.started, row.terminalAt, row.memory);
  }
  results.push({ browserId: report.browserId, version: report.browserPin.version, protocol: report.browserProtocolVersion,
    browserBinaryPin: report.browserPin, container: report.container, profileId: report.profileId, executedHead: report.head,
    sourcePins: report.sourcePins, productionWorker: report.productionWorker, fixture: report.fixture,
    outputCount: outcomes.filter(kind => kind === "complete").length, outcomes, wholeTreeActiveMiB: report.memory.incrementalPrivateMiB,
    maximumCleanupDriftMiB: Math.max(...report.cases.map(row => row.cleanupOverLoadedIdleMiB)), validActiveSamples: report.memory.validSamples,
    unavailableActiveSamples: report.memory.unavailableSamples, nativeRowsReplayed: journal.length, rootAndObservedPidsAbsent: observedPids.size,
    maxReadBytes: Math.max(...report.cases.map(row => row.metrics.maxReadChunkBytes)), maxWriteBytes: Math.max(...report.cases.map(row => row.metrics.maxWriteChunkBytes)),
    maxPending: Math.max(...report.cases.map(row => row.metrics.peakPendingOperations)), forbiddenRequests: 0, scratchRemoved: true,
    ...(report.co64 ? { cases: report.cases.map(row => ({ scenario: row.scenario, terminal: row.terminal,
      outputBytes: row.metrics.outputBytes, inputReadBytes: row.metrics.inputBytes, elapsedMs: row.metrics.elapsedMs,
      exactOutputSha256: row.validated?.sha256 ?? null, cancelArmedAtBytes: row.trigger?.armedMetrics.outputBytes ?? null,
      peakPrivateMiB: row.memory.incrementalPrivateMiB })) } : {}),
    localReport: `output/playwright/${file}`, localReportSha256: sha(bytes), localNativeJournal: `output/playwright/${report.rawMemoryFile}`,
    localNativeJournalSha256: report.rawMemorySha256 });
}
console.log(JSON.stringify({ scope: "private-headless-timed-text-installed-browser-controls", publicPromotion: false, nativePickerVerified: false,
  headedVerified: false, results }, null, 2));
