import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { linuxScalePlan } from "../scripts/lib/linux-mkv-scale.mjs";

test("both Linux scale targets require the pinned pilot plus independently decoded content, not inherited memory acceptance", async () => {
  await assert.rejects(linuxScalePlan("other"));
  const [five, near] = await Promise.all(["5gb", "near10gb"].map(linuxScalePlan));
  assert.deepEqual([five.sourceBytes, five.outputBytes, five.decodedFrames], [5347972392, 5350648699, 259200]);
  assert.deepEqual([near.sourceBytes, near.outputBytes, near.decodedFrames], [9507509956, 9512261399, 460800]);
  assert.equal(five.pilotPin, near.pilotPin);
  for (const p of [five, near]) {
    assert.equal(p.publicAcceptance, false);
    assert.equal(p.repeatsAcceptance, false);
    assert.ok(p.requiredDiskBytes > p.sourceBytes + p.outputBytes);
    assert.notEqual(p.sourceSha256, p.outputSha256);
  }
  const { attempts, pilot } = JSON.parse(await readFile(five.pilot));
  const system = attempts.at(-1);
  assert.ok(system.outputRemoved && !system.pilotPassed);
  assert.deepEqual(system.input.payloads, system.output.payloads);
  assert.equal(system.input.streams[1].nb_read_frames, "564");
  assert.equal(system.output.streams[1].nb_read_frames, "563");
  assert.ok(pilot.syntheticOnly && !pilot.windowsAcceptance && !pilot.release);
  assert.deepEqual(pilot.input.streams, pilot.output.streams);
  assert.deepEqual(pilot.input.payloads, pilot.output.payloads);
  assert.equal(pilot.input.pcm, pilot.output.pcm);
  assert.ok(pilot.audio.packetBytesIdentical && pilot.video.packetBytesIdentical);
  assert.deepEqual([pilot.video.packets, pilot.audio.packets, pilot.audio.initialSkipSamples], [288, 564, 1024]);
  assert.equal(pilot.memory.peak.processes.reduce((sum, p) => sum + p.privateBytes, 0), pilot.memory.peak.privateBytes);
  assert.equal((pilot.memory.peak.privateBytes - pilot.blank.privateBytes) / 1048576, pilot.memory.incrementalPrivateMiB);
});
