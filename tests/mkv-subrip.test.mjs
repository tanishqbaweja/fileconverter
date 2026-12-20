import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { extractMkvSubRip, SUBRIP_READ_BYTES, SUBRIP_WRITE_BYTES } from "../workers/mkv-subrip.ts";
import { publicProfilesFor, timedTextPickerProfilesFor } from "../lib/capability-registry.ts";
import { timedTextTrackChoices, requireSubripSelection, MKV_SUBRIP_LIMIT } from "../lib/timed-text-qualification.ts";
import { inspectMediaSource } from "../lib/media-source-inspection.ts";
import { compareSubtitlePackets, savedCues } from "../scripts/lib/check-original-subrip.mjs";

test("all six qualification saves and the public picker use the same independently verified SRT", async () => {
  const { stdout } = await promisify(execFile)(process.execPath, ["scripts/report-mkv-subrip.mjs", "--check"],
    { windowsHide: true, timeout: 30000 });
  const result = JSON.parse(stdout);
  assert.deepEqual([result.jobs, result.saves, result.incrementalPrivateMiB], [8, 6, 164.0390625]);
  const manifest = JSON.parse(await readFile("evidence/public-profile-evidence.json", "utf8"));
  const entry = manifest.profiles.find(p => p.profileId === "mkv-to-srt");
  const digest = bytes => createHash("sha256").update(bytes).digest("hex");
  assert.equal("evidence/" + entry.repeatableEvidence.report, result.stressFile);
  const stress = await readFile(result.stressFile);
  assert.equal(digest(stress), entry.repeatableEvidence.reportSha256);
  const picker = await readFile("evidence/2026-12-20T17-52-09-651Z-mkv-subrip-picker.json");
  assert.equal(digest(picker), "3a1695ffb3c0ef12629c7b12af6669a92919292b4c74880d4049180049b59fb0");
  const r = JSON.parse(picker), j = r.jobs[0];
  assert.equal(r.status, "passed-public-mkv-subrip-adapted-picker");
  assert.deepEqual(r.forbiddenRequests, []);
  assert.deepEqual(r.originalAfter, r.originalBefore);
  assert.ok(r.retriedPicker && j.outputRemoved && r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent);
  assert.equal(j.sha256, JSON.parse(stress).runs[0].sha256);
  assert.ok(j.memory.validSamples > 0 && !j.memory.unavailableSamples && j.memory.incrementalPrivateMiB <= 250);
  assert.ok(j.cleanupAboveIdleMiB <= 96);
});

test("physical cue verification is stricter than line-ending-normalized reader playback", async () => {
  const cues = (eol, view) => savedCues([Buffer.from("1\n00:00:01,000 --> 00:00:02,000\nA" + eol + "B\n"), Buffer.from("\n")], view);
  await assert.rejects(compareSubtitlePackets(cues("\r\n", false), cues("\n", false)), /changed/);
  assert.equal((await compareSubtitlePackets(cues("\r\n", true), cues("\n", true))).count, 1);
});

test("independent validator rejects changed text, time, duration or packet count", async () => {
  const line = "packet|pts_time=1.000000|duration_time=2.000000|size=11|data_hash=SHA256:" + "a".repeat(64);
  async function* packets(...rows) { yield* rows; }
  const proof = await compareSubtitlePackets(packets(line), packets(line));
  assert.equal(proof.count, 1);
  for (const edits of [[], [line, line], [line.replace("1.000", "1.001")],
    [line.replace("2.000", "1.999")], [line.slice(0, -1) + "b"]])
    await assert.rejects(compareSubtitlePackets(packets(line), packets(...edits)));
});

const hex = str => Buffer.from(str, "hex");
function box(id, ...children) {
  const body = Buffer.concat(children);
  const n = body.length;
  const length = n < 127 ? [128 + n] : n < 16383 ? [64 + (n >> 8), n & 255] :
    [32 + (n >> 16), (n >> 8) & 255, n & 255];
  return Buffer.concat([hex(id), Buffer.from(length), body]);
}
const str = (id, text) => box(id, Buffer.from(text));
const field = (id, data) => box(id, hex(data));
const header = box("1a45dfa3", str("4282", "matroska"));
const track = (n, type, codec, ...extra) => box("ae", field("d7", n), field("83", type), str("86", codec), ...extra);
const sub = (...extra) => track("09", "11", "S_TEXT/UTF8", str("22b59c", "eng"), ...extra);
const block = (data = "Hello", head = "89fffe00") => box("a1", hex(head), Buffer.from(data));
const duration = field("9b", "14");
const cue = (...args) => box("a0", duration, block(...args));
function movie(frames = [cue()], tracks = [sub()], scale = "0f4240") {
  return new Blob([header, box("18538067", box("1549a966", field("2ad7b1", scale)),
    box("1654ae6b", track("01", "01", "V_MPEGH/ISO/HEVC"), ...tracks),
    box("1f43b675", field("e7", "03e8"), ...frames))]);
}
function runtime(file) {
  let read = 0, output = "";
  return { track: 9, file, warn() {}, assertActive() {},
    read(bytes) { assert.ok(bytes > 0 && bytes <= SUBRIP_READ_BYTES); read += bytes; },
    async write(data) { assert.ok(data.length <= SUBRIP_WRITE_BYTES); output += new TextDecoder().decode(data); },
    result() { return { read, output }; } };
}

