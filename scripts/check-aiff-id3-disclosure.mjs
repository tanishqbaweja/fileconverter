// Generate test inputs with FFmpeg; never use it to convert a user selection.
import "./lib/hidden-unit-subprocesses.mjs";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { access, open, readFile, statfs, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import { chromium } from "playwright";
import { inspectMediaSource } from "../lib/media-source-inspection.ts";
import { createOwnedRuntimeScratch, finishOwnedCleanup } from "./lib/owned-runtime-scratch.mjs";
import { startOwnedProductionTestServer } from "./lib/owned-production-test-server.mjs";
import { inspectStressHostMemory } from "./lib/host-memory-preflight.mjs";
import { queryProcessIdentity, observeOwnedProcessExit } from "./lib/owned-process-exit-observation.mjs";
import { inspectInstalledChromePin, assertInstalledChromePinsEqual } from "./lib/installed-chrome-pin.mjs";

assert.equal(process.platform, "win32");
const leadingAudio = process.argv[2] === "--leading-audio";
const oggComments = process.argv[2] === "--ogg-comments";
assert.equal(process.argv.length, leadingAudio || oggComments ? 3 : 2);
const root = path.resolve(import.meta.dirname, ".."), run = promisify(execFile);
const sha = value => createHash("sha256").update(value).digest("hex");
const digestFile = async pathName => {
  const h = createHash("sha256"); for await (const chunk of createReadStream(pathName, { highWaterMark: 65536 })) h.update(chunk); return h.digest("hex");
};
const artwork = "fixtures/images/test-pattern.png", title = "Synthetic private café";
const oggFixtures = [["ogg", "vorbis", "audio-source-vorbis-artwork.ogg"], ["opus", "opus", "audio-source-opus-artwork.opus"]];
const oggTitle = "Within artwork title";
const report = { schemaVersion: 1, startedAt: new Date().toISOString(), status: "running", cases: [], failures: [],
  scope: oggComments ? "Real Ogg Vorbis and Opus tags and attached PNG through the production source panel; not conversion, tag preservation or memory qualification" :
    leadingAudio ? "Real MP3 and ADTS with leading ID3 through the production source inspector, without reading ID3 frame payloads; not output preservation or conversion" :
    "Two real authored AIFF/AIFC sources and the production inspection worker/UI; not a conversion or output-preservation test",
  headed: false, conversionExecuted: false, publicProfilePromoted: false, productionMemoryAcceptance: false,
  sourcePins: {}, network: { requests: 0, forbidden: [] } };
let runtime, server, context, identity;
const command = async (app, args) => (await run(app, args, { cwd: root, env: runtime.env, windowsHide: true, timeout: 30000, maxBuffer: 65536 })).stdout;

async function observeBoundedInspector(file, version) {
  const handle = await open(file, "r"), reads = [];
  try {
    const { size } = await handle.stat();
    async function at(offset, length) {
      assert.ok(length > 0 && length <= 22 && offset >= 0 && offset <= size - length);
      const bytes = Buffer.alloc(length);
      assert.equal((await handle.read(bytes, 0, length, offset)).bytesRead, length);
      return bytes;
    }
    const prefix = await at(0, 12); assert.equal(prefix.toString("ascii", 0, 4), "FORM"); assert.equal(prefix.readUInt32BE(4) + 8, size);
    const chunks = [];
    for (let offset = 12; offset + 8 <= size;) {
      assert.ok(chunks.length < 32);
      const raw = await at(offset, 8), length = raw.readUInt32BE(4), start = offset + 8;
      assert.ok(start + length + (length & 1) <= size);
      chunks.push({ id: raw.toString("ascii", 0, 4), start, length }); offset = start + length + (length & 1);
    }
    const audio = chunks.find(chunk => chunk.id === "SSND"), id3 = chunks.find(chunk => chunk.id === "ID3 ");
    assert.ok(audio && id3 && id3.start >= audio.start + audio.length && id3.start > 262144);
    const tag = await at(id3.start, 10);
    assert.equal(tag.toString("ascii", 0, 3), "ID3"); assert.equal(tag[3], version); assert.equal(tag[5], 0);
    const syncSize = bytes => bytes.reduce((n, b) => { assert.ok(b < 128); return n * 128 + b; }, 0);
    const tagEnd = id3.start + 10 + syncSize(tag.subarray(6));
    assert.ok(tagEnd <= id3.start + id3.length);
    const frames = [];
    for (let offset = id3.start + 10; offset + 10 <= tagEnd;) {
      assert.ok(frames.length < 16);
      const raw = await at(offset, 10);
      if (raw.readUInt32BE(0) === 0) break;
      const length = version === 3 ? raw.readUInt32BE(4) : syncSize(raw.subarray(4, 8));
      const start = offset + 10; assert.ok(length > 0 && length <= tagEnd - start);
      frames.push({ id: raw.toString("ascii", 0, 4), start, length }); offset = start + length;
    }
    assert.ok(frames.some(x => x.id === "TIT2") && frames.some(x => x.id === "APIC" && x.length >= 84034));
    const inspected = await inspectMediaSource({ size, slice(start, end) {
      reads.push([start, end]);
      return { async arrayBuffer() { const bytes = await at(start, end - start); return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); } };
    } }, "aiff");
    const payloadStart = audio.start, payloadEnd = audio.start + audio.length;
    assert.ok(reads.every(([start, end]) => end <= payloadStart || start >= payloadEnd));
    assert.ok(reads.every(([start, end]) => frames.every(frame => end <= frame.start || start >= frame.start + frame.length)));
    assert.equal(inspected.inspectedBytes, reads.reduce((total, [start, end]) => total + end - start, 0));
    assert.ok(inspected.inspectedBytes <= 160);
    return { size, id3, audio, frames, inspected, reads };
  } finally { await handle.close(); }
}

