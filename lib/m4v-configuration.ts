import type { RemuxBridge } from "../workers/media-remux";

// The raw M4V muxer writes packets only. A visual object layer (VOL) may
// already precede the pictures, or live only in the ISO sample description.
function hasLayer(bytes: Uint8Array, descriptor: boolean): boolean {
  let layer = false;
  const end = Math.min(bytes.length, 4096);
  for (let i = 0; i + 3 < end; i++) {
    if (bytes[i] || bytes[i + 1] || bytes[i + 2] !== 1) continue;
    const code = bytes[i + 3];
    if (code === 0xb6) return !descriptor && layer; // Never inject picture data.
    if ((code & 0xf0) === 0x20 && i + 8 < end) layer = true;
    i += 2;
  }
  return layer;
}

export function withM4vConfiguration(
  bridge: RemuxBridge,
  config?: Uint8Array<ArrayBuffer>,
): RemuxBridge {
  let prefix: number | undefined;
  const needed = (offset: number, first: Uint8Array) => {
    if (prefix !== undefined) return;
    if (offset !== 0 || first.length < 4 || first[0] || first[1] || first[2] !== 1)
      throw new Error("Missing initial MPEG-4 video start code.");
    if (hasLayer(first, false)) {
      prefix = 0;
      return;
    }
    if (!config || config.length > 4096 || config[0] || config[1] || config[2] !== 1 ||
        !hasLayer(config, true))
      throw new Error("No safe MPEG-4 Part 2 video layer header was found. Choose a container instead.");
    return config;
  };
  const physical = (offset: number) => {
    const position = offset + (prefix ?? 0);
    if (!Number.isSafeInteger(position) || offset < 0) throw new Error("Invalid M4V output position.");
    return position;
  };
  // Acknowledge the header before the packet. Preserve native packet lengths
  // and rotation requests, and apply the same translation to the final extent.
  return {
    ...bridge,
    writeSync: bridge.writeSync && ((offset, bytes) => {
      const header = needed(offset, bytes);
      if (header) {
        const count = bridge.writeSync!(0, header);
        if (count < 0) return count;
        if (count !== header.length) throw new Error("Short M4V configuration write.");
        prefix = count;
      }
      return bridge.writeSync!(physical(offset), bytes);
    }),
    async write(offset, bytes) {
      const header = needed(offset, bytes);
      if (header) {
        const count = await bridge.write(0, header);
        if (count !== header.length) throw new Error("Short M4V configuration write.");
        prefix = count;
      }
      return bridge.write(physical(offset), bytes);
    },
    truncateSync: bridge.truncateSync && (size => bridge.truncateSync!(physical(size))),
    truncate: size => bridge.truncate(physical(size)),
    progress: progress => bridge.progress({ ...progress, outputSize: physical(progress.outputSize) }),
  };
}
