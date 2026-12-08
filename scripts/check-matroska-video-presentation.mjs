// Compare bounded source inspection with native FFprobe on small genuine media.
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
const runtime = await createOwnedRuntimeScratch("matroska-presentation-");
let rows;
try {
  const command = (executable, args) => native(executable, args,
    { cwd: runtime.directory, env: runtime.env, windowsHide: true, timeout: 15000, maxBuffer: 256 * 1024 });
  const ffmpeg = process.env.WITHIN_FFMPEG_EXECUTABLE ?? "ffmpeg", ffprobe = process.env.WITHIN_FFPROBE_EXECUTABLE ?? "ffprobe";
  const mkv = path.join(root, "fixtures/media/complex-remux-source.mkv");
  const webm = path.join(runtime.directory, "presentation.webm");
  await command(ffmpeg, ["-nostdin", "-n", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=180x90:rate=12:duration=2",
    "-vf", "setsar=4/3,setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709",
    "-c:v", "libvpx-vp9", "-crf", "20", "-b:v", "0", "-threads", "1", webm]);
  rows = [];
  for (const [format, input] of [["mkv", mkv], ["webm", webm]]) {
    const { stdout } = await command(ffprobe, ["-v", "error", "-select_streams", "v:0", "-show_streams", "-of", "json", input]);
    const { streams: [oracle] } = JSON.parse(stdout);
    const blob = await openAsBlob(input);
    const result = await inspectMediaSource(blob, format);
    const { width, height, matroskaVideoPresentation: facts } = result.streams[0];
    assert.deepEqual([width, height], [oracle.width, oracle.height]);
    assert.deepEqual(facts.color, { primaries: 1, transfer: 1, matrix: 1, range: "limited" });
    assert.deepEqual([oracle.color_primaries, oracle.color_transfer, oracle.color_space, oracle.color_range], ["bt709", "bt709", "bt709", "tv"]);
    if (format === "mkv") {
      assert.equal(facts.rotation, 90);
      assert.equal(facts.rotation, oracle.side_data_list.find(item => item.side_data_type === "Display Matrix").rotation);
    } else {
      assert.equal(facts.rotation, undefined);
      assert.deepEqual(facts.displaySize, { width: 240, height: 90, unit: "pixels" });
      const [darWidth, darHeight] = oracle.display_aspect_ratio.split(":").map(Number);
      assert.equal(facts.displaySize.width * darHeight, facts.displaySize.height * darWidth);
    }
    assert.equal(result.inspectedBytes, 4096);
    rows.push({ format, bytes: blob.size, inspectedBytes: result.inspectedBytes, codedSize: [width, height], facts });
  }
  if (browser) await checkSourcePanelInOwnedChrome({ root, runtime, cases: [
    { input: mkv, includes: ["container rotation: 90° counterclockwise", "declared color: BT.709 (limited range)"] },
    { input: webm, includes: ["declared display size: 240×90 pixels", "180×90", "declared color: BT.709 (limited range)"], excludes: ["container rotation:"] },
  ] });
} finally {
  await runtime.close();
}
console.log(JSON.stringify({ rows, oracle: "FFprobe", headlessBrowserSourceInspection: browser, conversionRun: false,
  publicAcceptance: false, ownedScratchRemoved: true }));
