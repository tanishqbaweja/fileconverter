import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { summarizeProtectedWindow } from "../scripts/lib/mkv-protected-repeat-contract.mjs";
import { checkMpeg4RateAndQuality } from "../scripts/lib/check-mkv-mpeg4-aac.mjs";

const read = file => readFile(new URL("../" + file, import.meta.url));
const sha = data => createHash("sha256").update(data).digest("hex");
async function replay(file, pin) {
  const bytes = await read(file);
  assert.equal(sha(bytes), pin);
  const r = JSON.parse(bytes);
  assert.equal(r.staged.build.publicAcceptance, false);
  assert.ok(r.blank.stable && r.loaded.stable && r.headless && r.windowsHide);
  assert.deepEqual(r.forbiddenRequests, []);
  assert.ok(r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  for (const item of r.served) {
    assert.equal(item.sha256, r.staged.build.files[item.relative.split("/").at(-1)].sha256);
    assert.ok(item.securityHeadersVerified && r.engineRequests.includes("/" + item.relative));
  }
  const gz = await read(r.archive.file);
  assert.equal(sha(gz), r.archive.sha256);
  const samples = JSON.parse(gunzipSync(gz, { maxOutputLength: 16 * 1048576 }));
  assert.equal(r.jobs.length, 2);
  for (const [i, j] of r.jobs.entries()) {
    const input = r.inputs[i].facts;
    assert.deepEqual(j.memory, summarizeProtectedWindow(samples, { start: j.start, end: j.end }, r.blank.privateBytes));
    assert.equal(j.memory.unavailableSamples, 0);
    assert.equal(j.cleanupAboveIdleMiB, (j.after.privateBytes - r.loaded.privateBytes) / 1048576);
    assert.ok(j.outputRemoved && j.cleanupAboveIdleMiB <= 96);
    assert.equal(j.metrics.peakWasmMemoryBytes, 96 * 1048576);
    assert.ok(j.metrics.peakQueuedBytes <= 262144 && j.metrics.peakPendingOperations === 1);
    const v = j.validation;
    if (!v) continue;
    assert.deepEqual(v.structure.streams.map(s => s.codec_name), ["mpeg4", "aac"]);
    assert.deepEqual(v.pts, { count: Number(input.streams[0].nb_read_packets), maxErrorSeconds: 0 });
    assert.equal(v.aac.packets, Number(input.streams[1].nb_read_packets));
    assert.ok(v.aac.packetBytesIdentical);
    assert.equal(v.aac.initialSkipSamples, input.skipSamples);
    assert.equal("1,a," + v.decodedAudio, input.decoded[1]);
    assert.equal(v.timeline.tracks[1].edits[0].mediaTimeTicks, String(input.skipSamples));
  }
  return r;
}
const baseline = () => replay("evidence/2026-12-20T15-32-21-017Z-mkv-mpeg4-aac.json",
  "0d98a82298482f300791d528101ba08619662f5f89744c378462bf30f874ff93");

test("the unbound first HEVC output has no fidelity proof; later high-quality pilot failed rate control", async () => {
  const failed = await replay("evidence/2026-12-20T15-30-31-400Z-mkv-mpeg4-aac.json",
    "e77b0336ca88a094a26d7b26e1f8611094cff0527776fee561affb9696e8764a");
  assert.match(failed.failures[0], /expectedBytes/);
  assert.equal(failed.jobs[1].validation, undefined);
  const r = await baseline();
  assert.deepEqual(r.inputs, failed.inputs);
  assert.deepEqual(r.staged.build, failed.staged.build);
  assert.deepEqual(r.jobs.map(j => j.validation.structure.streams[0].bit_rate), ["2964907", "9516515"]);
  for (const j of r.jobs) {
    const q = checkMpeg4RateAndQuality(j.validation.structure.streams[0], j.validation.ssim);
    assert.ok(q.ssimAtLeast098 && !q.rateWithin15Percent);
  }
});

test("rate accuracy and picture quality are independent gates", () => {
  assert.equal(checkMpeg4RateAndQuality({ bit_rate: "2000000" }, 0.9799).ssimAtLeast098, false);
  assert.equal(checkMpeg4RateAndQuality({ bit_rate: "2300001" }, 1).rateWithin15Percent, false);
  assert.throws(() => checkMpeg4RateAndQuality({ bit_rate: "N/A" }, 1));
  assert.throws(() => checkMpeg4RateAndQuality({ bit_rate: "2000000" }, NaN));
});
