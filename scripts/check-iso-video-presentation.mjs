// Generate synthetic inputs and check their declared source metadata only.
// Run with --browser (and the Playwright CLI wrapper configured) for UI coverage.
import "./lib/hidden-unit-subprocesses.mjs";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { openAsBlob } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { inspectMediaSource } from "../lib/media-source-inspection.ts";
import { checkSourcePanelInOwnedChrome } from "./lib/check-source-panel-in-owned-chrome.mjs";
import { inspectStressHostMemory } from "./lib/host-memory-preflight.mjs";
import { createOwnedRuntimeScratch } from "./lib/owned-runtime-scratch.mjs";

const root = path.resolve(import.meta.dirname, "..");
const native = promisify(execFile);
const browser = process.argv[2] === "--browser";
assert.ok(process.argv.length === (browser ? 3 : 2), "Expected no arguments or --browser");
if (browser && process.platform === "win32") assert.ok((await inspectStressHostMemory()).safeToStart, "Insufficient host memory");
const runtime = await createOwnedRuntimeScratch("iso-presentation-");
let receipt;
try {
  const command = (executable, args) => native(executable, args,
    { cwd: runtime.directory, env: runtime.env, windowsHide: true, timeout: 15000, maxBuffer: 256 * 1024 });
  const ffmpeg = process.env.WITHIN_FFMPEG_EXECUTABLE ?? "ffmpeg", ffprobe = process.env.WITHIN_FFPROBE_EXECUTABLE ?? "ffprobe";
  const seed = path.join(runtime.directory, "seed.mp4");
  const common = ["-nostdin", "-n", "-v", "error"];
  await command(ffmpeg, [...common, "-f", "lavfi", "-i", "testsrc2=size=160x96:rate=12:duration=1",
    "-vf", "setsar=4/3,setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709",
    "-c:v", "libx264", "-threads", "1", seed]);
  const rows = [];
  for (const format of ["mp4", "mov", "3gp"]) {
    const input = path.join(runtime.directory, `presentation.${format}`);
    await command(ffmpeg, [...common, "-display_rotation:v:0", "90", "-i", seed, "-c", "copy",
      "-movflags", "+faststart+write_colr", input]);
    const { stdout, stderr } = await command(ffprobe, ["-v", "trace", "-select_streams", "v:0", "-show_streams", "-of", "json", input]);
    const { streams: [oracle] } = JSON.parse(stdout);
    const blob = await openAsBlob(input);
    const inspected = await inspectMediaSource(blob, format);
    const video = inspected.streams[0];
    const facts = video.isoVideoPresentation;
    assert.deepEqual([video.width, video.height], [oracle.width, oracle.height]);
    assert.equal(facts.rotation, 90);
    assert.equal(facts.rotation, oracle.side_data_list.find(item => item.side_data_type === "Display Matrix").rotation);
    assert.equal(facts.pixelAspect.join(":"), oracle.sample_aspect_ratio);
    assert.deepEqual(facts.pixelAspect, [4, 3]);
    assert.deepEqual([oracle.color_primaries, oracle.color_transfer, oracle.color_space, oracle.color_range], ["bt709", "bt709", "bt709", "tv"]);
    const colorAtoms = stderr.split(/\r?\n/).filter(line => /colr|nclx|nclc/i.test(line));
    if (format === "3gp") {
      // The fixture muxer emits color in H.264 here, but no container colr.
      assert.equal(colorAtoms.length, 0);
      assert.equal(facts.color, undefined, "Color must not be inferred from the codec bitstream");
    } else {
      assert.ok(colorAtoms.some(line => /colr/.test(line)));
      assert.deepEqual(facts.color, { primaries: 1, transfer: 1, matrix: 1, ...(format === "mov" ? {} : { range: "limited" }) });
    }
    assert.ok(inspected.inspectedBytes < 1024);
    rows.push({ format, bytes: blob.size, readBytes: inspected.inspectedBytes, codedSize: [video.width, video.height], facts });
  }
  if (browser) await checkSourcePanelInOwnedChrome({ root, runtime, cases: [{
    input: path.join(runtime.directory, "presentation.mp4"), includes: ["container rotation: 90° counterclockwise",
      "declared pixel aspect: 4:3", "declared color: BT.709 (limited range)"],
  }] });
  receipt = { fixtureOracle: "FFprobe", rows, headlessBrowserSourceInspection: browser, conversionRun: false, publicAcceptance: false };
} finally {
  await runtime.close();
}
console.log(JSON.stringify({ ...receipt, ownedScratchRemoved: true }));
