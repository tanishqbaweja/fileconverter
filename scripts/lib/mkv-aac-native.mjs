// Build-time specialization only. No media, release asset changes, or
// replacement codec logic. Keep the proven packet selection and muxing.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readWasmMemoryLimits } from "./wasm-memory-limits.mjs";
export const heapBytes = 24 * 1048576;

export function aacCopySource(master) {
  assert.equal(createHash("sha256").update(master).digest("hex"),
    "ae501a2e7b435b246a1056959ae93b7e573f1548b1729171eec5b215e0683068");
  const transcode = master.indexOf("static int within_audio_transcode(");
  const entry = master.indexOf("EMSCRIPTEN_KEEPALIVE\nint within_remux(");
  const dispatch = master.indexOf("  if (profile == 3 || profile == 6", entry);
  const body = master.indexOf("  if (input.size <= 0)", dispatch);
  assert.ok(transcode > 0 && transcode < entry && entry < dispatch && dispatch < body);
  const source = master.slice(0, transcode) + master.slice(entry, dispatch) + `
  if ((profile != 2 && profile != 19) || audio_bit_rate || audio_sample_rate ||
      audio_channels || audio_codec || audio_compression || audio_quality ||
      video_codec || video_max_width || video_bit_rate || video_frame_rate || video_quality)
    return AVERROR(EINVAL);
` + master.slice(body);
  return source.replace("  avio_flush(output_io);", `  avio_flush(output_io);
  if (output_io->error < 0) { result = output_io->error; goto cleanup; }`);
}

export function checkAacComponents(header) {
  const components = Array.from(header.matchAll(/^#define CONFIG_(\w+_(?:DECODER|ENCODER|DEMUXER|MUXER|PROTOCOL)) 1$/gm), m => m[1]);
  assert.deepEqual(components.sort(), ["ADTS_MUXER", "MATROSKA_DEMUXER", "MOV_MUXER", "MP4_MUXER"]);
  assert.match(header, /^#define CONFIG_AAC_ADTSTOASC_BSF 1$/m);
}

export function checkAacBinary(wasm, glue) {
  assert.deepEqual(readWasmMemoryLimits(wasm), [{
    imported: true, initialPages: heapBytes / 65536, maximumPages: heapBytes / 65536, shared: false,
  }]);
  assert.ok(WebAssembly.validate(wasm));
  assert.ok(glue.includes("WebAssembly.Suspending") && glue.includes("WebAssembly.promising"));
}
