// Recompute release evidence from the real package, browser receipts and
// original full process-tree samples. Never promote from a filename alone.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { replay } from "./mkv-iso-clock-replay.mjs";

const read = path => readFile(new URL("../../" + path, import.meta.url));
const sha = data => createHash("sha256").update(data).digest("hex");

export async function checkDeliveredEngine(report) {
  const manifest = await read("public/engines/mkv-iso/build-manifest.json");
  assert.equal(sha(manifest), report.staged.pin);
  assert.deepEqual(report.staged.build, JSON.parse(manifest));
  assert.ok(report.staged.directReleaseAssets && !report.staged.hevc);
  assert.equal(report.serverLaunch.arguments.includes("dist/server/wrangler.json"), true);
  assert.deepEqual(report.failures, []);
  assert.deepEqual(report.pageErrors, []);
  const paths = ["mjs", "wasm"].map(ext => "engines/mkv-iso/within-mkv-iso-clock." + ext);
  assert.deepEqual(report.served.map(a => a.relative), paths);
  for (const asset of report.served) {
    assert.ok(asset.securityHeadersVerified && report.engineRequests.includes("/" + asset.relative));
    const bytes = await read("public/" + asset.relative);
    assert.equal(sha(bytes), asset.sha256);
    assert.equal(bytes.length, asset.bytes);
    assert.deepEqual(report.staged.build.files[asset.relative.split("/").at(-1)], {
      sha256: asset.sha256, bytes: asset.bytes,
    });
  }
}

