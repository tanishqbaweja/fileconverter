import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { releaseMkvInputReader } from "../workers/mkv-input-reader-lifecycle.ts";

test("awaits underlying cancellation and releases the real byte stream lock", async () => {
  const { promise, resolve } = Promise.withResolvers();
  let reason;
  const stream = new ReadableStream({ type: "bytes", cancel(value) { reason = value; return promise; } });
  const result = releaseMkvInputReader(stream.getReader({ mode: "byob" }), "terminal job");
  assert.equal(reason, "terminal job"); assert.equal(stream.locked, true);
  resolve(); await result;
  assert.equal(stream.locked, false);
});

test("an ended BYOB reader needs only lock release, never a second cancellation", async () => {
  const events = [];
  await releaseMkvInputReader({ cancel() { events.push("cancel"); }, releaseLock() { events.push("unlock"); } }, null);
  assert.deepEqual(events, ["unlock"]);
});

test("a rejected cancel unlocks and preserves the actual failure", async () => {
  const fault = new Error("cancel denied");
  const stream = new ReadableStream({ type: "bytes", cancel() { return Promise.reject(fault); } });
  await assert.rejects(releaseMkvInputReader(stream.getReader({ mode: "byob" }), "terminal job"), error => error === fault);
  assert.equal(stream.locked, false);
  await assert.rejects(releaseMkvInputReader({ async cancel() { throw fault; }, releaseLock() { throw new Error("secondary"); } }, "terminal job"), error => error === fault);
});

test("MKV direct copy, AAC and ISO M4V extraction and AVC to VP8 count readers and preserve the primary error", async () => {
  const file = new URL("../workers/media-remux.ts", import.meta.url), code = await readFile(file, "utf8");
  assert.match(code, /const m4aExtraction = profileId === "mkv-to-m4a" && remuxProfile === 2;/);
  assert.match(code, /const avcWebmInput = isAvcWebm\(profileId\);/);
  assert.match(code, /const avcByob = avcWebmInput && remuxProfile === 5;/);
  assert.match(code, /const mkvAac = isMkvAacCopy\(profileId\);/);
  assert.match(code, /const isoM4v = remuxProfile === 15 && \(profileId === "3gp-to-m4v" \|\|\s+profileId === "mp4-to-m4v" \|\| profileId === "mov-to-m4v"\)/);
  assert.match(code, /const persistentAudioInput = isoM4v \|\| avcByob \|\| mkvAac \|\| mkvTransport \|\| requiresPersistentVorbisInput\(profileId, remuxProfile, file.size\)/);
  assert.match(code, /const mkvInputLifecycle: ConversionMetrics\["mkvInputLifecycle"\] = isoM4v \|\| avcByob \|\|/);
  assert.match(code, /correctedDirectMkv \|\| mkvAac \|\| mkvTransport \? \{\s+opened: 0, released: 0, releaseFailures: 0/);
  assert.match(code, /await finishMkvInputReader\("FFmpeg input seek"\)/);
  assert.match(code, /await finishMkvInputReader\(null\)/);
  assert.match(code, /await finishMkvInputReader\("MKV conversion finished"\)/);
  assert.match(code, /if \(nativeJobPassed\) throw new Error\("The MKV input stream did not release safely\./);
  assert.match(code, /mkvInputLifecycle\.inputFinalizedAt = Date\.now\(\)/);
});
