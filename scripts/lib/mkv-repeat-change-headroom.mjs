import assert from "node:assert/strict";
import { reconcileNativeBirthRole } from "./native-birth-role.mjs";

const mib = 1048576, limit = 250 * mib;
const birthKey = ({ pid, parentPid, createdAt, creationFileTime }) => `${pid}:${parentPid}:${createdAt}:${creationFileTime}`;

// An offline screening calculation, not a modified acceptance metric. Give a
// renderer-only candidate perfect credit for positive growth of already-running,
// exactly classified renderers, while preserving all other recorded memory.
export function replayRepeatChangeHeadroom({ samples, window, originalBlankBytes, loadedAt, capture, imaginedCutBytes }) {
  assert.ok(samples.length > 0 && samples.length <= 20000);
  assert.ok(Number.isSafeInteger(originalBlankBytes) && originalBlankBytes > 0);
  assert.ok(Number.isSafeInteger(imaginedCutBytes) && imaginedCutBytes >= 0);
  assert.ok(Number.isSafeInteger(window.start) && Number.isSafeInteger(window.end) && window.start <= window.end);
  assert.ok(Date.parse(loadedAt) < window.start);
  function assertProcessSum(row) {
    assert.ok(Number.isSafeInteger(row.privateBytes) && Array.isArray(row.processes) && row.processes.length > 0);
    assert.ok(row.processes.every(p => Number.isSafeInteger(p.privateBytes) && p.privateBytes >= 0));
    assert.equal(new Set(row.processes.map(birthKey)).size, row.processes.length, "duplicate process birth");
    assert.equal(row.processes.reduce((sum, p) => sum + p.privateBytes, 0), row.privateBytes, "Process sum does not match the full-tree sample");
  }
  const endpoints = samples.filter(row => row.timestamp === loadedAt);
  assert.equal(endpoints.length, 1, "Exact loaded-idle endpoint required");
  const [loaded] = endpoints;
  assertProcessSum(loaded);
  const idleRendererBytes = new Map(loaded.processes.filter(p => reconcileNativeBirthRole(p, capture).type === "renderer")
    .map(p => [birthKey(p), p.privateBytes]));
  assert.ok(idleRendererBytes.size, "No birth-proven loaded renderers; cannot infer zero growth");
  let recordedPeak = null, residualPeak = null, unavailableSamples = 0, validSamples = 0, overLimitSamples = 0;
  let residualOverLimitSamples = 0, highestRequiredPermille = 0, uncompensatedSample = false;
  for (const row of samples) {
    const at = Date.parse(row.timestamp);
    assert.ok(Number.isFinite(at));
    if (at < window.start || at > window.end) continue;
    if (row.privateBytes === null) { unavailableSamples++; continue; }
    assertProcessSum(row);
    validSamples++;
    const knownIdleRendererGrowthBytes = row.processes.reduce((sum, p) => sum +
      (idleRendererBytes.has(birthKey(p)) ? Math.max(0, p.privateBytes - idleRendererBytes.get(birthKey(p))) : 0), 0);
    const actualIncrementBytes = row.privateBytes - originalBlankBytes;
    const hypotheticalResidualBytes = actualIncrementBytes - knownIdleRendererGrowthBytes;
    const overage = Math.max(0, actualIncrementBytes - limit);
    if (overage > 0) {
      overLimitSamples++;
      if (knownIdleRendererGrowthBytes === 0) uncompensatedSample = true;
      else highestRequiredPermille = Math.max(highestRequiredPermille, Math.ceil(1000 * overage / knownIdleRendererGrowthBytes));
    }
    if (hypotheticalResidualBytes > limit) residualOverLimitSamples++;
    const point = { sequence: row.sequence, timestamp: row.timestamp, actualIncrementBytes, knownIdleRendererGrowthBytes, hypotheticalResidualBytes };
    if (recordedPeak === null || actualIncrementBytes > recordedPeak.actualIncrementBytes) recordedPeak = point;
    if (residualPeak === null || hypotheticalResidualBytes > residualPeak.hypotheticalResidualBytes) residualPeak = point;
  }
  assert.ok(recordedPeak && residualPeak, "No valid measurements in failed conversion window");
  return { limitBytes: limit, originalBlankBytes, loadedAt, idleRendererCount: idleRendererBytes.size, validSamples,
    unavailableSamples, overLimitSamples, recordedPeak, recordedPeakOverLimitBytes: Math.max(0, recordedPeak.actualIncrementBytes - limit),
    imaginedUniformCut: { bytes: imaginedCutBytes, remainingPeakOverLimitBytes: Math.max(0, recordedPeak.actualIncrementBytes - limit - imaginedCutBytes) },
    hypotheticalIdleRendererOnly: { peak: residualPeak, overLimitSamples: residualOverLimitSamples,
      highestRequiredPermille: uncompensatedSample ? null : highestRequiredPermille } };
}
