// Offline evidence contracts for the rejected experiments at ef5e4880.
// Keep the old launch commands at that revision, not in production.
import assert from "node:assert/strict";
import { mkvProtectedCopy } from "./mkv-protected-copy-contract.mjs";
const MiB = 1048576;

export function checkHevcOutput(probe, bytes, sha256, annexBHash) {
  assert.deepEqual([probe.format.format_name, Number(probe.format.size), probe.streams.length], ["hevc", bytes, 1]);
  const [v] = probe.streams;
  assert.deepEqual([v.codec_type, v.codec_name, v.profile, v.width, v.height, v.pix_fmt, Number(v.nb_read_packets)],
    ["video", "hevc", "Main", 1920, 804, "yuv420p", mkvProtectedCopy.videoPackets]);
  assert.ok(bytes > 2.6e9 && bytes < mkvProtectedCopy.bytes);
  assert.match(sha256, /^[a-f0-9]{64}$/);
  assert.equal(sha256, annexBHash, "Browser file differs from the original video normalized to Annex B");
}

export function hevcWindow(samples, job, blank) {
  const rows = samples.filter(s => Date.parse(s.timestamp) >= job.start && Date.parse(s.timestamp) <= job.end);
  const valid = rows.filter(s => s.processes && Number.isFinite(s.privateBytes));
  const peak = valid.reduce((a, s) => !a || s.privateBytes > a.privateBytes ? s : a, null);
  return { validSamples: valid.length, unavailableSamples: rows.length - valid.length, peak,
    peakRssBytes: peak ? Math.max(...valid.map(s => s.rssBytes)) : null,
    incrementalPrivateMiB: peak ? (peak.privateBytes - blank.privateBytes) / MiB : null };
}
