// Private single-frame AVC encoder. The consumer must finish with each
// borrowed packet before another input frame can be submitted.
export const AVC_MAX_PACKET = 1024 * 1024;
export const AVC_SDR = Object.freeze({ primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false });

export function softwareAvcConfig(width, height, fps, bitrate, latencyMode = "realtime", profile = "baseline") {
  if (profile !== "baseline" && profile !== "high") throw new RangeError("Unknown AVC profile");
  if (!["realtime", "quality"].includes(latencyMode)) throw new RangeError("Unknown AVC latency mode");
  if (![width, height, fps, bitrate].every(Number.isSafeInteger) ||
      width < 16 || width > 1920 || width % 2 || height < 16 || height > 1080 || height % 2 ||
      fps < 1 || fps > 30 || bitrate < 100000 || bitrate > 10000000)
    throw new RangeError("AVC requires even 16–1920 × 16–1080 dimensions, 1–30 fps and 0.1–10 Mb/s");
  return { codec: profile === "high" ? "avc1.640028" : "avc1.420028", width, height, framerate: fps, bitrate,
    hardwareAcceleration: "prefer-software", latencyMode, bitrateMode: "variable",
    avc: { format: "annexb" } };
}

export function verifyAvcSupport(request, response) {
  if (!response?.supported) throw new DOMException("Requested software AVC configuration unavailable", "NotSupportedError");
  for (const [key, value] of Object.entries(request)) {
    if (key === "avc" ? response.config?.avc?.format !== value.format : response.config?.[key] !== value)
      throw new Error("AVC configuration changed: " + key);
  }
}

export async function openSoftwareAvc({ width, height, fps, bitrate, signal, latencyMode, profile,
  Encoder = globalThis.VideoEncoder, Frame = globalThis.VideoFrame }) {
  const config = softwareAvcConfig(width, height, fps, bitrate, latencyMode, profile);
  signal?.throwIfAborted();
  if (!Encoder?.isConfigSupported || !Frame) throw new DOMException("Missing WebCodecs", "NotSupportedError");
  verifyAvcSupport(config, await Encoder.isConfigSupported(config));
  signal?.throwIfAborted();
  const packet = new Uint8Array(AVC_MAX_PACKET);
  let fault, waiting, busy = false, closed = false, last = -1;
  const stats = { accepted: 0, closedFrames: 0, packets: 0, keyframes: 0, peakPacketBytes: 0, peakQueue: 0 };
  const stop = error => {
    fault ??= error;
    signal?.removeEventListener("abort", cancel);
    if (closed) return;
    closed = true;
    if (encoder.state !== "closed") encoder.close();
  };
  const cancel = () => stop(signal.reason);
  const check = () => {
    if (fault) throw fault;
    if (closed) throw new Error("AVC encoder closed");
  };
  const encoder = new Encoder({
    error: stop,
    output(chunk, info) {
      if (closed) return;
      if (!waiting || waiting.bytes !== 0 || chunk.timestamp !== waiting.timestamp ||
          !["key", "delta"].includes(chunk.type) || (waiting.key && chunk.type !== "key") ||
          !Number.isInteger(chunk.byteLength) || chunk.byteLength < 5 || chunk.byteLength > packet.length ||
          info?.decoderConfig?.description?.byteLength)
        return stop(new Error("Unexpected AVC output, order, packet size or format"));
      try {
        chunk.copyTo(packet.subarray(0, chunk.byteLength));
        if (packet[0] || packet[1] || (packet[2] !== 1 && (packet[2] || packet[3] !== 1)))
          throw new Error("Missing Annex B start code");
        waiting.bytes = chunk.byteLength;
        waiting.isKey = chunk.type === "key";
        stats.peakPacketBytes = Math.max(stats.peakPacketBytes, chunk.byteLength);
      } catch (error) { stop(error); }
    },
  });
  signal?.addEventListener("abort", cancel, { once: true });
  try { encoder.configure(config); check(); }
  catch (error) { stop(error); throw error; }
  return {
    snapshot: () => ({ ...stats, closed, busy, pending: Boolean(waiting) }),
    async encode(pixels, timestamp, duration, key, consume) {
      check();
      if (busy) throw new Error("AVC accepts one frame at a time");
      if (!(pixels instanceof Uint8Array) || pixels.byteLength !== width * height * 3 / 2 ||
          !Number.isSafeInteger(timestamp) || timestamp <= last ||
          timestamp !== Math.round(stats.accepted * 1000000 / fps) ||
          timestamp + duration !== Math.round((stats.accepted + 1) * 1000000 / fps) || !Number.isSafeInteger(duration) ||
          duration <= 0 || !Number.isSafeInteger(timestamp + duration) || typeof key !== "boolean" ||
          (!stats.accepted && !key) || typeof consume !== "function") throw new RangeError("Invalid AVC input");
      busy = true;
      try {
        waiting = { timestamp, key, bytes: 0 };
        const frame = new Frame(pixels, { format: "I420", codedWidth: width, codedHeight: height,
          timestamp, duration, colorSpace: AVC_SDR });
        try {
          encoder.encode(frame, { keyFrame: key });
          stats.accepted++;
        } finally { frame.close(); stats.closedFrames++; }
        stats.peakQueue = Math.max(stats.peakQueue, encoder.encodeQueueSize);
        if (stats.peakQueue > 1) throw new Error("AVC input queue overflow");
        const watchdog = setTimeout(() => stop(new Error("AVC frame timed out")), 15000);
        try { await encoder.flush(); } finally { clearTimeout(watchdog); }
        check();
        if (!waiting.bytes) throw new Error("AVC encoder dropped a frame");
        await consume(packet.subarray(0, waiting.bytes), timestamp, waiting.isKey);
        check();
        last = timestamp;
        stats.keyframes += Number(waiting.isKey);
        stats.packets++;
      } catch (error) { stop(error); throw fault; }
      finally { waiting = null; busy = false; }
    },
    close: () => stop(),
  };
}