test("explicit on-disk number, other tracks ignored, signed offsets and byte-exact cue text", async () => {
  const text = "<i>こんにちは</i>\r\nHello!";
  const file = movie([cue("not the chosen subtitle", "82000000"), cue(text), cue("Next", "89001200")],
    [track("02", "11", "S_TEXT/UTF8"), sub()]);
  const info = await inspectMediaSource(file, "mkv");
  assert.deepEqual(timedTextTrackChoices(info.streams, true).map(c => c.id), [2, 9]);
  const r = runtime(file);
  const result = await extractMkvSubRip(r);
  assert.equal(result.cues, 2);
  assert.deepEqual(r.result(), { read: file.size,
    output: "1\n00:00:00,998 --> 00:00:01,018\n<i>こんにちは</i>\r\nHello!\n\n2\n00:00:01,018 --> 00:00:01,038\nNext\n\n" });
});

test("simple blocks use track default nanoseconds; time scale and delay affect start", async () => {
  const r = runtime(movie([field("a3","8900008041")], [sub(field("23e383","0f4240"),field("56aa","0f4240"))], "07a120"));
  await extractMkvSubRip(r);
  assert.equal(r.result().output, "1\n00:00:00,499 --> 00:00:00,500\nA\n\n");
});

test("only bounded, verified zero padding may follow the declared Segment", async () => {
  for (const count of [1, 7, 4096]) {
    const r = runtime(new Blob([movie(), new Uint8Array(count)]));
    assert.equal((await extractMkvSubRip(r)).cues, 1);
    assert.equal(r.result().read, r.file.size);
  }
  for (const tail of [new Uint8Array(4097), header, hex("000100"), movie()])
    await assert.rejects(extractMkvSubRip(runtime(new Blob([movie(), tail]))), /Segment/);
});

test("no guessed duration, no transformed, malformed, duplicate, oversized or laced cues", async () => {
  for (const file of [movie([box("a0", block())]), movie([cue("x", "89000002")]),
    movie([cue("x\n\n2")]), movie([cue("x".repeat(16385))]), movie([cue(Buffer.from([255]))]),
    movie([cue()], [sub(), sub()]), movie([cue()], [sub(box("6d80"))]),
    movie([cue()], [track("09","11","S_TEXT/ASS")]), movie([cue()], [sub()], "00"),
    movie([cue("x", "89800000")]), movie([box("a0", duration, duration, block())]),
    movie().slice(0, -1)]) {
    await assert.rejects(extractMkvSubRip(runtime(file)));
  }
});

test("reader releases after cancellation and failed writes across input windows", async () => {
  for (const cancel of [true, false]) {
    const file = movie([box("a3",hex("81000080"),Buffer.alloc(SUBRIP_READ_BYTES + 9)), cue()]);
    const stream = file.stream(), r = runtime(file);
    let stopped = false;
    r.file = { size: file.size, slice: () => ({ stream: () => stream }) };
    r.read = () => { stopped = cancel; };
    r.assertActive = () => { if (stopped) throw new Error("cancelled"); };
    r.write = async () => { throw new Error("rejected"); };
    await assert.rejects(extractMkvSubRip(r), cancel ? /cancelled/ : /rejected/);
    assert.equal(stream.locked, false);
  }
});

test("abort wakes a pending BYOB read even when no source bytes arrive", { timeout: 3000 }, async () => {
  const waiting = Promise.withResolvers(), controller = new AbortController();
  let cancelled = false;
  const stream = new ReadableStream({ type: "bytes", pull() { waiting.resolve(); }, cancel() { cancelled = true; } });
  const r = runtime({ size: 100, slice: () => ({ stream: () => stream }) });
  const result = extractMkvSubRip({ ...r, signal: controller.signal });
  await waiting.promise;
  controller.abort();
  await assert.rejects(result, { name: "AbortError" });
  assert.ok(cancelled && !stream.locked);
});

test("public extraction accepts an explicit track only up to the verified input limit", () => {
  const p = publicProfilesFor("mkv").find(p => p.id === "mkv-to-srt");
  assert.equal(p.public, true);
  assert.equal(p.maxTestedBytes, 2958573265);
  assert.equal(p.maxTestedBytes, MKV_SUBRIP_LIMIT);
  assert.equal(timedTextPickerProfilesFor("mkv").filter(x => x.id === p.id).length, 1);
  assert.equal(requireSubripSelection(3, p.maxTestedBytes, "handle"), 3);
  assert.throws(() => requireSubripSelection(3, p.maxTestedBytes + 1, "handle"));
  assert.throws(() => requireSubripSelection(3, 1024, "staged-handle"));
  for (const id of [0, undefined, 1.1, -1, NaN]) assert.throws(() => requireSubripSelection(id, 1024, "handle"));
  const stream = { matroskaTrackNumber: 9, mediaType: "subtitle", codec: "SubRip subtitle" };
  assert.deepEqual(timedTextTrackChoices([stream, stream], true), []);
  assert.deepEqual(timedTextTrackChoices([stream]), []);
});
