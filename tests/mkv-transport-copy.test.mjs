import assert from "node:assert/strict";
import test from "node:test";
import { verifyTransportCopy } from "../scripts/lib/check-original-mpeg-ts.mjs";
import { replayTransport as replay } from "../scripts/lib/mkv-transport-replay.mjs";
import { readArchivedGitSource } from "./helpers/archived-git-source.mjs";
import { createHash } from "node:crypto";
import { selectTransportEngine } from "../scripts/lib/stage-transport-native.mjs";

test("fully grouped native blocks do not qualify the failed private JSPI arm", async () => {
  const r = await replay("evidence/2026-12-21T05-27-52-815Z-mpeg-ts-native-buffered",
    "6d951b40595ea2c64bbff66d180ff49bef9670a15633a3c0efb72f944ff0f955");
  assert.equal(r.status, "failed-original-mpeg-ts");
  assert.equal(r.conversions, 0);
  const job = r.transport;
  assert.equal(job.cleanup.terminalState, "cancelled");
  assert.deepEqual([job.memory.validSamples, job.memory.unavailableSamples, job.memory.incrementalPrivateMiB],
    [2453, 0, 403.88671875]);
  assert.equal(r.observer.sequence, 3025);
  assert.deepEqual(job.terminalMetrics.transportWrites,
    { capacityBytes: 262144, nativeWrites: 9978, destinationWrites: 9978, acknowledgedBytes: 2615672832 });
  const native = r.privateBuild.native;
  assert.equal(native.arm, "buffered");
  assert.equal(native.proof.wrappers.buffered, "5fb9efd20aaea74910baf719ddd062e97fe8b72738d3e3a9e3411c4d10d3a74b");
  assert.match(r.failures[0], /Chrome process tree exceeded 250 MiB/);
  const source = readArchivedGitSource(native.head, "workers/media-remux.ts", native.parentWorker).toString();
  const selected = selectTransportEngine(source);
  assert.equal(createHash("sha256").update(selected).digest("hex"), native.selectedWorker);
  assert.doesNotMatch(source, /within-ts-native/);
});

test("a rejected write and acknowledged cancellation recover to one verified full transport stream", async () => {
  const r = await replay("evidence/2026-12-21T04-41-58-863Z-mpeg-ts-recovery",
    "fd822ba3eba49397acc6329130a52793f504ef046cd77944573a60154606782e");
  assert.equal(r.status, "passed-original-mpeg-ts-recovery-not-acceptance");
  assert.deepEqual(r.interruptions.map(j => j.fault), ["write", "cancel"]);
  assert.deepEqual([r.transport.memory.validSamples, r.transport.memory.incrementalPrivateMiB], [1103, 182.03515625]);
  assert.deepEqual(r.transport.metrics.transportWrites,
    { capacityBytes: 262144, nativeWrites: 585452, destinationWrites: 12804, acknowledgedBytes: 3133699808 });
});

test("repeats fail closed at the first incomplete census even with all writes drained", async () => {
  const r = await replay("evidence/2026-12-21T04-47-30-509Z-mpeg-ts-repeats",
    "38a52a4e7cd735c718d92c3ab12c824ee93906a0827ccc2023a35e5862b41ff6", 1);
  assert.equal(r.repeats.length, 1);
  assert.equal(r.conversions, 0);
  assert.match(r.failures[0], /Missing active sample/);
  const [job] = r.repeats;
  assert.equal(job.cleanup.terminalState, "cancelled");
  assert.equal(job.terminalMetrics.transportWrites.acknowledgedBytes, 368738688);
  assert.deepEqual([job.terminalMetrics.pendingOperations, job.terminalMetrics.queuedBytes], [0, 0]);
});

test("unbatched MPEG-TS: original failed during conversion, not a completed save", async () => {
  const r = await replay("evidence/2026-12-21T04-34-01-220Z-mpeg-ts-original",
    "c33994647e77bc4056f844b477f4698f451c444d2658513dca61263ce0795959");
  const j = r.transport;
  assert.equal(r.status, "failed-original-mpeg-ts");
  assert.equal(j.cleanup.terminalState, "cancelled");
  assert.equal(j.output, undefined);
  assert.equal(j.metrics.outputBytes, 711034988);
  assert.deepEqual([j.memory.validSamples, j.memory.incrementalPrivateMiB], [1448, 340.34765625]);
});

test("a missing active row rejects the first grouped-write control even below the observed limit", async () => {
  const r = await replay("evidence/2026-12-21T04-39-05-814Z-mpeg-ts-original",
    "824b4d773674fd63d2af1950578c70a5e32ebd06dd2a6ac26a3bdc7e17b4e995", 1);
  assert.equal(r.status, "failed-original-mpeg-ts");
  assert.match(r.failures[0], /Missing active sample/);
  assert.equal(r.transport.cleanup.terminalState, "cancelled");
  assert.equal(r.transport.output, undefined);
  assert.deepEqual(r.transport.metrics.transportWrites,
    { capacityBytes: 262144, nativeWrites: 93986, destinationWrites: 1972, acknowledgedBytes: 480225132 });
});

test("transport payload checks reject stream loss and distinguish priming from bitstream changes", () => {
  const input = {
    streams: [
      { codec_name: "hevc", profile: "Main", width: 1920, height: 804, pix_fmt: "yuv420p", r_frame_rate: "24/1", nb_read_packets: "296160" },
      { codec_name: "aac", profile: "HE-AAC", sample_rate: "48000", channels: 6, channel_layout: "5.1", nb_read_packets: "289221" },
    ],
    format: { format_name: "matroska,webm", size: "2958573265", duration: "12340.096" },
    chapters: [], hevc: "0,v,SHA256=" + "a".repeat(64), aac: "1,a,SHA256=" + "b".repeat(64), skipSamples: 5058,
  };
  const size = 188 * 17000000;
  const output = { ...input, format: { ...input.format, format_name: "mpegts", size: String(size) }, skipSamples: 0 };
  assert.deepEqual(verifyTransportCopy(input, output, size),
    { hevcAndAacPayloadsEqual: true, droppedPrimingMs: 105.375, playbackEquivalenceClaimed: false });
  for (const override of [{ hevc: input.aac }, { aac: input.hevc }, { skipSamples: 5058 },
    { streams: input.streams.slice(0, 1) }, { streams: [input.streams[0], { ...input.streams[1], channels: 2 }] },
    { format: input.format }, { format: { ...output.format, duration: "12339.000" } }])
    assert.throws(() => verifyTransportCopy(input, { ...output, ...override }, size));
});
