import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { describeIoFinalization } from "../scripts/lib/mkv-io-finalization-phases.mjs";
import { reconcileNativeBirthRole } from "../scripts/lib/native-birth-role.mjs";

const read = file => readFileSync(new URL("../" + file, import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const mib = 1048576;

test("normal Brave commit and abort controls replay complete-tree samples and birth-matched browser endpoints", () => {
  const file = "evidence/2026-12-11T06-29-31-284Z-mkv-io-finalization-controls.json";
  const bytes = read(file);
  assert.equal(sha(bytes), "6a8e2df6340e9ff738f90a586900b445d9fb1d9a0b1bc64024fab45d98370473");
  const report = JSON.parse(bytes), [commit, abort] = report.arms;
  assert.equal(report.status, "completed-finalization-controls-not-conversion-acceptance");
  assert.equal(report.executedHead, "82b71972c834d8562bfccf4e17359aa818aacd74");
  assert.equal(report.ownedRemoved, true);
  assert.equal(report.fixture.inputMaterialized, false);
  assert.equal(report.fixture.syntheticNonMedia, true);
  assert.equal(report.fixture.bytes, 256 * mib);
  assert.equal(report.unchangedLimitMiB, 250);
  assert.equal(report.cleanupLimitMiB, 96);
  assert.deepEqual(report.arms.map(a => a.mode), ["commit", "abort"]);
  assert.notDeepEqual(commit.identity, abort.identity);
  assert.deepEqual(commit.physicalOutput, { bytes: report.fixture.bytes, sha256: report.fixture.sha256, independentlyReadAllBytes: true });
  assert.equal(abort.abortedPublishedBytes, 0);
  assert.equal(abort.physicalOutput, undefined);
  const summary = [];
  for (const arm of report.arms) {
    assert.equal(arm.noInputSelected, true);
    assert.equal(arm.io.diskReadBytes, 0);
    assert.equal(arm.io.diskWrittenBytes, report.fixture.bytes);
    assert.equal(arm.io.maxWriteBytes, mib);
    assert.equal(arm.io.writeCalls, 256);
    assert.deepEqual(arm.network, { static: 2, refused: 0 });
    assert.equal(arm.deleted, 1);
    assert.equal(arm.ownedRemoved, true);
    assert.equal(arm.browserCleanup.status, "owned-observed-pids-absent");
    assert.equal(arm.browserCleanup.rootKillAttempted, false);

    const packed = read(arm.archive.file);
    assert.equal(sha(packed), arm.archive.sha256);
    const raw = gunzipSync(packed, { maxOutputLength: 8 * mib });
    assert.equal(sha(raw), arm.archive.rawSha256);
    const rows = JSON.parse(raw);
    assert.equal(rows.length, arm.archive.sampleCount);
    const observed = describeIoFinalization(arm, rows);
    assert.deepEqual(observed, arm.finalizationEvidence);
    assert.equal(observed.unavailableSamples, 0);
    for (const { sequence } of observed.phases) {
      const row = rows.find(r => r.sequence === sequence);
      const root = row.processes.find(p => p.pid === arm.identity.pid);
      assert.equal(reconcileNativeBirthRole(root, arm.observer.birthTypeCapture).type, "browser");
    }
    summary.push([observed.fullWindowPeakMiB, observed.validSamples, arm.cleanupDriftMiB,
      observed.phases[2].browserDeltaFromPreviousMiB, observed.phases[4].browserDeltaFromPreviousMiB]);
  }
  assert.deepEqual(summary, [
    [80.625, 387, -3.28515625, 0.00390625, -0.28515625],
    [67.0546875, 453, 18.91796875, 7.62109375, -0.03515625],
  ]);
});
