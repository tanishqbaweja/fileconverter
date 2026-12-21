// Reuse content proofs only for byte-identical source, engine and output.
// No transfer of memory measurements or approval between operating systems.
import assert from "node:assert/strict";
import { lstat, readFile, statfs } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import path from "node:path";
import { loadQualifiedHeaderNativeCache } from "./mkv-header-native-cache.mjs";
import { largeScalingReference, readLargeScalingReference } from "./mkv-large-scaling-reference.mjs";
import { near10GbContentReference, readNear10GbContentReference } from "./mkv-near10gb-content-reference.mjs";
import { MKV_SCALE_NEAR10GB, near10GbFixtureArguments } from "./mkv-near10gb-scaling.mjs";
import { MKV_SCALE_5GB, largeScalingFixtureArguments } from "./mkv-large-scaling.mjs";
import { mkvHevcRegressionFixture } from "./mkv-exact-aac-staged-reference.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const pilot = "evidence/2026-12-21-linux-mkv-pilot.json";
const pilotPin = "8cf76bc5410cc05e425c95d6995512c0d75b591f655e96d29103bfcc962a0abd";
const sha = data => createHash("sha256").update(data).digest("hex");

export async function linuxScalePlan(size) {
  assert.ok(["5gb", "near10gb"].includes(size));
  const verified = await readFile(path.join(root, pilot));
  assert.equal(sha(verified), pilotPin);
  const p = JSON.parse(verified).pilot;
  assert.ok(p.pilotPassed && p.profileRemoved && p.outputRemoved && p.ownedScratchRemoved);
  assert.equal(p.memory.unavailableSamples, 0);
  assert.ok(p.memory.incrementalPrivateMiB <= 250 && p.cleanupAboveLoadedMiB <= 96);
  assert.equal(p.input.pcm, p.output.pcm);
  assert.equal(p.audio.initialSkipSamples, 1024);
  const { proof } = await loadQualifiedHeaderNativeCache(root);
  const near = size === "near10gb";
  const ref = near ? near10GbContentReference : largeScalingReference;
  const check = near ? readNear10GbContentReference : readLargeScalingReference;
  const reference = check(await readFile(path.join(root, ref.file)), proof);
  return { size, pilot, pilotPin, ...reference, ...(near ? MKV_SCALE_NEAR10GB : MKV_SCALE_5GB) };
}

export async function hashLocalFile(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file, { highWaterMark: 262144 })) hash.update(chunk);
  return hash.digest("hex");
}

// The direct worker reports min(actual cumulative reads, file.size).
// File identity is the exact selected length AND both full-file digests.
// A seek reopens the reader: never use the progress counter for file length.
export function verifyScaleSave(plan, report) {
  const { selection: s, metrics: m } = report;
  assert.deepEqual([s.selectedLocalPathCount, s.selectedFileBytes, s.fileMetadataUnchanged, s.contentPayloadsSent],
    [1, plan.sourceBytes, true, 0]);
  assert.equal(report.sourceSha256, plan.sourceSha256);
  assert.equal(report.outputSha256, plan.outputSha256);
  assert.equal(m.outputBytes, plan.outputBytes);
  const life = m.mkvInputLifecycle;
  assert.ok(life.opened > 0 && life.opened === life.released && !life.releaseFailures);
  assert.ok(Number.isSafeInteger(m.mediaReadBytes) && m.mediaReadBytes > 0);
  assert.equal(m.inputBytes, Math.min(plan.sourceBytes, m.mediaReadBytes));
  if (plan.size === "near10gb" && life.opened === 2) {
    assert.ok(m.maxReadChunkBytes > 0 && m.maxReadChunkBytes <= 262144);
    assert.ok(Math.abs(m.mediaReadBytes - plan.sourceBytes) <= m.maxReadChunkBytes);
  } else assert.equal(m.inputBytes, plan.sourceBytes);
}

export async function prepareLinuxScale(plan, file, run, report) {
  const fixture = path.join(root, mkvHevcRegressionFixture.file);
  assert.equal(await hashLocalFile(fixture), mkvHevcRegressionFixture.sha256);
  const disk = await statfs(path.dirname(file));
  report.freeBytes = disk.bavail * disk.bsize;
  assert.ok(report.freeBytes >= plan.requiredDiskBytes, "Insufficient space for one input + one output + margin");
  const mem = await readFile("/proc/meminfo", "utf8");
  report.availablePhysicalKiB = Number(/^MemAvailable:\s+(\d+) kB$/m.exec(mem)?.[1]);
  assert.ok(report.availablePhysicalKiB >= 2 * 1024 ** 2, "Less than 2 GiB available RAM");
  // No native tool sees the destination. Generate only the pinned MKV input.
  const args = plan.size === "5gb" ? largeScalingFixtureArguments : near10GbFixtureArguments;
  const start = Date.now();
  await run("ffmpeg", args(fixture, file), 600000);
  report.generationMs = Date.now() - start;
  const info = await lstat(file);
  assert.ok(info.isFile() && info.size === plan.sourceBytes && info.blocks * 512 >= info.size);
  report.sourceSha256 = await hashLocalFile(file);
  assert.equal(report.sourceSha256, plan.sourceSha256);
}
