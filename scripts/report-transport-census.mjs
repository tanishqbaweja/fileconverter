// Replay one failed 50 ms trial from raw records. No new browser or media.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { replayTransport, jobsIn } from "./lib/mkv-transport-replay.mjs";
import { replayChromiumBurstRoles, sameChromiumBirth } from "./lib/replay-chromium-burst-role.mjs";
import { censusSource } from "./lib/windows-memory-census-source.mjs";

const args = process.argv.slice(2);
const check = args.includes("--check"), buffered = args.includes("--buffered");
assert.deepEqual(args, [...(check ? ["--check"] : []), ...(buffered ? ["--buffered"] : [])]);
const prefix = buffered ? "evidence/2026-12-21T05-27-52-815Z-mpeg-ts-native-buffered" :
  "evidence/2026-12-21T05-09-53-140Z-mpeg-ts-census";
const digest = buffered ? "6d951b40595ea2c64bbff66d180ff49bef9670a15633a3c0efb72f944ff0f955" :
  "af1dd2f8c512609eaec34e84ba8617bc91044211598d348b069f48ba01017b0c";
const r = await replayTransport(prefix, digest);
const root = path.resolve(import.meta.dirname, "..");
const raw = gunzipSync(await readFile(path.join(root, r.archive.file)), { maxOutputLength: 32 * 1048576 });
const rows = JSON.parse(raw);
assert.equal(r.status, "failed-original-mpeg-ts");
assert.equal(jobsIn(r).length, 1);
assert.equal(r.conversions, 0);
assert.equal(r.observer.generatedSha256, (await censusSource()).generatedSha256);
assert.equal(r.privateBuild.sourceDigest, "c02de0ab78c1899862ab4a74191512f77528dce752892da9484bee03221533e0");
const [job] = jobsIn(r);
const { peak } = job.memory;
const roles = replayChromiumBurstRoles(r.burstRoleWitness, rows);
const largest = peak.processes.reduce((a, b) => a.privateBytes > b.privateBytes ? a : b);
const role = roles.find(item => sameChromiumBirth(item, largest));
assert.equal(role?.role, "on_device_model.mojom.OnDeviceModelService");
const MiB = 1048576;
const elapsed = row => (Date.parse(row.timestamp) - job.start) / 1000;
const active = rows.filter(s => Date.parse(s.timestamp) >= job.start && Date.parse(s.timestamp) <= job.end);
assert.ok(rows.every(s => s.processes && s.privateBytes > 0));
const over = active.filter(s => s.privateBytes - r.blank.privateBytes > 250 * MiB);
assert.deepEqual([rows.length, active.length, over.length], buffered ? [3025, 2453, 14] : [2991, 2485, 11]);
assert.equal(peak.privateBytes - r.blank.privateBytes, (buffered ? 403.88671875 : 426.25) * MiB);
assert.equal(largest.privateBytes, (buffered ? 284.91796875 : 285.74609375) * MiB);
const m = job.terminalMetrics;
assert.equal(job.cleanup.terminalState, "cancelled");
assert.deepEqual([m.queuedBytes, m.pendingOperations, m.mkvInputLifecycle.opened, m.mkvInputLifecycle.released], [0, 0, 4, 4]);
assert.deepEqual(m.transportWrites, buffered
  ? { capacityBytes: 262144, nativeWrites: 9978, destinationWrites: 9978, acknowledgedBytes: 2615672832 }
  : { capacityBytes: 262144, nativeWrites: 466778, destinationWrites: 9443, acknowledgedBytes: 2321565752 });
const fmt = v => v.toFixed(3);
const serviceBytes = s => s.processes.find(p => sameChromiumBirth(p, largest))?.privateBytes;
const csv = ["sequence,time_from_click_s,tree_private_bytes,tree_rss_bytes,over_blank_bytes,over_idle_bytes,model_service_bytes_when_present",
  ...active.map(s => [s.sequence, fmt(elapsed(s)), s.privateBytes, s.rssBytes,
    s.privateBytes - r.blank.privateBytes, s.privateBytes - r.loaded.privateBytes, serviceBytes(s) ?? ""].join(","))].join("\n") + "\n";
