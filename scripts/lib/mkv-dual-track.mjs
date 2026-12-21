// Synthetic HEVC / dual AAC MP4 qualification. No native output mux or
// test-only production worker. Native programs create the source, then
// read the completed browser file and produce only bounded diagnostics.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readMkvMp4TimelineBoxes } from "./mkv-mp4-timeline-boxes.mjs";

// e96647d6 adds ISO M4V dispatch; this build adds per-track notes.
// This evidence is for the new synthetic case only, never an original pass.
export const dualTrackPins = {
  worker: { asset: "/assets/conversion.worker-D0_ZLVDf.js",
    sha256: "beea6c88a16db97f10e4403429fab5e7b753b548f42710b5686205f452793d2b" },
  sources: {
    "workers/media-remux.ts": "f4ca669e617a8a362498b8e258186fb1dcf38b7cc651bac6edf9ff9a2f8e92f6",
    "workers/conversion.worker.ts": "b708be17293af6a9c119f8bb06eb0db96fd5aeeb01b326011897bbc043338377",
    "lib/media-source-inspection.ts": "52031d27773d26168b65c55236e9d1097e08800fa8900a59a2f5cc955ab01665",
  },
};

async function run(runtime, app, args) {
  const result = await promisify(execFile)("C:/ffmpeg/bin/" + app + ".exe", ["-v", "error", ...args], {
    cwd: runtime.directory, env: runtime.env, windowsHide: true, timeout: 60000, maxBuffer: 512 * 1024,
  });
  assert.equal(result.stderr.trim(), "");
  return result.stdout.trim();
}

async function describe(runtime, file) {
  const probe = JSON.parse(await run(runtime, "ffprobe", ["-show_entries",
    "format=format_name,size,duration:stream=index,codec_name,codec_type,sample_rate,channels,width,height,r_frame_rate,pix_fmt:stream_tags=language:stream_disposition=default",
    "-of", "json", file]));
  assert.ok(probe.streams.length <= 3);
  const tracks = [];
  for (const s of probe.streams) {
    const hash = async options => {
      const line = await run(runtime, "ffmpeg", ["-nostdin", "-xerror", "-threads", "1", "-noautorotate", "-i", file,
        "-map", "0:" + s.index, ...options, "-f", "hash", "-hash", "sha256", "-"]);
      assert.match(line, /^SHA256=[0-9a-f]{64}$/);
      return line.slice(7);
    };
    tracks.push({ codec: s.codec_name, language: s.tags?.language ?? "und", default: s.disposition.default,
      ...(s.codec_type === "video" ? { width: s.width, height: s.height, format: s.pix_fmt, fps: s.r_frame_rate }
        : { sampleRate: Number(s.sample_rate), channels: s.channels }),
      packetHash: await hash(["-c", "copy"]), decodedHash: await hash(s.codec_type === "video"
        ? ["-fps_mode", "passthrough", "-threads", "1", "-pix_fmt", "yuv420p"] : ["-c:a", "pcm_s16le"]) });
  }
  return { format: probe.format.format_name, bytes: Number(probe.format.size), duration: probe.format.duration, tracks };
}

async function clocks(runtime, file) {
  const result = JSON.parse(await run(runtime, "ffprobe", ["-show_entries",
    "packet=stream_index,pts_time,dts_time:packet_side_data=side_data_type,skip_samples",
    "-of", "json", file]));
  assert.ok(result.packets.length <= 2048);
  const times = [[], [], []];
  for (const p of result.packets) {
    const track = times[p.stream_index];
    assert.ok(track && track.length < 640);
    const pts = Math.round(Number(p.pts_time) * 1e6);
    const dts = p.dts_time == null ? null : Math.round(Number(p.dts_time) * 1e6);
    assert.ok(Number.isSafeInteger(pts) && (dts === null || Number.isSafeInteger(dts)));
    const skip = p.side_data_list?.find(s => s.side_data_type === "Skip Samples")?.skip_samples ?? 0;
    track.push({ pts, dts, skip });
  }
  return times;
}