async function observeLeadingInspector(file, extension, version, hasArtwork) {
  const handle = await open(file, "r"), reads = [];
  try {
    const { size } = await handle.stat();
    async function at(offset, length) {
      assert.ok(length > 0 && length <= 4096 && offset >= 0 && offset <= size - length);
      const bytes = Buffer.alloc(length);
      assert.equal((await handle.read(bytes, 0, length, offset)).bytesRead, length);
      return bytes;
    }
    const tag = await at(0, 10);
    assert.equal(tag.toString("ascii", 0, 3), "ID3"); assert.equal(tag[3], version); assert.equal(tag[5], 0);
    const syncSize = bytes => bytes.reduce((n, b) => { assert.ok(b < 128); return n * 128 + b; }, 0);
    const audioAt = 10 + syncSize(tag.subarray(6));
    assert.ok(audioAt >= 20 && audioAt + 4096 < size);
    const frames = [];
    for (let offset = 10; offset + 10 <= audioAt;) {
      assert.ok(frames.length < 16);
      const raw = await at(offset, 10);
      if (raw.readUInt32BE(0) === 0) break;
      const length = version === 3 ? raw.readUInt32BE(4) : syncSize(raw.subarray(4, 8));
      const start = offset + 10; assert.ok(length > 0 && length <= audioAt - start);
      frames.push({ id: raw.toString("ascii", 0, 4), start, length }); offset = start + length;
    }
    assert.ok(frames.some(row => row.id === "TIT2"));
    assert.equal(frames.some(row => row.id === "APIC" && row.length >= 84034), hasArtwork);
    const inspected = await inspectMediaSource({ size, slice(start = 0, end = size) {
      end = Math.min(end, size);
      reads.push([start, end]);
      return { async arrayBuffer() { const bytes = await at(start, end - start); return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); } };
    } }, extension);
    assert.equal(inspected.inspectedBytes, reads.reduce((n, [from, to]) => n + to - from, 0));
    assert.ok(reads.every(([start, end]) => frames.every(frame => end <= frame.start || start >= frame.start + frame.length)));
    assert.ok(reads.some(([start]) => start === audioAt));
    assert.ok(reads.filter(([start]) => start < audioAt).every(([start, end]) => end - start === 10));
    assert.ok(inspected.inspectedBytes <= (extension === "mp3" ? 4874 : 874));
    return { size, id3: { audioAt, frames }, inspected, reads };
  } finally { await handle.close(); }
}

async function observeOggInspector(file, extension, codec) {
  const handle = await open(file, "r"), reads = [];
  try {
    const { size } = await handle.stat();
    const readAt = async (start, length) => {
      assert.ok(length > 0 && length <= 66 * 1024 && start >= 0 && start + length <= size);
      const result = Buffer.alloc(length);
      assert.equal((await handle.read(result, 0, length, start)).bytesRead, length);
      return result;
    };
    const prefix = await readAt(0, 1024);
    const key = Buffer.from("METADATA_BLOCK_PICTURE=");
    const offset = prefix.indexOf(key);
    assert.ok(offset > 4);
    const valueStart = offset + key.length;
    const valueEnd = offset + prefix.readUInt32LE(offset - 4);
    assert.ok(valueStart < valueEnd && valueEnd <= prefix.length);
    const inspected = await inspectMediaSource({ size, slice(start = 0, end = size) {
      end = Math.min(size, end);
      reads.push([start, end]);
      return { async arrayBuffer() { const data = await readAt(start, end - start); return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength); } };
    } }, extension);
    assert.equal(inspected.codec.toLowerCase(), codec);
    assert.deepEqual(inspected.metadataSignals.slice(1), ["Ogg text comments declared (values not shown)", "Ogg picture tag declared (not decoded)"]);
    assert.equal(inspected.inspectedBytes, reads.reduce((total, [start, end]) => total + end - start, 0));
    assert.equal(inspected.maximumInspectionBytes, 72123);
    assert.ok(reads.every(([start, end]) => end <= valueStart || start >= valueEnd));
    assert.ok(!JSON.stringify(inspected).includes(oggTitle));
    return { size, reads, inspected, pictureValueExtent: [valueStart, valueEnd] };
  } finally { await handle.close(); }
}