// Include an expanded final second so the short-lived event is visible.
function graph(seconds) {
  const end = elapsed(active.at(-1)), start = Math.max(0, end - seconds);
  const visible = active.filter(s => elapsed(s) >= start);
  const x = s => fmt(60 + 815 * (elapsed(s) - start) / (end - start));
  const y = mib => fmt(248 - mib * 0.5);
  const plot = (points, value, color) =>
    '<polyline fill="none" stroke-width="2" stroke="' + color + '" points="' +
      points.map(s => [x(s), y(value(s))].join(",")).join(" ") + '"/>';
  return `<svg role="img" aria-label="Full tree over blank and model service private memory" viewBox="0 0 900 280">
<path d="M60 248H875 M60 123H875" stroke="#ac4837" stroke-dasharray="5 3"/>
<text x="12" y="127">250</text><text x="30" y="248">0</text>
<text x="60" y="269">${fmt(start)} s</text><text x="875" y="269" text-anchor="end">${fmt(end)} s</text>
${plot(visible, s => (s.privateBytes - r.blank.privateBytes) / MiB, "#065f83")}
${plot(visible.filter(s => serviceBytes(s) !== undefined), s => serviceBytes(s) / MiB, "#b66906")}
</svg>`;
}
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>MKV → MPEG-TS • Windows census</title>
<style>body{font:16px/1.6 system-ui;color:#172637;max-width:950px;margin:36px auto;padding:0 20px}
svg{width:100%;background:#f3f7f8}a{color:#065f83}h2{margin-bottom:5px}</style>
<h1>MKV → MPEG-TS · cancelled at ${fmt(job.memory.incrementalPrivateMiB)} MiB</h1>
<p>Windows Chrome 159, private pre-limit production build. ${buffered ? "The fixed 24 MiB native buffering trial (9,978 AVIO calls, 9,978 writes)" : "The first of three planned saves"}
stopped after ${m.transportWrites.acknowledgedBytes.toLocaleString("en-US")} bytes were acknowledged. No completed file or speed claim.</p>
<p><strong style="color:#065f83">Blue:</strong> all Chrome private memory minus the original stable blank.
<strong style="color:#b66906">Amber:</strong> model service private memory while observed, already included in blue.
Dashed red: 250 MiB limit. Times from click.</p>
<h2>All ${active.length.toLocaleString("en-US")} active samples · MiB</h2>${graph(Infinity)}
<h2>Last second · MiB</h2>${graph(1)}
<p>The largest process at peak was Chrome’s on-device model service (${fmt(largest.privateBytes / MiB)} MiB), PID ${largest.pid}.
Birth ${largest.creationFileTime} matched observations ${role.nativeBefore} and ${role.nativeAfter} around the CDP reply.
It was born ${fmt((Date.parse(largest.createdAt) - Date.parse(r.browserBirth.createdAt)) / 1000)} s after Chrome.
No service was disabled or removed from the calculation.</p>
<p>${rows.length.toLocaleString("en-US")} full-session samples, zero gaps. Blank ${fmt(r.blank.privateBytes / MiB)} MiB;
loaded ${fmt(r.loaded.privateBytes / MiB)} MiB; peak ${fmt(peak.privateBytes / MiB)} MiB;
cleanup +${fmt(job.cleanupAboveIdleMiB)} MiB above loaded. ${over.length} over-limit samples.
4/4 readers released. Output and scratch removed. Original MKV unchanged.</p>
<p><a href="${path.basename(prefix)}.json">Full report</a> · <a href="${path.basename(prefix)}.csv">Active samples</a></p>
</html>\n`;
for (const [ext, text] of Object.entries({ html, csv })) {
  const name = path.join(root, prefix + "." + ext);
  if (check) assert.equal(await readFile(name, "utf8"), text);
  else await writeFile(name, text, { flag: "wx" });
}
console.log(JSON.stringify({ active: active.length, over: over.length, observed: rows.length, peak: job.memory.incrementalPrivateMiB, role }));
