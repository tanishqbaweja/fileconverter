// Offline replay only. The browser monitor timestamps process samples
// at acquisition, so cancellation peaks count even in delayed batches.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { createGunzip } from "node:zlib";
import { validateNativeBatch } from "./persistent-chromium-memory.mjs";
import { LOSSLESS_NATIVE_LIMITS as limits } from "./lossless-native-memory-journal.mjs";
import { samplePhase } from "./check-mkv-mpeg4-original.mjs";

const MiB = 1048576, round = n => Number(n.toFixed(3));

export async function replayOriginalVideoJournal(r, archivePath) {
  const { fullJob: job, archive, browserBirth, blank } = r;
  assert.ok(archive.complete && archive.replayed && blank.stable && r.loaded.stable);
  const raw = createHash("sha256"), packed = createHash("sha256");
  const input = createReadStream(archivePath, { highWaterMark: limits.readChunkBytes });
  const decoder = createGunzip({ chunkSize: limits.readChunkBytes });
  let total = 0, compressed = 0, seq = 0, carry = "", previous = null;
  let peak = null, rss = null, count = 0, missing = 0, maxGap = 0, before;
  const buckets = new Map();
  let exceeded = 0, firstOverAt = null, highestBeforeLimit = null;
  input.on("error", err => decoder.destroy(err));
  input.on("data", chunk => { packed.update(chunk); compressed += chunk.length; });
  const utf8 = new TextDecoder("utf-8", { fatal: true });
  try {
    for await (const chunk of input.pipe(decoder)) {
      raw.update(chunk); total += chunk.length;
      assert.ok(total <= limits.fileBytes);
      carry += utf8.decode(chunk, { stream: true });
      let end;
      while ((end = carry.indexOf("\n")) >= 0) {
        assert.ok(end < limits.recordBytes);
        const { sample: s, observerCpuMs } = JSON.parse(carry.slice(0, end));
        carry = carry.slice(end + 1);
        seq = validateNativeBatch({ samples: [s], observerCpuMs, overflow: false }, browserBirth.pid, seq);
        const at = Date.parse(s.timestamp);
        assert.ok(at >= (previous ?? at));
        maxGap = Math.max(maxGap, at - (previous ?? at)); previous = at;
        assert.equal(samplePhase(job, at), s.phase);
        if (at < job.start && s.processes) before = s;
        if (s.phase !== "conversion") continue;
        if (!s.processes) { missing++; continue; }
        count++;
        if (s.privateBytes - blank.privateBytes > 250 * MiB) {
          exceeded++;
          firstOverAt ??= at;
        } else if (firstOverAt === null) {
          highestBeforeLimit = Math.max(highestBeforeLimit ?? -Infinity, s.privateBytes);
        }
        if (!peak || s.privateBytes > peak.privateBytes) peak = s;
        if (!rss || s.rssBytes > rss.rssBytes) rss = s;
        const index = Math.floor((at - job.start) / 5000);
        assert.ok(index >= 0 && index < 4400);
        if (!buckets.has(index) || s.privateBytes > buckets.get(index).privateBytes)
          buckets.set(index, { at, privateBytes: s.privateBytes, rssBytes: s.rssBytes });
      }
      assert.ok(carry.length <= limits.recordBytes);
    }
  } finally { input.destroy(); decoder.destroy(); }
  assert.equal(carry + utf8.decode(), "");
  assert.deepEqual([total, raw.digest("hex"), compressed, packed.digest("hex"), seq, maxGap],
    [archive.rawBytes, archive.rawSha256, archive.bytes, archive.sha256, archive.records, archive.maximumGapMs]);
  assert.ok(before && peak && rss);
  assert.deepEqual([count, missing, peak.sequence, peak.privateBytes, rss.sequence, rss.rssBytes],
    [job.memory.validSamples, job.memory.unavailableSamples, job.memory.peak.sequence, job.memory.peak.privateBytes,
      job.memory.rssPeak.sequence, job.memory.peakRssBytes]);
  const delta = bytes => (bytes - blank.privateBytes) / MiB;
  assert.equal(job.memory.incrementalPrivateMiB, delta(peak.privateBytes));
  const birth = p => p.pid + ":" + p.creationFileTime;
  // The system census captures births but does not assign optional CDP
  // role labels. Preserve the recorded type (including unknown) and every
  // process in the totals. Never substitute inferred process roles.
  const census = r.observer.backend === "SystemProcessInformation-x64";
  if (census) {
    assert.equal(r.observer.memoryFormulaChanged, false);
    assert.equal(r.observer.processNameOrSandboxExclusions, false);
    assert.equal(r.observer.sequence, seq);
  }
  const labels = new Map((census ? [] : r.observer.birthTypeCapture.records).map(p => [birth(p), p]));
  const pre = new Map(before.processes.map(p => [birth(p), p.privateBytes]));
  const processes = peak.processes.map(p => {
    const match = labels.get(birth(p));
    const role = match?.status === "classified" ? match.utilitySubtype ?? match.type : p.type;
    return { pid: p.pid, role, privateMiB: round(p.privateBytes / MiB), rssMiB: round(p.rssBytes / MiB),
      atStart: pre.has(birth(p)), changeSinceSelectionMiB: round((p.privateBytes - (pre.get(birth(p)) ?? 0)) / MiB) };
  }).sort((a, b) => b.changeSinceSelectionMiB - a.changeSinceSelectionMiB);
  const rows = [...buckets.values()].map(p => [
    round((p.at - job.start) / 1000), round(delta(p.privateBytes)), round(p.privateBytes / MiB), round(p.rssBytes / MiB),
  ]);
  return { count, missing, peak, rss, delta, processes, rows, exceeded, firstOverAt, highestBeforeLimit };
}