export async function prepareDualTrack(runtime, input, target, codec = "hevc") {
  const seconds = codec === "hevc" ? 12 : 4;
  await run(runtime, "ffmpeg", ["-nostdin", "-n", "-i", input,
    "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=" + seconds,
    "-f", "lavfi", "-i", "sine=frequency=880:sample_rate=44100:duration=" + seconds,
    "-map", "0:v:0", "-map", "1:a", "-map", "2:a", "-c:v", "copy", "-c:a", "aac",
    "-b:a", "96k", "-metadata:s:a:0", "language=spa", "-metadata:s:a:1", "language=fra",
    "-disposition:v:0", "default", "-disposition:a:0", "default", "-disposition:a:1", "0", "-fflags", "+bitexact", target]);
  const source = await describe(runtime, target);
  source.packetCounts = (await clocks(runtime, target)).map(t => t.length);
  assert.equal(source.format, "matroska,webm");
  assert.equal(source.packetCounts[0], seconds * 24);
  assert.equal(source.tracks[0].default, 1);
  assert.deepEqual(source.tracks.map(s => s.codec), [codec, "aac", "aac"]);
  assert.deepEqual(source.tracks.slice(1).map(s => [s.language, s.sampleRate, s.default]), [["spa", 48000, 1], ["fra", 44100, 0]]);
  assert.notEqual(source.tracks[1].decodedHash, source.tracks[2].decodedHash);
  return source;
}

export async function readAudioPlans(page) {
  const notes = await Promise.all([1, 2].map(i =>
    page.getByTestId("media-plan-presentation-" + i).innerText({ timeout: 5000 })));
  assert.match(notes[0], /21\.333 ms AAC startup skip.*edit list.*spa.*48,000 Hz/);
  assert.match(notes[1], /23\.220 ms AAC startup skip.*edit list.*fra.*44,100 Hz/);
  return notes;
}

export function compareClocks(source, result) {
  return source.map((packets, i) => {
    const saved = result[i];
    assert.equal(saved.length, packets.length, "packet count " + i);
    assert.ok(saved.length);
    let ptsErrorUs = 0, dtsErrorUs = 0, comparableDts = 0;
    let last = -Infinity;
    for (const [n, p] of packets.entries()) {
      const q = saved[n];
      assert.ok(q.dts !== null && q.dts > last, "missing or non-increasing DTS");
      last = q.dts;
      ptsErrorUs = Math.max(ptsErrorUs, Math.abs(q.pts - p.pts));
      if (p.dts !== null) {
        comparableDts++;
        dtsErrorUs = Math.max(dtsErrorUs, Math.abs(q.dts - p.dts));
      }
      assert.equal(q.skip, p.skip, "startup skip " + i);
    }
    return { packets: saved.length, firstSourcePtsUs: packets[0].pts, firstSavedPtsUs: saved[0].pts,
      skip: saved[0].skip, comparableDts, ptsErrorUs, dtsErrorUs };
  });
}

export async function validateDualTrack(runtime, source, output, job) {
  const saved = job.saved = await describe(runtime, output);
  assert.ok(saved.format.split(",").includes("mp4"));
  job.timeline = await readMkvMp4TimelineBoxes(output);
  const reference = await clocks(runtime, "within-test-scaled-hevc.mkv");
  const actual = await clocks(runtime, output);
  job.clock = compareClocks(reference, actual);
  assert.deepEqual(saved.tracks, source.tracks);
  assert.ok(Math.abs(Number(saved.duration) - Number(source.duration)) <= 0.05);
  for (const t of job.clock) {
    assert.ok(t.comparableDts && t.ptsErrorUs <= 1000 && t.dtsErrorUs <= 1000, "Track clock differs by more than one source tick");
  }
  assert.deepEqual(job.clock.map(t => t.skip), [0, 1024, 1024]);
  assert.deepEqual(job.timeline.tracks.slice(1).map(t => [t.kind, t.timeScale, t.edits.map(e => e.mediaTimeTicks)]),
    [["soun", 48000, ["1024"]], ["soun", 44100, ["1024"]]]);
  job.verified = true;
}