try {
  const disk = await statfs(root); assert.ok(disk.bavail * disk.bsize >= 512 * 1024 ** 2);
  const memory = await inspectStressHostMemory(); assert.ok(memory.safeToStart);
  report.browser = await inspectInstalledChromePin();
  const files = ["scripts/check-aiff-id3-disclosure.mjs", "lib/media-source-inspection.ts", "workers/media-source-inspection.worker.ts",
    "app/converter/ConverterApp.tsx", artwork];
  if (oggComments) files.push("lib/ogg-comment-inspection.ts", ...oggFixtures.map(([, , file]) => `fixtures/media/${file}`));
  for (const source of files) report.sourcePins[source] = sha(await readFile(path.join(root, source)));
  runtime = await createOwnedRuntimeScratch(oggComments ? "ogg-comments-" : leadingAudio ? "leading-audio-id3-disclosure-" : "aiff-id3-disclosure-");
  report.executedHead = (await command("git", ["rev-parse", "HEAD"])).trim();
  if (oggComments) for (const [extension, codec, filename] of oggFixtures) {
    const file = path.join(root, "fixtures/media", filename);
    const raw = JSON.parse(await command("ffprobe", ["-v", "error", "-show_streams", "-of", "json", file]));
    const audio = raw.streams.filter(s => s.codec_name === codec && s.codec_type === "audio");
    assert.equal(audio.length, 1);
    assert.equal(audio[0].tags.title, oggTitle);
    const pictures = raw.streams.filter(s => s.codec_name === "png" && s.disposition.attached_pic === 1);
    assert.equal(pictures.length, 1);
    assert.deepEqual([pictures[0].width, pictures[0].height], [64, 64]);
    const proof = await observeOggInspector(file, extension, codec);
    report.cases.push({ extension, codec, fixture: `fixtures/media/${filename}`, sha256: await digestFile(file),
      independentlyVerifiedTitle: true, independentlyVerifiedAttachedPng: { width: 64, height: 64 }, ...proof });
  }
  const fixturePlan = oggComments ? [] : leadingAudio ? [["mp3", "mp3", 3], ["mp3", "mp3", 4], ["aac", "aac", 4]] :
    [["aiff", "pcm_s16be", 3], ["aifc", "pcm_s16le", 4]];
  for (const [extension, codec, version] of fixturePlan) {
    const file = path.join(runtime.directory, `test-input-v${version}.${extension}`);
    const withArt = extension !== "aac";
    const outFormat = leadingAudio ? extension === "aac" ? "adts" : "mp3" : "aiff";
    await command("ffmpeg", ["-v", "error", "-nostdin", "-n", "-f", "lavfi", "-i", "sine=frequency=997:sample_rate=48000:duration=4",
      ...(withArt ? ["-i", path.join(root, artwork), "-map", "0:a:0", "-map", "1:v:0"] : ["-map", "0:a:0"]),
      "-c:a", extension === "mp3" ? "libmp3lame" : codec,
      ...(withArt ? ["-c:v", "copy", "-disposition:v:0", "attached_pic"] : []),
      ...(outFormat === "mp3" ? [] : ["-write_id3v2", "1"]),
      ...(outFormat === "adts" ? [] : ["-id3v2_version", String(version)]),
      "-metadata", "title=" + title, "-metadata", "artist=Synthetic artist", "-f", outFormat, file]);
    const raw = JSON.parse(await command("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", file]));
    assert.equal(raw.streams.filter(x => x.codec_name === codec).length, 1);
    assert.equal(raw.streams.filter(x => x.codec_name === "png" && x.disposition.attached_pic === 1).length, withArt ? 1 : 0);
    assert.equal(raw.format.tags.title, title);
    const proof = leadingAudio ? await observeLeadingInspector(file, extension, version, withArt) : await observeBoundedInspector(file, version);
    assert.ok(proof.inspected.metadataSignals.includes("ID3 text frames (values not read)"));
    assert.equal(proof.inspected.metadataSignals.includes("ID3 artwork frame (not decoded)"), withArt);
    assert.ok(!JSON.stringify(proof.inspected).includes(title));
    report.cases.push({ extension, codec, version, sha256: await digestFile(file), independentlyVerifiedTextAndPngAttachment: withArt,
      ...(leadingAudio ? { independentlyVerifiedTitle: true, attachedPngPresent: withArt } : {}), ...proof });
  }

  const port = await new Promise((resolve, reject) => { const socket = createServer(); socket.once("error", reject);
    socket.listen(0, "127.0.0.1", () => { const address = socket.address(); socket.close(error => error ? reject(error) : resolve(address.port)); }); });
  server = await startOwnedProductionTestServer({ root, directory: runtime.directory, env: runtime.env, port });
  context = await chromium.launchPersistentContext(path.join(runtime.directory, "profile"), {
    executablePath: report.browser.launcher.path, headless: true, env: runtime.env, serviceWorkers: "block",
  });
  const session = await context.browser().newBrowserCDPSession();
  try {
    const rows = (await session.send("SystemInfo.getProcessInfo")).processInfo.filter(row => row.type === "browser");
    assert.equal(rows.length, 1); identity = await queryProcessIdentity(Number(rows[0].id)); assert.ok(identity);
  } finally { await session.detach(); }
  await context.route("**/*", route => {
    const request = route.request();
    report.network.requests++;
    if (!request.url().startsWith(server.baseURL + "/") || request.method() !== "GET" || request.postData() !== null) {
      if (report.network.forbidden.length < 16) report.network.forbidden.push({ method: request.method() });
      return route.abort();
    }
    return route.continue();
  });
  const page = context.pages()[0] ?? await context.newPage();
  const response = await page.goto(`${server.baseURL}/?test=1`); assert.equal(response.status(), 200);
  await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready");
  for (const row of report.cases) {
    const file = oggComments ? path.join(root, row.fixture) : path.join(runtime.directory, `test-input-v${row.version}.${row.extension}`);
    await page.getByTestId("file-input").setInputFiles(file);
    const panel = page.getByTestId("source-inspection");
    if (await panel.getAttribute("open") === null) await panel.locator("summary").click();
    await panel.getByText(row.inspected.container, { exact: true }).waitFor();
    await panel.getByText(row.inspected.metadataSignals.join(", "), { exact: true }).waitFor();
    const formatBytes = new Intl.NumberFormat("en-US");
    await panel.getByText(`${formatBytes.format(row.inspected.inspectedBytes)} bytes (max ${formatBytes.format(row.inspected.maximumInspectionBytes)})`, { exact: true }).waitFor();
    assert.ok(!(await panel.textContent()).includes(oggComments ? oggTitle : title));
    assert.equal(await page.evaluate(() => window.__WITHIN_TEST__.getState().jobState), "idle");
    assert.equal(await digestFile(file), row.sha256);
    row.uiExactWorkerSignalsAndReadCount = true;
  }
  assert.deepEqual(report.network.forbidden, []);
  assertInstalledChromePinsEqual(report.browser, await inspectInstalledChromePin());
  for (const [file, digest] of Object.entries(report.sourcePins)) assert.equal(sha(await readFile(path.join(root, file))), digest);
  report.status = oggComments ? "passed-ogg-comment-declarations-in-production-source-inspector" : leadingAudio ?
    "passed-leading-audio-id3-declarations-in-production-source-inspector" : "passed-aiff-id3-declarations-in-production-source-inspector";
} catch (error) { report.status = "failed-not-acceptance"; report.failures.push(String(error.stack ?? error).slice(0, 4096)); process.exitCode = 1; }
finally {
  try {
    await finishOwnedCleanup([async () => {
      await context?.close();
      if (identity) { report.browserCleanup = await observeOwnedProcessExit(identity); assert.equal(report.browserCleanup.status, "owned-identity-absent"); }
    }, async () => { if (server) { report.serverCleanup = await server.close(); assert.ok(report.serverCleanup.ownedRootAbsent); } }]);
    if (runtime) { await runtime.close(); await assert.rejects(access(runtime.directory), { code: "ENOENT" }); report.ownedRuntimeRemoved = true; }
  } catch (error) { report.status = "failed-not-acceptance"; report.failures.push(String(error.stack ?? error).slice(0, 4096)); process.exitCode = 1; }
  report.finishedAt = new Date().toISOString();
  const file = `evidence/${report.startedAt.replaceAll(/[:.]/g, "-")}-${oggComments ? "ogg-comment" : leadingAudio ? "leading-audio-id3" : "aiff-id3"}-declarations.json`;
  await writeFile(path.join(root, file), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ file, status: report.status, cases: report.cases.map(row => ({ extension: row.extension, reads: row.inspected.inspectedBytes,
    ui: row.uiExactWorkerSignalsAndReadCount })), failures: report.failures }));
}
