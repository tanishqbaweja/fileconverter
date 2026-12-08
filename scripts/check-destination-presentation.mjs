// Headless browser conversion plus independent native inspection of small outputs.
// --avi-ogv checks native rotation handling; --avi-ogv-preview checks only the updated UI.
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
const mode = process.argv[2];
assert.ok(process.argv.length <= 3 && [undefined, "--avi-ogv", "--avi-ogv-preview"].includes(mode), "Unknown check mode");
const previewOnly = mode === "--avi-ogv-preview";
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
const cases = (mode ? [
  { profile: "mp4-to-avi", format: "avi", probeFormat: "avi", sourceFormat: "mp4", encoder: "mpeg4", codec: "mpeg4" },
  { profile: "mkv-to-ogv", format: "ogv", probeFormat: "ogg", sourceFormat: "mkv", encoder: "libtheora", codec: "theora", holdInspection: true },
].map(entry => ({ ...entry, input: path.join(runtime.directory, `rotated-${entry.format}.${entry.sourceFormat}`),
  notice: previewOnly ? `This ${entry.format.toUpperCase()} route drops that metadata` : "90° counterclockwise",
  audio: 0, rotation: null })) : [
  { input, profile: "mkv-to-flv", format: "flv", probeFormat: "flv", notice: "This FLV route drops that metadata", audio: 1, rotation: null },
  { input, profile: "mkv-to-mov", format: "mov", probeFormat: "mov", notice: "This route can retain compatible rotation", audio: 2, rotation: 90 },
])
  .map(entry => ({ ...entry, output: path.join(runtime.directory, `validation.${entry.format}`) }));
let rows;
try {
  const sources = new Map();
  if (mode) {
    for (const entry of cases) {
      const seed = path.join(runtime.directory, `seed-${entry.format}.${entry.sourceFormat}`);
      const common = ["-v", "error", "-nostdin", "-n"];
      await command(ffmpeg, [...common, "-f", "lavfi", "-i", "testsrc2=size=160x96:rate=12:duration=2",
        "-an", "-c:v", entry.encoder, "-threads", "1", "-q:v", "5", ...(entry.encoder === "mpeg4" ? ["-bf", "0"] : []), seed]);
      await command(ffmpeg, [...common, "-display_rotation:v:0", "90", "-i", seed, "-map", "0:v:0", "-c", "copy", entry.input]);
    }
  } else assert.equal((await stat(input)).size, 780989);
  for (const entry of cases) {
    if (sources.has(entry.input)) continue;
    const source = await probe(entry.input), video = source.streams.find(stream => stream.codec_type === "video");
    assert.equal(rotation(video), 90, `Fixture must declare 90°: ${entry.profile}`);
    if (entry.codec) assert.equal(video.codec_name, entry.codec);
    sources.set(entry.input, { video, inputBytes: (await stat(entry.input)).size, hashes: previewOnly ? [] : await hashes(entry.input) });
  }
  const result = await runScenarioInOwnedChrome({ root, runtime, testMode: true,
    scenarioCode: `async page => (${exercise})(page, ${JSON.stringify(cases)}, ${JSON.stringify({ previewOnly, checkTransportNotice: !mode })})` });
  const raw = result.match(/DESTINATION_PRESENTATION_RESULT\s+(\[[^\r\n]+\])/u)?.[1];
  assert.ok(raw, result);
  const browserRows = JSON.parse(raw.startsWith('[{\\"') ? JSON.parse(`"${raw}"`) : raw);
  assert.equal(browserRows.length, cases.length);
  rows = [];
  for (const [index, entry] of cases.entries()) {
    const observed = browserRows[index];
    assert.equal(observed.profile, entry.profile);
    const { video: sourceVideo, inputBytes, hashes: sourceHashes } = sources.get(entry.input);
    if (previewOnly) { rows.push({ ...observed, inputBytes }); continue; }
    assert.ok(sourceHashes.length >= 24 && sourceHashes.every(hash => /^[a-f0-9]{64}$/.test(hash)));
    const output = await probe(entry.output), video = output.streams.find(stream => stream.codec_type === "video");
    const bytes = (await stat(entry.output)).size;
    assert.ok(bytes > 0 && bytes <= 2 * 1024 * 1024);
    assert.equal(bytes, observed.outputBytes);
    assert.equal(output.format.format_name.split(",")[0], entry.probeFormat);
    assert.equal(video.codec_name, sourceVideo.codec_name);
    assert.equal(rotation(video), entry.rotation);
    if (!mode) assert.deepEqual(color(video), color(sourceVideo));
    assert.equal(output.streams.filter(stream => stream.codec_type === "audio").length, entry.audio);
    assert.deepEqual(await hashes(entry.output), sourceHashes, "Unrotated decoded frame hashes changed");
    rows.push({ ...observed, inputBytes, format: entry.format, decodedFramesEqual: sourceHashes.length,
      inputRotation: rotation(sourceVideo), outputRotation: rotation(video), audioStreams: entry.audio,
      ...(!mode ? { colorMatchesSource: true } : {}) });
  }
} finally {
  await runtime.close();
}
console.log(JSON.stringify({ rows, previewOnly, headless: true, ownedScratchRemoved: true, fullTreeMeasured: false, publicAcceptance: false }));

