import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { readPinnedBoxBlurPreimage, patchPinnedBlurBoundary } from "../images/resvg-source/blur-boundary-patch.mjs";
import { blurStripePatch, patchPinnedBlurStripes } from "../images/resvg-source/blur-stripe-patch.mjs";
import { sha } from "../images/resvg-source/source-pins.mjs";
import { readArchivedGitSource } from "./helpers/archived-git-source.mjs";

test("stripe source changes only the pinned extent-corrected workspace, not arithmetic, halo, cap or MPL header", async () => {
  const original = await readPinnedBoxBlurPreimage();
  const base = patchPinnedBlurBoundary(original, await readFile("images/resvg-source/blur-boundary-entry.rs")).bytes;
  const stripe = await readFile("images/resvg-source/blur-stripe-pass.rs");
  const { bytes, proof } = patchPinnedBlurStripes(base, stripe);
  assert.equal(sha(bytes), blurStripePatch.patchedSha256);
  const before = base.toString(), after = bytes.toString(), suffix = before.slice(before.indexOf("\n#[inline(never)]"));
  assert.ok(after.endsWith(suffix));
  assert.match(after, /^\/\/ This Source Code Form is subject to the terms of the Mozilla Public/);
  assert.match(after, /pixels <= 96 \* 1024 \* 1024 \/ \(2 \* std::mem::size_of::<RGBA8>\(\)\)/);
  assert.match(after, /within_blur_passes\(&mut expanded, padded_width, padded_height, &boxes_horz, &boxes_vert\)/);
  assert.ok(after.indexOf("box_blur_vert(((vert") < after.indexOf("box_blur_horz(((horz"));
  assert.equal(proof.maximumWasmBytesUnchanged, 100663296);
  assert.equal(proof.baselineRestoredByReversingOnlyWorkspaceChanges, true);
  assert.equal(proof.narrowFallbackRetainsExistingWorkspace, true);
  assert.equal(proof.altersKernelWeightsOrRounding, false);
  assert.equal(proof.browserCandidateBuilt, false);
  assert.throws(() => patchPinnedBlurStripes(original, stripe));
  assert.throws(() => patchPinnedBlurStripes(base, Buffer.concat([stripe, Buffer.from("\n")])));
});

test("real compiled stripe evidence binds exact matched settings, workspace, time samples and owned teardown", async () => {
  const bytes = await readFile("evidence/2026-12-10T20-56-45-447Z-svg-blur-stripe-kernel.json"), r = JSON.parse(bytes);
  assert.equal(sha(bytes), "38d87d57587c5ba09c874828b22b7e5651eca9dbbc438a5cce058a712ff15031");
  assert.equal(r.executedHead, "6b895ad8e56936546208af739a8f82af584c2499");
  for (const [file, pin] of Object.entries(r.sourcePins)) readArchivedGitSource(r.executedHead, file, pin);
  assert.equal(r.status, "passed-compiled-stripe-byte-equivalence-not-browser-acceptance");
  assert.equal(r.patch.patchedSha256, blurStripePatch.patchedSha256);
  assert.match(r.compilerVersion, /^rustc 1\.75\.0/);
  assert.equal(r.numericComparisons, 4032);
  assert.deepEqual(r.failures, []);
  assert.equal(r.commands.length, 3);
  assert.ok(r.commands.every(c => c.exitCode === 0 && c.signal === null &&
    ["owned-identity-absent", "launch-exit-observed-before-birth-query-no-process-killed"].includes(c.cleanup.status)));
  assert.match(r.commands[2].log, /5 passed; 0 failed; 0 ignored/);
  const w = r.viewportWorkspace;
  assert.equal(w.baselineBytes - w.candidateBytes, 3168592);
  assert.equal(w.savedBytes, 3168592);
  assert.equal(r.hostBenchmark.samples.length, 12);
  for (const [isCandidate, median] of [[false, 48606], [true, 33727]]) {
    const values = r.hostBenchmark.samples.filter(x => x.candidate === isCandidate).map(x => x.us).sort((a, b) => a - b);
    assert.equal(values.length, 6); assert.equal((values[2] + values[3]) / 2, median);
  }
  assert.equal(r.hostBenchmark.browserMetric, false);
  assert.equal(r.ownedRuntimeRemoved, true);
  for (const flag of ["productionConversionTested", "browserStarted", "browserSpeedGainProven", "publicPromotion"]) assert.equal(r[flag], false);
});
