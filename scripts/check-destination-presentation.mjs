// Headless browser conversion plus independent native inspection of two small outputs.
import "./lib/hidden-unit-subprocesses.mjs";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { runScenarioInOwnedChrome } from "./lib/check-source-panel-in-owned-chrome.mjs";
import { inspectStressHostMemory } from "./lib/host-memory-preflight.mjs";
import { createOwnedRuntimeScratch } from "./lib/owned-runtime-scratch.mjs";

const root = path.resolve(import.meta.dirname, "..");
const input = path.join(root, "fixtures/media/complex-remux-source.mkv");
if (process.platform === "win32") assert.ok((await inspectStressHostMemory()).safeToStart, "Insufficient host memory");
const runtime = await createOwnedRuntimeScratch("destination-presentation-");
const native = promisify(execFile);
const command = (executable, args) => native(executable, args,
  { cwd: runtime.directory, env: runtime.env, windowsHide: true, timeout: 15000, maxBuffer: 256 * 1024 });
const ffmpeg = process.env.WITHIN_FFMPEG_EXECUTABLE ?? "ffmpeg";
const ffprobe = process.env.WITHIN_FFPROBE_EXECUTABLE ?? "ffprobe";
const probe = async file => JSON.parse((await command(ffprobe, ["-v", "error", "-show_streams", "-show_format", "-of", "json", file])).stdout);
const rotation = stream => stream.side_data_list?.find(item => item.side_data_type === "Display Matrix")?.rotation ?? null;
const color = ({ color_primaries, color_transfer, color_space, color_range }) => [color_primaries, color_transfer, color_space, color_range];
const hashes = async file => (await command(ffmpeg, ["-v", "error", "-nostdin", "-threads", "1", "-noautorotate", "-i", file,
  "-map", "0:v:0", "-fps_mode", "passthrough", "-f", "framehash", "-hash", "sha256", "-"])).stdout
  .split(/\r?\n/).filter(line => /^\s*0,/.test(line)).map(line => line.split(",").at(-1).trim());
const cases = [{ profile: "mkv-to-flv", format: "flv", notice: "This FLV route drops that metadata", audio: 1, rotation: null },
  { profile: "mkv-to-mov", format: "mov", notice: "This route can retain compatible rotation", audio: 2, rotation: 90 }]
  .map(entry => ({ ...entry, output: path.join(runtime.directory, `validation.${entry.format}`) }));
let rows;
try {
  assert.equal((await stat(input)).size, 780989);
  const source = await probe(input), sourceVideo = source.streams.find(stream => stream.codec_type === "video");
  assert.equal(rotation(sourceVideo), 90);
  const result = await runScenarioInOwnedChrome({ root, runtime, testMode: true,
    scenarioCode: `async page => (${exercise})(page, ${JSON.stringify(input)}, ${JSON.stringify(cases)})` });
  const raw = result.match(/DESTINATION_PRESENTATION_RESULT\s+(\[[^\r\n]+\])/u)?.[1];
  assert.ok(raw, result);
  const browserRows = JSON.parse(raw.startsWith('[{\\"') ? JSON.parse(`"${raw}"`) : raw);
  const sourceHashes = await hashes(input);
  assert.ok(sourceHashes.length > 60 && sourceHashes.every(hash => /^[a-f0-9]{64}$/.test(hash)));
  rows = [];
  for (const [index, entry] of cases.entries()) {
    const observed = browserRows[index];
    const output = await probe(entry.output), video = output.streams.find(stream => stream.codec_type === "video");
    const bytes = (await stat(entry.output)).size;
    assert.ok(bytes > 0 && bytes <= 2 * 1024 * 1024);
    assert.equal(bytes, observed.outputBytes);
    assert.equal(output.format.format_name.split(",")[0], entry.format);
    assert.equal(video.codec_name, sourceVideo.codec_name);
    assert.equal(rotation(video), entry.rotation);
    assert.deepEqual(color(video), color(sourceVideo));
    assert.equal(output.streams.filter(stream => stream.codec_type === "audio").length, entry.audio);
    assert.deepEqual(await hashes(entry.output), sourceHashes, "Unrotated decoded frame hashes changed");
    rows.push({ ...observed, format: entry.format, decodedFramesEqual: sourceHashes.length,
      inputRotation: rotation(sourceVideo), outputRotation: rotation(video), audioStreams: entry.audio, colorMatchesSource: true });
  }
} finally {
  await runtime.close();
}
console.log(JSON.stringify({ rows, headless: true, ownedScratchRemoved: true, fullTreeMeasured: false, publicAcceptance: false }));

async function exercise(page, input, cases) {
  const check = (condition, detail) => { if (!condition) throw new Error(detail); };
  const state = () => page.evaluate(() => window.__WITHIN_TEST__.getState());
  const note = page.getByTestId("media-plan-presentation-0");
  const select = page.getByTestId("format-select");
  const rows = [];
  let previousName = null;
  await page.getByTestId("file-input").setInputFiles(input);
  await select.selectOption("mkv-to-mpeg-ts");
  await note.filter({ hasText: "This MPEG-TS route drops that metadata" }).waitFor({ state: "visible" });
  for (const entry of cases) {
    await select.selectOption(entry.profile);
    await note.filter({ hasText: entry.notice }).waitFor({ state: "visible" });
    const notice = await note.textContent();
    check(notice.includes("90° counterclockwise"), notice);
    await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready");
    await page.getByTestId("convert-button").click();
    await page.waitForFunction(last => {
      const value = window.__WITHIN_TEST__.getState();
      return value.jobState === "error" || (value.jobState === "complete" && value.opfsName && value.opfsName !== last);
    }, previousName, { timeout: 40000 });
    const observed = await state();
    check(observed.jobState === "complete" && observed.opfsName, JSON.stringify(observed));
    check(observed.metrics.queuedBytes === 0 && observed.metrics.pendingOperations === 0, "Terminal I/O not drained");
    const dropWarning = observed.warnings.some(text => text.includes("display-rotation metadata cannot be represented"));
    check(dropWarning === (entry.format === "flv"), JSON.stringify(observed.warnings));
    previousName = observed.opfsName;
    // Save a disk-backed File snapshot through the local browser download path.
    // Independent validators read only this disposable owned copy.
    const [download, localUrl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), page.evaluate(async name => {
      const root = await navigator.storage.getDirectory();
      const file = await (await root.getFileHandle(name)).getFile();
      if (file.size <= 0 || file.size > 2 * 1024 * 1024) throw new Error(`Unexpected output size ${file.size}`);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(file);
      link.download = "within-validation-copy";
      link.click();
      return link.href;
    }, previousName)]);
    await download.saveAs(entry.output);
    await download.delete();
    const leftovers = await page.evaluate(async ({ name, localUrl }) => {
      URL.revokeObjectURL(localUrl);
      const root = await navigator.storage.getDirectory();
      await root.removeEntry(name);
      let count = 0;
      for await (const item of root.keys()) if (item.startsWith("within-test-")) count++;
      return count;
    }, { name: previousName, localUrl });
    check(leftovers === 0, "An owned conversion output was left behind");
    rows.push({ profile: entry.profile, notice, dropWarning, outputBytes: observed.metrics.outputBytes, leftovers });
  }
  return "DESTINATION_PRESENTATION_RESULT " + JSON.stringify(rows);
}
