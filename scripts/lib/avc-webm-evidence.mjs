// Replay only authenticated local reports. No media access or conversion.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { sha, ffPin, vpxPin } from "./avc-webm-build.mjs";
import { releaseManifest } from "./stage-avc-webm.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";

export async function readAvcWebm(file, pin) {
  assert.match(file, /^evidence\/\d{4}-\d\d-\d\dT[\d-]+Z-avc-webm-(?:default|caps|matrix|offline|limit|vp[89]-(?:stress|recovery))\.json$/);
  const data = await readFile(new URL("../../" + file, import.meta.url));
  assert.equal(sha(data), pin, file);
  const r = JSON.parse(data);
  assert.equal(r.archive.file, file.replace(".json", "-native.json.gz"));
  const native = await readFile(new URL("../../" + r.archive.file, import.meta.url));
  assert.equal(sha(native), r.archive.sha256);
  return { report: r, samples: JSON.parse(gunzipSync(native, { maxOutputLength: 32 * 1048576 })) };
}

export function verifyAvcWebmJob(r, samples, index) {
  const source = r.inputs[0], j = r.jobs[index], m = j.metrics, variant = j.variant;
  const large = r.avcWebm === "limit" || /-(?:stress|recovery)$/.test(r.avcWebm);
  assert.ok(r.blank.stable && r.loaded.stable && r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  assert.deepEqual([r.pageErrors, r.forbiddenRequests], [[], []]);
  assert.ok(r.headless && r.windowsHide && !r.wholeGoalComplete && !r.publicEngineReplacement);
  assert.equal(source.sha256, large ? "c6486a12dd936ad67be7336aa3f2304f80cf619aa71d9a08643881397399b283" :
    "a78094eb548bc86a5fe2217ae69aa5af9b21557997983f03a2cd73e62412e479");
  assert.equal(source.clock.fps, 24);
  assert.equal(source.clock.packets, large ? 1560 : 96);
  const bytes = large ? 145801019 : 870299;
  assert.equal(j.selection.selectedFileBytes, bytes);
  assert.equal(j.selection.contentPayloadsSent, 0);
  const build = r.staged.build;
  const mode = Object.hasOwn(build.links, "solo") ? "solo" : variant.quality === "higher" ? "quality" : "fast";
  const released = r.staged.directReleaseAssets === true;
  if (released) {
    assert.equal(r.staged.manifestSha256, releaseManifest);
    assert.equal(sha(JSON.stringify(build, null, 2) + "\n"), releaseManifest);
    assert.deepEqual(build.sources.map(source => source.sha256), [ffPin, vpxPin]);
    assert.equal(r.sourcePins["public/engines/avc-webm/build-manifest.json"], releaseManifest);
    assert.match(j.plan, /constant 24 fps/);
  } else assert.deepEqual([build.ffPin, build.vpxPin, build.publicAcceptance], [ffPin, vpxPin, false]);
  for (const ext of ["mjs", "wasm"]) {
    const name = "within-avc-webm-" + mode + "." + ext;
    const relative = (released ? "engines/avc-webm/" : "engines/remux-qualification/") + name;
    const asset = r.served.find(item => item.relative === relative);
    assert.ok(asset.securityHeadersVerified && r.engineRequests.includes("/" + relative));
    assert.equal(asset.sha256, build.files[name].sha256);
  }
  assert.ok(j.inspectionVerified && j.outputRemoved && j.after.stable);
  const { start, end } = j;
  const memory = summarizeProtectedWindow(samples, { start, end }, r.blank.privateBytes);
  assert.deepEqual(memory, j.memory);
  assert.equal(memory.unavailableSamples, 0);
  assert.equal(j.cleanupAboveIdleMiB, (j.after.privateBytes - r.loaded.privateBytes) / 1048576);
  assert.ok(j.cleanupAboveIdleMiB <= 96);
  assert.deepEqual([m.queuedBytes, m.pendingOperations, m.peakPendingOperations], [0, 0, 1]);
  assert.ok(m.peakWasmMemoryBytes > 0 && m.peakWasmMemoryBytes <= 96 * 1048576);
  assert.equal(m.activeWorkerCount, mode === "solo" ? 2 : mode === "quality" ? 6 : 10);
  if (mode === "solo") {
    assert.ok(m.sharedArrayBufferBytes > 0 && m.sharedArrayBufferBytes < 1048576);
    assert.ok(build.links.solo.includes("-sJSPI=1") && !build.links.solo.includes("-pthread"));
    assert.ok(build.config.includes("--disable-pthreads"));
  }
  for (const key of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"])
    assert.ok(m[key] > 0 && m[key] <= 262144, key);
  const row = { id: j.profileId, state: j.state, mode, cap: variant.cap, bytes, output: m.outputBytes,
    elapsedMs: m.elapsedMs, peakMiB: memory.incrementalPrivateMiB, cleanupMiB: j.cleanupAboveIdleMiB,
    samples: memory.validSamples, wasm: m.peakWasmMemoryBytes, workers: m.activeWorkerCount };
  if (j.state !== "complete") {
    assert.equal(j.state, "error");
    assert.ok(r.failures.length && !j.validation);
    return row;
  }
  const { output, clock, pictures, sha256, decodedSha256 } = j.validation;
  const fps = Math.min(24, variant.cap || 24), seconds = source.clock.packets / 24;
  assert.equal(m.inputBytes, bytes);
  assert.ok(j.binding.uniquePhysicalMatch && !j.binding.convertedCopyCreated && !j.binding.nativeConversionUsed);
  assert.equal(j.binding.logicalBytes, m.outputBytes);
  assert.equal(m.outputBytes, Number(output.size));
  assert.equal(output.codec_name, variant.codec);
  assert.equal(output.width, 640);
  assert.equal(output.height, large ? 266 : 360);
  assert.deepEqual([output.r_frame_rate, output.avg_frame_rate, output.time_base, Number(output.duration)],
    [fps + "/1", fps + "/1", "1/1000", seconds]);
  assert.deepEqual([clock.fps, clock.seconds, clock.count, pictures.frames, Number(output.nb_read_frames)],
    [fps, seconds, fps * seconds, fps * seconds, fps * seconds]);
  assert.ok(clock.keys >= 1 && clock.maximumErrorMs >= 0 && clock.maximumErrorMs <= 0.5);
  assert.ok(pictures.lowest > 0.35 && pictures.first >= pictures.lowest && pictures.first <= 1 &&
    pictures.summary >= pictures.lowest && pictures.summary <= 1);
  assert.match(sha256, /^[a-f0-9]{64}$/);
  assert.match(decodedSha256, /^[a-f0-9]{64}$/);
  assert.notEqual(decodedSha256, source.decodedSha256);
  return { ...row, fps, seconds, frames: clock.count, maxRoundingMs: clock.maximumErrorMs,
    ssim: pictures.summary, minimumSsim: pictures.lowest, sha256 };
}
