import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { readPinnedBoxBlurPreimage, patchPinnedBlurBoundary } from "../images/resvg-source/blur-boundary-patch.mjs";
import { blurStripePatch, patchPinnedBlurStripes } from "../images/resvg-source/blur-stripe-patch.mjs";
import { sha } from "../images/resvg-source/source-pins.mjs";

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
