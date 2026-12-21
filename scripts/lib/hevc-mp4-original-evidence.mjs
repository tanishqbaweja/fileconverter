// Replay one whole-file trial. Require physical identity as well as the
// complete file digest for the separately collected metadata observations.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { checkHevcSlot } from "./check-hevc-mp4.mjs";
import { requireHevcControl, requirePackedHevcControl } from "./hevc-mp4-control-evidence.mjs";
import { checkMp4Fidelity } from "./hevc-mov-original-evidence.mjs";
import { hevcMp4Build, hevcMp4Query, packedHevcQuery } from "./stage-hevc-mp4.mjs";
import { checkHevcIsoSeries } from "./check-hevc-mov-repeats.mjs";
import { bindProtectedMkvOutputValidationBacking } from "./opfs-output-validation-backing.mjs";
import { mkvProtectedCopy } from "./mkv-protected-copy-contract.mjs";
import { replayOriginalVideoJournal } from "./replay-original-video-journal.mjs";

const url = file => new URL("../../" + file, import.meta.url);
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
async function readPinned(file, pin) {
  const data = await readFile(url(file));
  assert.equal(digest(data), pin);
  return JSON.parse(data);
}

export function checkHevcMp4Names(r, proof) {
  const j = r.fullJob;
  assert.deepEqual(proof.originalBefore, r.originalBefore);
  assert.deepEqual(proof.originalAfter, r.originalAfter);
  assert.ok(Date.parse(proof.startedAt) >= j.validationStart && Date.parse(proof.finishedAt) <= j.validationEnd);
  assert.ok(Date.parse(proof.finishedAt) >= Date.parse(proof.startedAt));
  assert.equal(proof.outputSha256, j.validation.sha256);
  assert.equal(proof.physicalFile, j.binding.physicalFile);
  assert.deepEqual(proof.physicalIdentity, j.binding.physicalIdentity);
  assert.equal(proof.websiteValueInContainerTags, false);
  assert.deepEqual(proof.names, ["hevc","aac"].map((codec,index) => ({ index, codec, titlePreservedAsName: true })));
}

export async function verifyHevcMp4Original(file, pin) {
  const report = await readPinned(file, pin), j = report.fullJob;
  assert.equal(report.status, "passed-single-private-hevc-mp4");
  assert.deepEqual(report.originalBefore, { bytes: mkvProtectedCopy.bytes, sha256: mkvProtectedCopy.sha256 });
  assert.deepEqual(report.originalAfter, report.originalBefore);
  assert.ok(report.headless && report.windowsHide && !report.publicEngineReplacement);
  assert.ok(report.ownedRuntimeRemoved && report.birthCleanup.allObservedBirthsAbsent);
  assert.deepEqual([report.conversions, report.failures, report.forbiddenRequests, report.pageErrors], [1, [], [], []]);
  assert.deepEqual(report.staged.build, (await hevcMp4Build()).build);
  assert.deepEqual(await requireHevcControl(report), report.control);
  assert.deepEqual([...new Set(report.engineRequests)].sort(), report.served.map(a => "/" + a.relative).sort());
  assert.equal(j.profileId, "mkv-to-mp4-hevc");
  assert.ok(j.selection.completeOriginalSelected && !j.selection.sourceCopyCreated);
  assert.ok(j.binding.uniquePhysicalMatch && !j.binding.convertedCopyCreated && !j.binding.nativeConversionUsed);
  assert.equal(j.state, "complete");
  assert.equal(j.metrics.inputBytes, mkvProtectedCopy.bytes);
  checkHevcSlot(j.metrics);
  checkMp4Fidelity(j.validation);
  assert.equal(j.metrics.outputBytes, j.validation.completeVideo.exactBrowserOutputBytes);
  const names = await readPinned("evidence/2026-12-21T13-56-34-413Z-hevc-mp4-names.json",
    "95b9097198c5e1d732301fd4962774f84a799ad552cafb72f4954b35c0b5a56c");
  assert.equal(names.scriptSha256, digest(await readFile(url("scripts/check-hevc-mp4-names.mjs"))));
  checkHevcMp4Names(report, names);
  assert.ok(j.outputRemoved && j.after.stable && j.workerClosedAt >= j.start);
  assert.equal(j.cleanupAboveIdleMiB, (j.after.privateBytes - report.loaded.privateBytes) / 1048576);
  assert.ok(j.cleanupAboveIdleMiB <= 96);
  assert.equal(report.archive.file, file.replace(".json", "-native.ndjson.gz"));
  const replay = await replayOriginalVideoJournal(report, url(report.archive.file));
  assert.ok(replay.count > 0 && !replay.missing && !replay.exceeded);
  return { report, replay, names };
}

export function matchMp4Control(control, report) {
  assert.deepEqual(report.browser, control.browser);
  assert.notEqual(control.browserBirth.createdAt, report.browserBirth.createdAt);
  assert.deepEqual(report.staged.build, control.staged.build);
  assert.deepEqual(report.originalBefore, control.originalBefore);
  assert.deepEqual(report.control, control.control);
  for (const [key, pin] of Object.entries(control.sourcePins)) {
    // Only the CLI mode, offline staging method and replay label support
    // changed. No substitutions in the app, worker, native code or monitor.
    if (["scripts/check-mkv-publication-hold.mjs", "scripts/lib/stage-hevc-mp4.mjs",
      "scripts/lib/replay-original-video-journal.mjs"].includes(key)) continue;
    assert.equal(report.sourcePins[key], pin, key);
  }
  return control.fullJob;
}

export const mp4Original = {
  file: "evidence/2026-12-21T13-52-20-176Z-mkv-hevc-mp4-original.json",
  pin: "4aac3aa69d5753910b146b4b7bab0b02449d08e511996f9ecda1c12f82931baf",
};

// This is a new JS writer, not another run of the old one. Bind it to
// its own dual control, and to the old full decode only by complete-file
// identity. The caller must still verify each finished file's SHA-256.
export async function matchPackedControl(control, report) {
  assert.ok(["repeats","recovery"].includes(report.packedHevc));
  assert.deepEqual(report.browser, control.browser);
  assert.notEqual(report.browserBirth.createdAt, control.browserBirth.createdAt);
  assert.deepEqual(report.staged.build, control.staged.build);
  assert.deepEqual(report.originalBefore, control.originalBefore);
  assert.deepEqual(report.control, await requirePackedHevcControl(report));
  assert.equal(report.control.outputSha256, control.control.outputSha256);
  for (const key of ["scripts/lib/windows-census-monitor.mjs","scripts/lib/chromium-burst-role-witness.mjs",
    "scripts/lib/opfs-output-validation-backing.mjs","scripts/lib/mkv-mp4-timeline-boxes.mjs",
    "scripts/lib/mpeg2-original-gate.mjs","scripts/lib/cancel-browser-conversion-before-cleanup.mjs"])
    assert.equal(report.sourcePins[key], control.sourcePins[key], key);
  return control.fullJob;
}

export async function checkHevcMp4Series(context, recovery) {
  const { file, pin } = mp4Original;
  const { report: control } = await verifyHevcMp4Original(file, pin);
  const packed = Boolean(context.report.packedHevc);
  const prior = packed ? await matchPackedControl(control, context.report) : matchMp4Control(control, context.report);
  return checkHevcIsoSeries(context, recovery, { file, pin, prior, query: packed ? packedHevcQuery : hevcMp4Query,
    name: "test.mp4", profileId: "mkv-to-mp4-hevc", bind: bindProtectedMkvOutputValidationBacking,
    checkSlot: m => checkHevcSlot(m, packed) });
}
