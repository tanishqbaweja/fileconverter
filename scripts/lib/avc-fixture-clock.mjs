import assert from "node:assert/strict";
import { boundedNativeLines } from "./bounded-native-lines.mjs";

// Both fixtures have a known 24 fps source. The raw demuxer's aggregate
// rates (48/1 and 25/1) conflict with the duration of every single packet.
export async function clock24(runtime, file, info, raw) {
  const [num, den] = info.time_base.split("/").map(Number);
  assert.ok(num > 0 && den > 0 && Number.isSafeInteger(den / (24 * num)));
  let packets = 0;
  const step = den / (24 * num);
  for await (const line of boundedNativeLines("ffprobe", ["-v", "error", "-select_streams", "v:0",
    "-show_entries", "packet=pts,dts,duration", "-of", "csv=p=0", file],
  { cwd: runtime.directory, env: runtime.env, timeoutMs: 60000 })) {
    const [pts, dts, duration] = line.split(",");
    assert.equal(Number(duration), step);
    if (!raw) assert.deepEqual([Number(pts), Number(dts)], [packets * step, packets * step]);
    packets++;
  }
  assert.equal(packets, Number(info.nb_read_frames));
  if (!raw) {
    assert.deepEqual([info.r_frame_rate, info.avg_frame_rate], ["24/1", "24/1"]);
    assert.equal(info.duration_ts, packets * step);
  }
  return { packets, step, fps: 24, durationSeconds: packets / 24, exactPresentationAndDecodeTimes: !raw };
}
