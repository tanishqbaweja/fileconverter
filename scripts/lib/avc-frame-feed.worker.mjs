// Private fixture feed. There is no public raw-YUV profile. The encoder
// accepts the same limited-range I420 layout as the native frame bridge.
import { openSoftwareAvc, softwareAvcConfig } from "../../workers/webcodecs-avc-bridge.mjs";
import { timedAnnexB } from "../../workers/avc-encoder-clock.ts";
import { asynchronousFileStreamDestination, openEmptyFileStream } from "../../workers/random-access-destination.ts";

const width = 1920, height = 804, fps = 24;
const bytes = width * height * 3 / 2, frames = 72, chunk = 262144;
const time = i => Math.round(i * 1000000 / fps);
let started = false;
const controller = new AbortController();
globalThis.onmessage = async ({ data }) => {
  if (data.action === "cancel") { controller.abort(); return; }
  if (started) return;
  started = true;
  const { file, handle, latencyMode, bitrate, requestedProfile = "baseline" } = data;
  const stats = { config: softwareAvcConfig(width, height, fps, bitrate, latencyMode, requestedProfile), frames, clockHeaders: 0,
    inputBytes: 0, outputBytes: 0, maxRead: 0, maxWrite: 0, pending: 0, peakPending: 0,
    peakQueued: 0, readCalls: 0, frameBytes: bytes, encoded: false, closed: false };
  let reader, writer, encoder;
  try {
    if (![2000000, 4000000].includes(bitrate) || !(file instanceof File) ||
        file.size !== bytes * frames || handle?.name !== "within-test-avc.h264")
      throw new Error("Only the exact I420 benchmark is supported");
    const startedAt = performance.now();
    encoder = await openSoftwareAvc({ width, height, fps, bitrate, latencyMode, profile: requestedProfile, signal: controller.signal });
    stats.readyMs = performance.now() - startedAt;
    writer = asynchronousFileStreamDestination(await openEmptyFileStream(handle));
    reader = file.stream().getReader({ mode: "byob" });
    let pixels = new Uint8Array(bytes);
    for (let i = 0; i < frames; i++) {
      for (let at = 0; at < bytes;) {
        controller.signal.throwIfAborted();
        const { value, done } = await reader.read(pixels.subarray(at, Math.min(bytes, at + chunk)));
        if (done || !value?.byteLength || value.byteOffset !== at || value.byteLength > chunk || value.buffer.byteLength !== bytes)
          throw new Error("Unexpected raw frame extent");
        pixels = new Uint8Array(value.buffer);
        at += value.byteLength;
        stats.readCalls++;
        stats.maxRead = Math.max(stats.maxRead, value.byteLength);
        stats.inputBytes += value.byteLength;
      }
      await encoder.encode(pixels, time(i), time(i + 1) - time(i), i % 48 === 0, async raw => {
        const parts = timedAnnexB(raw, width, height, fps, requestedProfile === "high" ? 100 : 66);
        if (parts) stats.clockHeaders++;
        if (!stats.clockHeaders) throw new Error("First AVC packet is missing its sequence header");
        for (const packet of parts ?? [raw]) for (let at = 0; at < packet.length; at += chunk) {
          controller.signal.throwIfAborted();
          const part = packet.subarray(at, at + chunk);
          stats.peakPending = Math.max(stats.peakPending, ++stats.pending);
          stats.maxWrite = Math.max(stats.maxWrite, part.length);
          stats.peakQueued = Math.max(stats.peakQueued, part.length);
          try { await writer.write(part); } finally { stats.pending--; }
          stats.outputBytes += part.length;
        }
      });
    }
    controller.signal.throwIfAborted();
    await writer.close();
    stats.encoded = true;
    stats.elapsedMs = performance.now() - startedAt;
  } catch (e) { stats.error = String(e).slice(0, 400); }
  finally {
    encoder?.close();
    stats.encoder = encoder?.snapshot();
    if (reader) {
      try { await reader.cancel(); } catch { stats.readerReleaseFailed = true; }
      reader.releaseLock();
    }
    if (!stats.encoded && writer) await writer.abort();
    stats.closed = true;
    globalThis.postMessage(stats);
  }
}
