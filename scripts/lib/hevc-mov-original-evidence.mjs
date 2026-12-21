// Offline verification of the full original only. Never infer repeatability
// from a single successful job, or rely on the status string alone.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { mkvProtectedCopy } from "./mkv-protected-copy-contract.mjs";
import { replayOriginalVideoJournal } from "./replay-original-video-journal.mjs";

const sha = data => createHash("sha256").update(data).digest("hex");
const url = file => new URL("../../" + file, import.meta.url);
const read = file => readFile(url(file));

export async function verifiedMovNames(report) {
  const raw = await read("evidence/2026-12-20T19-51-49-009Z-hevc-mov-names.json");
  assert.equal(sha(raw), "53336f3786268f630b16bb9e3216a25f565a466eb97516aa37f0b070570785ee");
  const names = JSON.parse(raw);
  const { fullJob: j } = report;
  assert.equal(names.scriptSha256, sha(await read("scripts/check-hevc-mov-track-names.mjs")));
  assert.deepEqual(names.originalBefore, report.originalBefore);
  assert.deepEqual(names.originalAfter, report.originalAfter);
  assert.ok(names.independentlyVerified && j.binding.uniquePhysicalMatch);
  assert.equal(names.physicalFile, j.binding.physicalFile);
  assert.deepEqual(names.physicalIdentity, j.binding.physicalIdentity);
  assert.equal(names.outputSha256, j.validation.sha256);
  assert.ok(Date.parse(names.startedAt) >= j.validationStart && Date.parse(names.startedAt) <= j.validationEnd);
  assert.ok(names.metadataBytesRead > 0 && names.metadataBytesRead <= 65536);
  assert.deepEqual(names.tracks.map(t => t.codec), ["hevc", "aac"]);
  for (const [i, t] of names.tracks.entries()) {
    assert.equal(t.index, i);
    assert.ok(t.probedNameMatches && t.namePayloadMatches && t.kindBoxPresent && t.forcedMatches);
  }
  return names;
}

export function checkMovFidelity(proof) {
  assert.equal(proof.brand, "qt  ");
  checkHevcIsoFidelity(proof);
}

export function checkMp4Fidelity(proof) {
  assert.equal(proof.brand, "iso5");
  checkHevcIsoFidelity(proof);
}

function checkHevcIsoFidelity(proof) {
  const { video: v, audio: a, completeVideo: d, structure, tags } = proof;
  assert.deepEqual(proof.failures, []);
  assert.deepEqual(proof.streams.map(s => s.codec), ["hevc", "aac"]);
  assert.equal(proof.streams[1].language, "hin");
  assert.ok(structure.streamPropertiesMatch && structure.languagePreserved && structure.subtitleDisclosed &&
    structure.artworkDisclosed && structure.durationDeltaSeconds < 0.05);
  assert.ok(tags.title && tags.creationTimeToSecond);
  assert.deepEqual(tags.roles, [0, 1].map(() => ({ original: [1, 1], written: [1, 1] })));
  assert.deepEqual([v.packets, v.comparableDts, v.unavailableSourceDts], [296160, 296158, 2]);
  assert.ok(v.packetBytesIdentical && v.generatedStartupDtsValidated && v.everyOutputIntervalCheckedAgainstAdjacentDts);
  assert.deepEqual([v.maximumPtsDeltaUs, v.maximumDtsDeltaUs, v.maximumIntervalErrorUs], [0, 0, 0]);
  assert.ok(v.maximumDefaultDurationDifferenceUs <= 1000 && Math.abs(v.sourceEndUs - v.outputEndUs) <= 1000);
  assert.ok(a.packetBytesIdentical && a.maximumPtsErrorSeconds <= 0.001 && a.maximumDtsErrorSeconds <= 0.001 &&
    a.maximumDurationErrorSeconds <= 0.001 + 1e-12);
  assert.deepEqual([a.packets, a.initialSkipSamples, a.trailingDiscardSamples], [289221, 5058, 0]);
  assert.equal(proof.timeline.tracks[1].edits[0].mediaTimeTicks, "5058");
  assert.equal(proof.pcm, "SHA256=fb471aa05453872ec23aa688a15c4bc79657826a08edb26b7f42aea311286f43");
  assert.equal(d.status, "passed-complete-independent-video-decode");
  assert.deepEqual([d.decodedFrames, d.duplicateFrames, d.droppedFrames, d.nativeToolUsedForConversion],
    [mkvProtectedCopy.videoPackets, 0, 0, false]);
  assert.ok(!d.decodedFileCreated && Math.abs(d.finalOutputTimeSeconds - 12340) <= 1 / 24);
  assert.ok(proof.passed);
}

export async function verifyOriginalMov(file, pin) {
  const data = await read(file);
  assert.equal(sha(data), pin);
  const r = JSON.parse(data), j = r.fullJob;
  assert.equal(r.status, "passed-single-private-hevc-mov");
  assert.deepEqual(r.originalBefore, { bytes: mkvProtectedCopy.bytes, sha256: mkvProtectedCopy.sha256 });
  assert.deepEqual(r.originalBefore, r.originalAfter);
  assert.equal(r.staged.pin, "978e4897dd09c9cd6b52c133135d56c046168cde2f9425ff9068afc749066c34");
  assert.equal(r.staged.build.run, "50671372852");
  for (const asset of r.served) assert.ok(r.engineRequests.includes("/" + asset.relative));
  assert.deepEqual([r.failures, r.forbiddenRequests, r.conversions], [[], [], 1]);
  assert.ok(j.selection.completeOriginalSelected && !j.selection.sourceCopyCreated);
  assert.ok(r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent && j.outputRemoved);
  assert.equal(j.state, "complete");
  assert.equal(j.metrics.outputBytes, j.validation.completeVideo.exactBrowserOutputBytes);
  checkMovFidelity(j.validation);
  const names = await verifiedMovNames(r);
  const m = j.metrics, p = m.mkvOutputTransfer.pipeline;
  assert.deepEqual([m.peakWasmMemoryBytes, m.sharedArrayBufferBytes, m.activeWorkerCount], [25165824, 4, 1]);
  assert.ok(m.maxReadChunkBytes > 0 && m.maxReadChunkBytes <= 262144 && m.maxWriteChunkBytes > 0 &&
    m.maxWriteChunkBytes <= 1048576 && m.peakQueuedBytes <= 1048576);
  assert.deepEqual([m.pendingOperations, m.queuedBytes, m.peakPendingOperations], [0, 0, 1]);
  assert.ok(p.submitted === p.completed && p.completedBytes >= m.outputBytes && p.readsDuringWrite > 0);
  assert.equal(r.archive.file, file.replace(".json", "-native.ndjson.gz"));
  const replay = await replayOriginalVideoJournal(r, url(r.archive.file));
  assert.ok(replay.count > 0 && !replay.missing && !replay.exceeded);
  assert.equal(j.cleanupAboveIdleMiB, (j.after.privateBytes - r.loaded.privateBytes) / 1048576);
  assert.ok(j.cleanupAboveIdleMiB <= 96);
  return { report: r, names, replay };
}
