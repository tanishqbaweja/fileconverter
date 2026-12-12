import "./lib/hidden-unit-subprocesses.mjs";
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createReadStream } from "node:fs";
import { access, readFile, readdir, stat, statfs, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { inspectStressHostMemory } from "./lib/host-memory-preflight.mjs";
import { createOwnedRuntimeScratch } from "./lib/owned-runtime-scratch.mjs";
import { makeNormalProfileMemoryRecipe } from "./lib/normal-profile-memory-recipe.mjs";
import { inspectInstalledChromePin, assertInstalledChromePinsEqual } from "./lib/installed-chrome-pin.mjs";

assert.equal(process.platform, "win32");
assert.equal(process.argv.length, 2, "This checks one exact published route and fixture");
const root = path.resolve(import.meta.dirname, "..");
const old = JSON.parse(await readFile(path.join(root, "evidence/mp4-to-avi-current-chrome-optimization-2026-09-21.json"), "utf8"));
const source = await readFile(path.join(root, "scripts/memory-profile.mjs"), "utf8");
const runtime = await createOwnedRuntimeScratch("mp4-avi-normal-");
const stamp = path.basename(runtime.directory);
const reportDirectory = path.join(root, "outputs", "reports", stamp);
const exec = promisify(execFile);
const hidden = { cwd: root, env: runtime.env, windowsHide: true, timeout: 180000, maxBuffer: 2 * 1024 * 1024 };
const runtimeRelativePath = path.relative(root, runtime.directory);
const receipt = { route: "mp4-to-avi", mode: "direct-handle", repeats: 3, scope: "current normal-service Chrome same-session regression, not new whole-goal or native picker acceptance",
  reportDirectory: path.relative(root, reportDirectory), runtimeRelativePath, protectedOriginalUnchanged: false, scratchRemoved: false };
let browserRun = false, testError;
const hash = async file => {
  const h = createHash("sha256"); for await (const chunk of createReadStream(file)) h.update(chunk);
  return h.digest("hex");
};
const hashProtected = async () => {
  const original = path.join(root, "test.mkv");
  assert.equal((await stat(original)).size, 2958573265);
  assert.equal(await hash(original), "31f36695b5b44c62125a9e4264e84dc085accd21c02cc3487aae597f54b9db34");
};
try {
  const disk = await statfs(runtime.directory);
  assert.ok(Number(disk.bavail) * Number(disk.bsize) >= 2 * 1024 ** 3, "2 GiB repository disk preflight");
  receipt.host = await inspectStressHostMemory();
  assert.equal(receipt.host.safeToStart, true, "Minimum host memory preflight failed");
  await hashProtected();
  receipt.browser = await inspectInstalledChromePin();
  const candidate = makeNormalProfileMemoryRecipe(source, root, runtime.directory);
  const driver = path.join(runtime.directory, "normal-memory-driver.mjs");
  await writeFile(driver, candidate.generated, { flag: "wx" });
  await exec(process.execPath, ["--check", driver], hidden);
  receipt.driver = { baseSha256: candidate.baseSha256, generatedSha256: candidate.generatedSha256, editCount: candidate.editCount };

  // Regenerate only the exact historical source under the owned parent. Native
  // FFmpeg prepares inputs and validates outputs, never runs the conversion.
  const generator = await readFile(path.join(root, "scripts/generate-compatible-avi-stress-fixture.mjs"), "utf8");
  const projectBinding = 'const projectRoot = path.resolve(\n  path.dirname(fileURLToPath(import.meta.url)),\n  "..",\n);';
  const fixtureBinding = 'const fixtureRoot = path.join(projectRoot, "fixtures", "stress", "media");';
  assert.equal(generator.split(projectBinding).length, 2);
  assert.equal(generator.split(fixtureBinding).length, 2);
  const generated = generator.replace(projectBinding, () => `const projectRoot = ${JSON.stringify(root)};`)
    .replace(fixtureBinding, () => `const fixtureRoot = ${JSON.stringify(runtime.directory)};`);
  const fixtureGenerator = path.join(runtime.directory, "avi-fixture-generator.mjs");
  await writeFile(fixtureGenerator, generated, { flag: "wx" });
  await exec(process.execPath, [fixtureGenerator, "mp4"], hidden);
  const fixture = path.join(runtime.directory, "mpeg4-mp3-avi-copy-128m.mp4");
  const manifest = JSON.parse(await readFile(fixture + ".json", "utf8"));
  assert.equal(manifest.bytes, old.stressSource.bytes);
  assert.equal(manifest.sha256, await hash(fixture));
  for (const [prefix, stream] of [["video", old.stressSource.video], ["audio", old.stressSource.audio]]) {
    assert.equal(manifest[prefix + "PacketSha256"], stream.packetSha256);
    assert.equal(manifest[prefix + "PacketCount"], stream.packets);
  }
  receipt.fixture = { bytes: manifest.bytes, sha256: manifest.sha256, exactHistoricalContainer: manifest.sha256 === old.stressSource.sha256,
    videoPacketSha256: manifest.videoPacketSha256, audioPacketSha256: manifest.audioPacketSha256 };
  await exec(process.execPath, ["scripts/run-vinext.mjs", "build"], hidden);
  browserRun = true;
  // Native commands above are individually capped. Do not inherit that cap
  // into the browser driver: validation of three outputs plus browser cleanup
  // can exceed it after all measurements and correctness checks have passed.
  const child = spawn(process.execPath, [driver, fixture, "mp4-to-avi"], {
    cwd: root, windowsHide: true, env: { ...runtime.env, WITHIN_DESTINATION_MODE: "direct-handle", WITHIN_RUN_COUNT: "3" },
    stdio: ["ignore", "inherit", "inherit"],
  });
  const [code, signal] = await once(child, "close");
  receipt.driverExitCode = code;
  receipt.driverSignal = signal;
  const reportNames = (await readdir(reportDirectory)).filter(name => name.endsWith(".json"));
  assert.equal(reportNames.length, 1);
  receipt.report = path.relative(root, path.join(reportDirectory, reportNames[0]));
  receipt.reportSha256 = await hash(path.join(root, receipt.report));
  assertInstalledChromePinsEqual(receipt.browser, await inspectInstalledChromePin());
  assert.equal(code, 0, "Profiler did not pass; retain the original gate result");
} catch (error) {
  testError = error;
  receipt.error = String(error.message).slice(0, 1024);
} finally {
  // The profile, generated fixture and any browser-produced file all live under
  // this verified parent. Never blindly sweep when a helper's exit is unknown.
  try {
    if (browserRun) {
      const terminal = JSON.parse(await readFile(path.join(runtime.directory, "cleanup.json"), "utf8"));
      receipt.cleanup = terminal;
      assert.ok(terminal.browserAbsent && terminal.serverAbsent && terminal.monitorAbsent, "Some owned processes remain unverified");
    }
    await runtime.close();
    await assert.rejects(access(runtime.directory), { code: "ENOENT" });
    receipt.scratchRemoved = true;
    await hashProtected();
    receipt.protectedOriginalUnchanged = true;
  } catch (error) { receipt.cleanupError = String(error.message).slice(0, 1024); testError ??= error; }
}
console.log("AVI_NORMAL_RECHECK:" + JSON.stringify(receipt));
if (testError) process.exitCode = 1;
