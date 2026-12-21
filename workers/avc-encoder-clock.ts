import { inspectAvcSps } from "../lib/elementary-video-inspection.ts";

// Only the encoder's own progressive Baseline or High output. Annex B has no
// container timestamps. Add timing only for an independently checked,
// constant cadence. Never replace conflicting timing or rewrite pictures.
export function timedSps(payload: Uint8Array, width: number, height: number, fps: number, expectedProfile: 66 | 100 = 66) {
  const { header, profile, frameOnly, timingBit, reader } = inspectAvcSps(payload);
  const { bytes, position, read, ue } = reader;
  if ((expectedProfile !== 66 && expectedProfile !== 100) || profile !== expectedProfile)
    throw new Error(`AVC profile mismatch: expected ${expectedProfile}, received ${profile}`);
  if (header.width !== width || header.height !== height ||
      !frameOnly || timingBit === null || !Number.isInteger(fps) || fps < 1 || fps > 30)
    throw new Error("Unsupported AVC sequence parameters");
  const hasClock = position() !== timingBit + 1;
  if (hasClock && header.frameRate !== fps) throw new Error("Conflicting AVC timing");
  if (read(1) || read(1) || read(1)) throw new Error("AVC HRD or picture timing is unsupported");
  if (read(1)) {
    read(1); ue(16); ue(16); ue(16); ue(16); ue(16); ue(16);
  }
  reader.marker();
  const stop = position();
  if (bytes.length * 8 - stop >= 8) throw new Error("Unexpected AVC trailing data");
  while (position() < bytes.length * 8) if (read(1)) throw new Error("Malformed AVC trailing bits");
  if (hasClock) return payload;
  // Replace 0 by 1, num_units_in_tick=1, time_scale=2*fps, fixed=1.
  const rbsp = new Uint8Array(Math.ceil((stop + 65) / 8));
  let bit = 0;
  const put = (b: number) => { rbsp[bit >>> 3] |= (b & 1) << (7 - (bit & 7)); bit++; };
  for (let i = 0; i < stop; i++) {
    if (i !== timingBit) put(bytes[i >>> 3] >>> (7 - (i & 7)));
    else {
      put(1);
      for (const value of [1, 2 * fps]) for (let shift = 31; shift >= 0; shift--) put(value >>> shift);
      put(1);
    }
  }
  const escaped = new Uint8Array(4096);
  let used = 0;
  for (const value of rbsp) {
    if (used >= 2 && !escaped[used - 1] && !escaped[used - 2] && value < 4) escaped[used++] = 3;
    if (used >= escaped.length) throw new Error("Encoded AVC parameter set exceeds 4 KiB");
    escaped[used++] = value;
  }
  const result = escaped.subarray(0, used);
  if (inspectAvcSps(result).header.frameRate !== fps) throw new Error("AVC clock verification failed");
  return result;
}

// A single SPS per access unit. Preserve the NAL header, picture bytes,
// start codes and all non-SPS data. No whole-packet output copy.
export function timedAnnexB(packet: Uint8Array, width: number, height: number, fps: number, expectedProfile: 66 | 100 = 66) {
  if (packet.length > 1048576) throw new RangeError("AVC packet exceeds 1 MiB");
  let begin = -1, end = -1, nals = 0;
  for (let i = 2; i < packet.length; i++) {
    if (packet[i] !== 1 || packet[i - 1] || packet[i - 2]) continue;
    if (i + 1 === packet.length || ++nals > 128) throw new Error("Malformed AVC NAL sequence");
    if (begin >= 0 && end === -1) end = i - 2;
    if ((packet[i + 1] & 31) !== 7) continue;
    if (begin >= 0 || (packet[i + 1] & 0x80)) throw new Error("Ambiguous AVC sequence header");
    begin = i + 2;
  }
  if (begin === -1) return null;
  if (end === -1) end = packet.length;
  while (end > begin && !packet[end - 1]) end--;
  const sps = timedSps(packet.subarray(begin, end), width, height, fps, expectedProfile);
  return [packet.subarray(0, begin), sps, packet.subarray(end)];
}