async function exercise(page, cases, { previewOnly, checkTransportNotice }) {
  const check = (condition, detail) => { if (!condition) throw new Error(detail); };
  const state = () => page.evaluate(() => window.__WITHIN_TEST__.getState());
  const note = page.getByTestId("media-plan-presentation-0");
  const select = page.getByTestId("format-select");
  const rows = [];
  let previousName = null, previousInput = null;
  for (const entry of cases) {
    if (entry.holdInspection) await page.evaluate(() => {
      // Delay one real inspection message without changing its bytes or result.
      const Original = window.Worker;
      let pending = null;
      window.Worker = class extends Original {
        constructor(url, options) {
          super(url, options);
          if (options?.name === "within-media-inspection") {
            const send = this.postMessage.bind(this);
            this.postMessage = (...args) => { pending = () => send(...args); };
          }
        }
      };
      window.__WITHIN_HELD_SOURCE__ = {
        ready: () => pending !== null,
        release: () => { window.Worker = Original; pending?.(); delete window.__WITHIN_HELD_SOURCE__; },
      };
    });
    if (entry.input !== previousInput) {
      await page.getByTestId("file-input").setInputFiles(entry.input);
      previousInput = entry.input;
    }
    if (checkTransportNotice && !rows.length) {
      await select.selectOption("mkv-to-mpeg-ts");
      await note.filter({ hasText: "This MPEG-TS route drops that metadata" }).waitFor({ state: "visible" });
    }
    try {
      if (entry.holdInspection) await page.waitForFunction(() => window.__WITHIN_HELD_SOURCE__?.ready(), null, { timeout: 5000 });
      await select.selectOption(entry.profile);
      await page.waitForFunction(profile => window.__WITHIN_TEST__?.getState().selectedProfileId === profile, entry.profile, { timeout: 5000 });
    } finally {
      if (entry.holdInspection) await page.evaluate(() => window.__WITHIN_HELD_SOURCE__?.release());
    }
    await page.getByTestId("media-plan-stream-0").locator(".plan-action-copy").waitFor({ state: "visible", timeout: 8000 });
    await note.filter({ hasText: entry.notice }).waitFor({ state: "visible" });
    const notice = await note.textContent();
    check(notice.includes("90° counterclockwise"), notice);
    if (previewOnly) { rows.push({ profile: entry.profile, notice, selectedBeforeInspection: !!entry.holdInspection }); continue; }
    await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready");
    check(await select.inputValue() === entry.profile && (await state()).selectedProfileId === entry.profile,
      `Selected destination changed before start: ${entry.profile}`);
    await page.getByTestId("convert-button").click();
    await page.waitForFunction(last => {
      const value = window.__WITHIN_TEST__.getState();
      return value.jobState === "error" || (value.jobState === "complete" && value.opfsName && value.opfsName !== last);
    }, previousName, { timeout: 40000 });
    const observed = await state();
    check(observed.jobState === "complete" && observed.opfsName, JSON.stringify(observed));
    check(observed.selectedProfileId === entry.profile && observed.opfsName.startsWith(`within-test-${entry.profile}-`),
      `${entry.profile}: result belongs to ${observed.selectedProfileId}, ${observed.opfsName}; ${JSON.stringify(observed.warnings)}`);
    check(observed.metrics.queuedBytes === 0 && observed.metrics.pendingOperations === 0, "Terminal I/O not drained");
    const dropWarning = observed.warnings.some(text => text.includes("display-rotation metadata cannot be represented"));
    check(dropWarning === (entry.rotation === null), `${entry.profile}: ${JSON.stringify(observed.warnings)}`);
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
    rows.push({ profile: entry.profile, notice, dropWarning, outputBytes: observed.metrics.outputBytes, leftovers,
      selectedBeforeInspection: !!entry.holdInspection });
  }
  return "DESTINATION_PRESENTATION_RESULT " + JSON.stringify(rows);
}
