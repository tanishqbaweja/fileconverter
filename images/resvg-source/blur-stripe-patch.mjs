import assert from "node:assert/strict";
import { blurBoundaryPatch } from "./blur-boundary-patch.mjs";
import { sha } from "./source-pins.mjs";

const previous = `    {
        let mut padded = ImageRefMut::new(padded_width, padded_height, &mut expanded);
        let mut backbuf = padded.data.to_vec();
        let mut backbuf = ImageRefMut::new(padded_width, padded_height, &mut backbuf);
        for (box_size_horz, box_size_vert) in boxes_horz.iter().zip(boxes_vert.iter()) {
            let radius_horz = ((box_size_horz - 1) / 2) as usize;
            let radius_vert = ((box_size_vert - 1) / 2) as usize;
            box_blur_impl(radius_horz, radius_vert, &mut backbuf, &mut padded);
        }
    }
`;
const replacement = "    within_blur_passes(&mut expanded, padded_width, padded_height, &boxes_horz, &boxes_vert);\n";
const marker = "fn within_box_blur_padding(boxes: &[i32; STEPS]) -> u32 {";

export const blurStripePatch = Object.freeze({
  sourceFile: blurBoundaryPatch.sourceFile, revision: blurBoundaryPatch.revision,
  baselineSha256: blurBoundaryPatch.patchedSha256,
  workspaceSourceSha256: "90b11c07962c52ce230a3b4e392d090d0c6d3117c82c28990158144e4f66fbd7",
  patchedSha256: "710c85e7f5785a96932c391ff6cbeded2c48ad6b38d7627572f57f4301a32cdd",
  maximumVerticalColumns: 32, maximumWasmBytesUnchanged: blurBoundaryPatch.maximumWasmBytesUnchanged,
  altersKernelWeightsOrRounding: false, browserFidelityProven: false, publicPromotion: false,
});

/** Replace only the extent-corrected temporary layout, without touching the
 * upstream MPL header, guard, halo, pass order, rounding functions or math. */
export function patchPinnedBlurStripes(baseline, workspaceSource) {
  assert.ok(Buffer.isBuffer(baseline) && baseline.length <= 32768);
  assert.ok(Buffer.isBuffer(workspaceSource) && workspaceSource.length <= 8192);
  assert.equal(sha(baseline), blurStripePatch.baselineSha256);
  assert.equal(sha(workspaceSource), blurStripePatch.workspaceSourceSha256);
  const source = baseline.toString(), workspace = workspaceSource.toString().trimEnd() + "\n\n";
  for (const anchor of [previous, marker]) assert.equal(source.split(anchor).length, 2);
  const candidate = source.replace(previous, () => replacement).replace(marker, () => workspace + marker);
  assert.equal(candidate.split(workspace).length, 2);
  assert.equal(candidate.replace(workspace, "").replace(replacement, () => previous), source);
  const bytes = Buffer.from(candidate);
  assert.equal(sha(bytes), blurStripePatch.patchedSha256);
  return { bytes, proof: { ...blurStripePatch, baselineRestoredByReversingOnlyWorkspaceChanges: true,
    existingTwoRasterGuardRetained: true, preservesIndependentAxisOrder: "vertical-then-horizontal-per-pass",
    narrowFallbackRetainsExistingWorkspace: true, browserCandidateBuilt: false } };
}
