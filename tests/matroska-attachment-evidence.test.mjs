import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

async function receipt(file, pin) {
  const bytes = await readFile(new URL("../" + file, import.meta.url));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), pin);
  return JSON.parse(bytes);
}

test("the old and combined header reads preserved the track facts and UI disclosures on the same protected MKV", async () => {
  const benchmark = await receipt("evidence/2026-12-20-matroska-attachment-inspection.json",
    "c48d9f9dceb4655f07b0b2bc54037397d776b0762c1140aee6d5a925026819c3");
  const first = await receipt("evidence/2026-12-20T18-44-43-828Z-mkv-publication-ui.json",
    "1f23ce615a4e9d3bc61f57854a22ef9bf5e17fc9e74ab00f1909f2cbc32b72fc");
  const final = await receipt("evidence/2026-12-20T18-48-06-737Z-mkv-publication-ui.json",
    "1130905eebd583c4b5fe75b5dfb5f5e2d3c00fce33046ee2ded8a06494857b3b");
  for (const [j, b, calls] of [[first, benchmark.beforeCoalescing, 20], [final, benchmark.afterCoalescing, 15]]) {
    assert.deepEqual(j.originalAfter, j.originalBefore);
    assert.deepEqual(j.originalBefore, b.initial);
    assert.equal(j.originalBefore.bytes, 2958573265);
    assert.ok(j.ownedRuntimeRemoved && j.birthCleanup.allObservedBirthsAbsent && !j.browserCleanup.rootKillAttempted);
    assert.ok(j.headless && j.windowsHide && b.trackFactsIdentical && !b.browserSpeedMeasured);
    assert.deepEqual(j.forbiddenRequests, []);
    assert.deepEqual(j.failures, []);
    assert.equal(j.conversions, 0);
    assert.equal(j.publishedRoutes, 403);
    assert.match(j.attachmentPreview, /PNG \(declared\).*25,923 bytes/);
    assert.match(j.mp4AttachmentPlan, /exclude.*PNG.*source file only/is);
    assert.match(j.m4aAttachmentPlan, /exclude.*PNG.*source file only/is);
    assert.match(j.flacAttachmentPlan, /native check.*first valid JPEG or PNG/is);
    assert.deepEqual([b.before.bytes, b.after.bytes, b.after.calls], [65524, 16432, calls]);
    for (const run of [b.before, b.after]) {
      const ordered = run.milliseconds.toSorted((x,y) => x - y);
      assert.equal(ordered.length, 16);
      assert.equal(run.medianMs, (ordered[7] + ordered[8]) / 2);
    }
  }
});