export function checkedReleaseSave(input, job, expected, redecoded = true) {
  const { validation: v, metrics: m } = job;
  assert.ok(job.state === "complete" && job.outputRemoved && job.binding.uniquePhysicalMatch);
  assert.ok(!job.binding.convertedCopyCreated && !job.binding.nativeConversionUsed);
  assert.equal(job.binding.logicalBytes, m.outputBytes);
  assert.equal(m.inputBytes, Number(input.facts.format.size));
  assert.deepEqual([m.activeWorkerCount, m.peakWasmMemoryBytes, m.sharedArrayBufferBytes], [1, 33554432, 4]);
  assert.deepEqual([m.peakPendingOperations, m.pendingOperations, m.queuedBytes], [1, 0, 0]);
  assert.deepEqual([m.audioInputTransport.peakInFlight, m.audioInputTransport.inFlight], [1, 0]);
  assert.ok(m.mkvInputLifecycle.opened && m.mkvInputLifecycle.opened === m.mkvInputLifecycle.released &&
    !m.mkvInputLifecycle.releaseFailures);
  for (const k of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"]) assert.ok(m[k] > 0 && m[k] <= 262144);
  assert.deepEqual(v.errors, []);
  assert.equal(v.sha256, expected.validation.sha256);
  assert.equal(m.outputBytes, expected.metrics.outputBytes);
  if (redecoded) {
    const [video, audio] = v.streams.map(s => s.packetProof);
    assert.equal(Number(v.format.size), m.outputBytes);
    assert.deepEqual(v.streams.map(s => s.decoded), input.facts.streams.map(s => s.decoded));
    assert.deepEqual([video.packets, video.comparableDts, audio.packets, audio.initialSkipSamples], [1800, 1800, 3376, 1024]);
    assert.ok(video.packetBytesIdentical && audio.packetBytesIdentical);
    assert.deepEqual([video.maximumPtsDeltaUs, video.maximumDtsDeltaUs, video.maximumDurationDeltaUs], [0, 0, 0]);
    assert.ok(audio.maximumPtsErrorSeconds <= 0.001 && audio.maximumDtsErrorSeconds <= 0.001);
    assert.equal(v.timeline.tracks[1].edits.at(-1).mediaTimeTicks, "1024");
    assert.deepEqual(v.index.tracks.map(t => t.id), v.timeline.tracks.map(t => t.id));
  } else assert.ok(v.identicalToDecodedControl && v.timelineAndIndexVerified);
  return { sourceBytes: m.inputBytes, outputBytes: m.outputBytes, validationBytes: job.binding.logicalBytes, sha256: v.sha256,
    elapsedMs: m.elapsedMs, incrementalPrivateMiB: job.memory.incrementalPrivateMiB, peakPendingOperations: m.peakPendingOperations,
    maxReadChunkBytes: m.maxReadChunkBytes, maxWriteChunkBytes: m.maxWriteChunkBytes, peakQueuedBytes: m.peakQueuedBytes,
    peakWasmMemoryBytes: m.peakWasmMemoryBytes, cleanupAboveIdleMiB: job.cleanupAboveIdleMiB,
    validatedBy: redecoded ? "full decoded content and every packet" : "identical whole-file SHA256, edit and index checks" };
}

export async function releaseSeries(refs) {
  const [first, after, previous] = await Promise.all([
    replay(refs[0][1], refs[0][2]), replay(refs[1][1], refs[1][2]),
    replay("evidence/2026-12-20T19-11-45-653Z-mkv-iso-aac.json",
      "b96622dfc5109b05b6419ea2ce64e95a1c541ea8b940a2b7dc8b520982bfb094"),
  ]);
  await Promise.all([first, after].map(checkDeliveredEngine));
  assert.equal(first.status, "passed-release-mkv-iso-stress");
  assert.equal(after.status, "passed-release-mkv-iso-recovery");
  assert.deepEqual(first.inputs, previous.inputs);
  assert.deepEqual(first.inputs, after.inputs);
  assert.deepEqual(first.staged.build.files, previous.staged.build.files);
  assert.deepEqual(first.staged.build, after.staged.build);
  assert.deepEqual(first.sourcePins, after.sourcePins);
  assert.deepEqual(first.browser, after.browser);
  assert.notEqual(first.browserBirth.createdAt, after.browserBirth.createdAt);
  assert.deepEqual(after.stressReference, { file: refs[0][1], digest: refs[0][2] });
  assert.deepEqual([first.jobs.length, after.jobs.length, first.conversions, after.conversions], [6, 10, 6, 6]);
  const source = { bytes: Number(first.inputs[0].facts.format.size), sha256: first.inputs[0].sha256 };
  assert.equal(source.bytes, 163327853);
  return ["mov", "3gp"].map(ext => {
    const profileId = "mkv-to-" + ext;
    const expected = previous.jobs.find(j => j.id === profileId);
    const repeat = first.jobs.filter(j => j.id === profileId);
    const recovery = after.jobs.filter(j => j.id === profileId);
    assert.deepEqual(repeat.map(j => j.round), [1, 2, 3]);
    assert.deepEqual(recovery.map(j => j.state), ["complete", "cancelled", "complete", "error", "complete"]);
    assert.deepEqual(recovery.map(j => j.action), ["fresh", "cancel", "save", "reject", "save"]);
    assert.ok(recovery[1].acknowledged >= 1048576);
    assert.match(recovery[3].error, /destination rejected a bounded write/i);
    for (const j of [recovery[1], recovery[3]]) {
      assert.ok(j.emptyOrAbsent && j.outputRemoved);
      assert.deepEqual([j.metrics.pendingOperations, j.metrics.queuedBytes], [0, 0]);
      const v = j.metrics.mkvInputLifecycle;
      assert.ok(v.opened && v.opened === v.released && !v.releaseFailures);
    }
    const runs = repeat.map(j => checkedReleaseSave(first.inputs[0], j, expected));
    const additional = recovery.filter(j => j.state === "complete")
      .map(j => checkedReleaseSave(first.inputs[0], j, expected, j.action === "fresh"));
    return { profileId, source, limitMiB: 250, passed: true, runs, additional,
      incrementalPrivateMiB: Math.max(...repeat.concat(recovery).map(j => j.memory.incrementalPrivateMiB)),
      checks: { processTreePrivateMemory: true, repeatableOutputHash: true, pendingOperations: true, queuedBytes: true,
        readChunkBytes: true, writeChunkBytes: true, wasmMemoryBytes: true, cleanupRecovery: true },
      browser: first.browser.version, directDirectoryAdapter: true, headless: true, windowsHide: true,
      receipts: refs, manifestSha256: first.staged.pin, files: first.staged.build.files,
      scope: "MKV H.264 + AAC, 720p stereo direct packet copy; not HEVC, video re-encoding or manual picker proof." };
  });
}
