import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { MKV_INPUT_READ_BYTES, MKV_INPUT_STREAM_BYTES, requireCorrectedDirectMkvInputWindow, requireCorrectedDirectMkvQualification } from "../lib/mkv-corrected-direct-qualification.ts";

const built = await build({ entryPoints: [fileURLToPath(new URL("../workers/mkv-windowed-input.ts", import.meta.url))],
  bundle: true, write: false, format: "esm", platform: "browser", logLevel: "silent" });
const { createMkvWindowedInput } = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].contents).toString("base64"));
const counts = () => ({ opened: 0, released: 0, releaseFailures: 0 });

test("private window can only build on corrected localhost handle qualification", () => {
  assert.equal(requireCorrectedDirectMkvInputWindow(undefined, false), false);
  assert.equal(requireCorrectedDirectMkvInputWindow(true, requireCorrectedDirectMkvQualification(true, "127.0.0.1", "mkv-to-mp4", "handle")), true);
  for (const [requested, qualified] of [[true, false], [false, true], ["true", true], [8, true]])
    assert.throws(() => requireCorrectedDirectMkvInputWindow(requested, qualified), /restricted/);
});

test("real BYOB reads resume at the physical boundary, seek past 4 GiB and release each lock", async () => {
  const start = 2 ** 32 + 9, available = MKV_INPUT_STREAM_BYTES + 9;
  const raw = Uint8Array.from({ length: available }, (_, i) => (i * 31 + 8) % 251);
  const bytes = new Blob([raw]);
  const slices = [], streams = [];
  const source = { size: start + available, slice(a, b) {
    assert.ok(a >= start && b - a <= MKV_INPUT_STREAM_BYTES && a < b);
    slices.push([a, b]);
    const blob = bytes.slice(a - start, b - start), stream = blob.stream();
    streams.push(stream);
    return { size: blob.size, stream: () => stream };
  } };
  const metrics = counts(), reader = createMkvWindowedInput(source, () => {}, metrics);
  const buf = new Uint8Array(MKV_INPUT_READ_BYTES);
  let n = start;
  while (n < source.size) {
    const read = await reader.read(n, buf);
    assert.ok(read);
    assert.deepEqual(buf.subarray(0, read), raw.subarray(n - start, n - start + read));
    n += read;
  }
  assert.equal(await reader.read(source.size, buf), 0);
  assert.equal(reader.stats.boundaryReopens, 1);
  await reader.read(start + 6, buf);
  assert.equal(reader.stats.seekReopens, 1);
  assert.deepEqual(slices.slice(0, 2), [[start, start + MKV_INPUT_STREAM_BYTES], [start + MKV_INPUT_STREAM_BYTES, source.size]]);
  assert.equal(reader.stats.maximumBlobSpanBytes, MKV_INPUT_STREAM_BYTES);
  assert.ok(reader.stats.maximumReadBytes <= MKV_INPUT_READ_BYTES);
  await reader.close(); await reader.close();
  assert.deepEqual(metrics, { opened: 3, released: 3, releaseFailures: 0 });
  assert.ok(streams.every(s => !s.locked));
  await assert.rejects(reader.read(start, buf), /active read/);
});

test("a pending cancellation cannot launch overlapping work or strand the acquired reader", async () => {
  let resolve, returned;
  const gate = new Promise(done => { resolve = done; });
  let isCancelled = false, releases = 0;
  const source = { size: MKV_INPUT_READ_BYTES, slice(a, b) { assert.equal(a, 0);
    return { size: b - a, stream: () => ({ getReader: () => ({
      read(view) { returned = view; return gate; },
      async cancel() { assert.ok(isCancelled); },
      releaseLock() { releases++; },
    }) }) };
  } };
  const metrics = counts(), reader = createMkvWindowedInput(source, () => {
    if (isCancelled) throw new DOMException("cancelled", "AbortError");
  }, metrics);
  await assert.rejects(reader.read(-1, new Uint8Array(1)), /Invalid/);
  await assert.rejects(reader.read(0, new Uint8Array(MKV_INPUT_READ_BYTES + 1)), /Invalid/);
  const pending = reader.read(0, new Uint8Array(8));
  await assert.rejects(reader.read(0, new Uint8Array(1)), /active read/);
  await assert.rejects(reader.close(), /active windowed/);
  isCancelled = true; resolve({ done: false, value: returned });
  await assert.rejects(pending, { name: "AbortError" });
  await reader.close();
  assert.equal(releases, 1);
  assert.deepEqual(metrics, { opened: 1, released: 1, releaseFailures: 0 });
});
