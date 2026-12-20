import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { control, replayScale, verifyScaleOutput } from "../scripts/lib/webm-scale-evidence.mjs";

const original = JSON.parse(await readFile(new URL("../" + control[0], import.meta.url)));

test("WebM control replays 79/79 active readings; the original tag failure remains recorded", async () => {
  const result = await replayScale(control);
  assert.equal(result.status, "failed-webm-scale-control");
  assert.equal(result.validationReplayOnly, true);
  assert.equal(result.peakPrivateMiB, 173.59375);
  assert.deepEqual([result.valid, result.missing, result.sourceBytes, result.outputBytes], [79, 0, 265064448, 265063667]);
  assert.equal(result.loadedAboveBlankMiB + result.conversionAboveIdleMiB, result.peakPrivateMiB);
  await assert.rejects(replayScale([control[0], "0".repeat(64)]));
});

test("WebM replay rejects a rename, packet changes, clock shifts, lost languages, PCM changes and extra writes", () => {
  verifyScaleOutput(original);
  for (const change of [
    j => { j.validation.sha256 = original.fixture.reference.sha256; },
    j => { j.validation.kind = "matroska"; },
    j => { j.validation.packets[0].payload = "0".repeat(64); },
    j => { j.validation.packets[1].clock = "0".repeat(64); },
    j => { j.validation.streams[1].tags.language = "und"; },
    j => { j.validation.streams[0].tags = { language: "eng" }; },
    j => { j.validation.streams[1].disposition.default = 0; },
    j => { j.validation.decoded[1] = "other"; },
    j => { j.metrics.peakPendingOperations++; },
    j => { j.metrics.peakQueuedBytes++; },
    j => { j.binding.uniquePhysicalMatch = false; },
  ]) {
    const changed = structuredClone(original);
    change(changed.webm);
    assert.throws(() => verifyScaleOutput(changed));
  }
});
