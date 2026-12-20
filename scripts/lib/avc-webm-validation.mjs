import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { boundedNativeLines } from "./bounded-native-lines.mjs";

// This validator is independent of the encoder. All benchmark inputs
// have 24 fps, verified by counting frame durations, not avg_frame_rate.
export async function checkWebmTimeline(runtime, file, output, input, variant) {
  const fps = variant.cap ? Math.min(24, variant.cap) : 24;
  const frames = input.clock.durationSeconds * fps;
  assert.ok(Number.isInteger(frames) && frames > 0);
  assert.ok(output.format_name.split(",").includes("webm"));
  assert.deepEqual([output.codec_name, output.width, output.height, Number(output.nb_read_frames)],
    [variant.codec, 640, Math.floor(320 * input.preview.height / input.preview.width) * 2, frames]);
  assert.deepEqual([output.time_base, output.r_frame_rate, output.avg_frame_rate],
    ["1/1000", fps + "/1", fps + "/1"]);
  assert.equal(Number(output.duration), input.clock.durationSeconds);
  const timestamp = i => Math.round(1000 * i / fps);
  let count = 0, maximumErrorMs = 0, keys = 0;
  for await (const line of boundedNativeLines("ffprobe", ["-v", "error", "-select_streams", "v:0",
    "-show_entries", "packet=pts,dts,duration,flags", "-of", "csv=p=0", file], { cwd: runtime.directory, env: runtime.env })) {
    const [pts, dts, duration, flags] = line.split(",");
    assert.ok(count < frames && /^\d+$/.test(pts) && /^\d+$/.test(dts));
    assert.equal(Number(pts), timestamp(count), "Incorrect WebM PTS for picture " + count);
    assert.equal(Number(dts), timestamp(count), "Incorrect WebM DTS for picture " + count);
    // WebM can infer duration from DefaultDuration; whole millisecond
    // packet durations may differ by one tick from adjacent timestamp deltas.
    assert.ok(Number(duration) > 0 && Math.abs(Number(duration) - 1000 / fps) <= 1);
    maximumErrorMs = Math.max(maximumErrorMs, Math.abs(Number(pts) - count * 1000 / fps));
    if (flags.startsWith("K")) keys++;
    if (!count) assert.equal(keys, 1);
    count++;
  }
  assert.equal(count, frames);
  assert.ok(maximumErrorMs <= 0.5);
  return { count, fps, seconds: frames / fps, maximumErrorMs, keys };
}

export async function checkWebmPictures(runtime, file, output, input, clock) {
  // The capped encoder retains frame 0, then the first source picture
  // on or after each requested instant. Recreate that selection by index.
  const select = clock.fps === 24 ? "" :
    "select='eq(n,0)+gt(floor(n*" + clock.fps + "/24),floor((n-1)*" + clock.fps + "/24))',";
  const normalize = "format=yuv420p,settb=AVTB,setpts=N/(" + clock.fps + "*TB)";
  const filter = "[0:v]" + select + "scale=" + output.width + ":" + output.height +
    ":flags=bicubic," + normalize + "[src];[1:v]" + normalize + "[dst];[src][dst]ssim=shortest=1:stats_file=-[checked]";
  const { stdout, stderr } = await promisify(execFile)("C:/ffmpeg/bin/ffmpeg.exe", [
    "-hide_banner", "-nostdin", "-nostats", "-xerror", "-threads", "1", "-i", path.join(runtime.directory, input.filename),
    "-threads", "1", "-i", file, "-filter_complex", filter, "-map", "[checked]", "-fps_mode", "passthrough",
    "-threads", "1", "-f", "null", "-"],
  { cwd: runtime.directory, env: runtime.env, windowsHide: true, timeout: 120000, maxBuffer: 256 * 1024 });
  const summary = Number(/SSIM[^\r\n]*All:([0-9.]+)/.exec(stderr)?.[1]);
  let first, lowest = 1, frames = 0;
  for (const m of stdout.matchAll(/^n:(\d+)[^\r\n]*All:([0-9.]+)/gm)) {
    assert.equal(++frames, Number(m[1]));
    const value = Number(m[2]);
    first ??= value;
    lowest = Math.min(lowest, value);
  }
  assert.equal(frames, clock.count);
  assert.ok(first > 0.35 && lowest > 0.35 && summary > 0.35 && summary <= 1);
  return { frames, first, lowest, summary };
}
