import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { replay } from "./lib/mkv-iso-clock-replay.mjs";
import { checkedReleaseSave } from "./lib/mkv-iso-release-evidence.mjs";

const root = new URL("../", import.meta.url);
const sha = data => createHash("sha256").update(data).digest("hex");
export const id = "mkv-to-mp4-avc";

export async function checkedSeries(refs, published, slot = false) {
  const [primary, recovery] = await Promise.all(refs.map(([file, pin]) => replay(file, pin)));
  const baseline = await replay("evidence/2026-12-21T10-27-12-562Z-mkv-avc-mp4.json", "fc4f4c3dd4d2ffb965559c7d1158c08aabbbb80c36c6c893b036d9e52d23f22a");
  for (const [index, report] of [primary, recovery].entries()) {
    const phase = index ? "recovery" : "stress";
    assert.equal(report.status, "passed-" + (published ? "release" : "private") + "-mkv-avc-mp4-" + phase);
    assert.ok(report.avcMp4 && report.staged.avcMp4);
    assert.equal(report.conversions, 3);
    assert.deepEqual(report.failures, []);
    assert.deepEqual(report.inputs, baseline.inputs);
    assert.deepEqual(report.staged.build.files, baseline.staged.build.files);
    assert.deepEqual(report.pageErrors, []);
    assert.equal(report.served.length, 2);
    if (published) {
      assert.ok(report.staged.directReleaseAssets);
      const manifest = await readFile(new URL("public/engines/mkv-avc-mp4/build-manifest.json", root));
      assert.equal(sha(manifest), report.staged.pin);
      assert.deepEqual(JSON.parse(manifest), report.staged.build);
    }
    for (const asset of report.served) {
      const expected = baseline.staged.build.files[asset.relative.split("/").at(-1)];
      assert.ok(asset.securityHeadersVerified && report.engineRequests.includes("/" + asset.relative));
      assert.deepEqual({ bytes: asset.bytes, sha256: asset.sha256 }, expected);
      if (published) {
        assert.match(asset.relative, /^engines\/mkv-avc-mp4\/within-mkv-avc-mp4\.(wasm|mjs)$/);
        assert.equal(sha(await readFile(new URL("public/" + asset.relative, root))), expected.sha256);
      }
    }
    for (const j of report.jobs) assert.equal(j.id, id);
  }
  assert.deepEqual(recovery.stressReference, { file: refs[0][0], digest: refs[0][1] });
  assert.deepEqual(primary.sourcePins, recovery.sourcePins);
  assert.deepEqual(primary.browser, recovery.browser);
  assert.notEqual(primary.browserBirth.createdAt, recovery.browserBirth.createdAt);
  assert.deepEqual(primary.jobs.map(j => j.round), [1,2,3]);
  assert.deepEqual(recovery.jobs.map(j => j.action), ["fresh","cancel","save","reject","save"]);
  assert.deepEqual(recovery.jobs.map(j => j.state), ["complete","cancelled","complete","error","complete"]);
  assert.ok(recovery.jobs[1].acknowledged >= 1048576);
  assert.match(recovery.jobs[3].error, /destination rejected a bounded write/i);
  const project = (j, report) => {
    const row = { action: j.action, state: j.state, incrementalPrivateMiB: j.memory.incrementalPrivateMiB,
      cleanupAboveIdleMiB: j.cleanupAboveIdleMiB, removed: j.outputRemoved, validSamples: j.memory.validSamples,
      activeOnlyMiB: (j.memory.peak.privateBytes - report.loaded.privateBytes) / 1048576, wallMs: j.end - j.start };
    if (slot) {
      const t = j.metrics.mkvOutputTransfer, p = t.pipeline;
      assert.ok(report.sourcePins["workers/mkv-output-pipeline.ts"] && report.sourcePins["workers/mkv-corrected-direct-output.ts"]);
      assert.equal(t.strategy, "copy");
      assert.ok(!t.borrowedBytes && !t.slotWorker);
      assert.deepEqual(t.avcSlot, {capacityBytes:262144, allocations:1, released:true});
      assert.deepEqual([j.metrics.pendingOperations, j.metrics.queuedBytes, j.metrics.peakPendingOperations], [0,0,1]);
      assert.ok(j.metrics.peakQueuedBytes > 0 && j.metrics.peakQueuedBytes <= 262144);
      assert.ok(p.submitted > 0 && p.completed <= p.submitted);
      if (j.state === "complete") {
        assert.equal(p.submitted,p.completed);
        assert.equal(p.completedBytes,j.metrics.outputBytes);
        assert.equal(t.copiedBytes,p.completedBytes);
        assert.ok(p.readsDuringWrite > 0);
      }
      Object.assign(row,{slotBytes:t.avcSlot.capacityBytes, slotAllocations:t.avcSlot.allocations,
        slotReleased:t.avcSlot.released, writesSubmitted:p.submitted, writesAcknowledged:p.completed,
        acknowledgedBytes:p.completedBytes, readsDuringWrite:p.readsDuringWrite});
    }
    if (j.state === "complete")
      return { ...row, ...checkedReleaseSave(report.inputs[0], j, baseline.jobs[0], report === primary || j.action === "fresh") };
    assert.ok(j.emptyOrAbsent && j.outputRemoved);
    assert.deepEqual([j.metrics.pendingOperations, j.metrics.queuedBytes], [0,0]);
    const v = j.metrics.mkvInputLifecycle;
    assert.ok(v.opened > 0 && v.opened === v.released && !v.releaseFailures);
    return row;
  };
  const runs = primary.jobs.map(j => project(j, primary)), additional = recovery.jobs.map(j => project(j, recovery));
  return { profileId: id, source: { bytes: Number(primary.inputs[0].facts.format.size), sha256: primary.inputs[0].sha256 },
    limitMiB: 250, passed: true, runs, additional, browser: primary.browser.version, references: refs,
    incrementalPrivateMiB: Math.max(...[...runs, ...additional].map(j => j.incrementalPrivateMiB)),
    checks: { processTreePrivateMemory: true, repeatableOutputHash: true, pendingOperations: true, queuedBytes: true,
      readChunkBytes: true, writeChunkBytes: true, wasmMemoryBytes: true, cleanupRecovery: true },
    headless: true, directDirectoryAdapter: true, publishedAssets: published,
    scope: "H.264 + AAC Matroska packet copy to MP4. No HEVC, multi-GB, native-dialog or re-encoding claim." };
}

export const stem = "2026-12-21T10-37-40-091Z-mkv-to-mp4-avc-stress";
export const slotStem = "2026-12-21T11-35-50-987Z-mkv-to-mp4-avc-stress";
export const slotRefs = [
  ["evidence/2026-12-21T11-35-50-987Z-mkv-avc-mp4.json", "fd63727c41982e1142b96397d314e6830df60c3890366200e69cb31778e6d498"],
  ["evidence/2026-12-21T11-38-21-334Z-mkv-avc-mp4.json", "b909bcdb791220cfd1f7aae12fb1e137f8d1a2a4a4e339386fc2322b89e52e12"],
];
export const privateRefs = [
  [
    "evidence/2026-12-21T10-27-12-562Z-mkv-avc-mp4.json",
    "fc4f4c3dd4d2ffb965559c7d1158c08aabbbb80c36c6c893b036d9e52d23f22a"
  ],
  [
    "evidence/2026-12-21T10-30-21-462Z-mkv-avc-mp4.json",
    "57f1f6ac6fb9d9c9d2b1078f000f5ddc9f3824877f612819fec7be9b6bb70e81"
  ]
];
export const refs = [
  ["evidence/2026-12-21T10-37-40-091Z-mkv-avc-mp4.json", "44e41027be4d56fdb1a6b04f7a308039ca192402817c57249b602d1a5b00539b"],
  ["evidence/2026-12-21T10-40-14-612Z-mkv-avc-mp4.json", "92b228861ccbea4ffd8333e6c3a0df8bbcb78e6b1612df0907629ec16a9f11ff"],
];

export function render(report) {
  const rows = [...report.runs, ...report.additional];
  const columns = ["action", "state", "sourceBytes", "outputBytes", "wallMs", "elapsedMs", "incrementalPrivateMiB",
    "activeOnlyMiB", "cleanupAboveIdleMiB", "peakQueuedBytes", "peakPendingOperations", "validSamples"];
  if (rows[0].slotBytes) columns.push("slotBytes","slotAllocations","slotReleased","writesSubmitted","writesAcknowledged","acknowledgedBytes","readsDuringWrite");
  const csv = [columns.join(","), ...rows.map(row => columns.map(k => row[k] ?? "").join(","))].join("\n") + "\n";
  const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Within · H.264 MKV to MP4</title>
<style>body{max-width:65rem;margin:3rem auto;padding:0 1rem;color:#16334a;font:16px/1.6 system-ui}
h1{line-height:1.15}section{overflow:auto}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td{padding:.55rem;text-align:left;border-bottom:1px solid #bbd6df}meter{width:100%;accent-color:#067568}
a{color:#076460}</style>
<main><p>Within · Chrome ${report.browser} · Windows · Headless</p>
<h1>H.264 MKV to MP4 with AAC audio</h1>
<p>Lossless stream copy · 163,327,853 bytes in · 163,338,156 bytes out · 1,800 video packets and 3,376 stereo AAC packets.
The MP4 edit list retains a 1,024-sample audio skip. Six verified saves. No HEVC, multi-gigabyte, re-encoding or native-dialog claim.</p>
<h2>Full browser memory</h2>
<p>Each bar shows peak private memory above stable blank Chrome, on a 0–250 MiB scale.
Cleanup compares with the loaded site instead, maximum 96 MiB. Rows 1–3 share a session;
row 4 starts a new browser. Rows 5 and 7 intentionally interrupt the writer.</p>
<section><table><thead><tr><th>Job</th><th>State</th><th>Engine s</th><th>Wall s</th><th>Peak MiB</th>
<th>0 to 250 MiB</th><th>Cleanup MiB</th><th>Samples</th></tr></thead><tbody>
${rows.map((j,i) => `<tr><td>${i+1} · ${j.action}</td><td>${j.state}</td><td>${j.elapsedMs ? (j.elapsedMs/1000).toFixed(3) : "—"}</td>
<td>${(j.wallMs/1000).toFixed(3)}</td><td>${j.incrementalPrivateMiB.toFixed(3)}</td>
<td><meter max="250" value="${j.incrementalPrivateMiB}"></meter></td><td>${j.cleanupAboveIdleMiB.toFixed(3)}</td>
<td>${j.validSamples}</td></tr>`).join("\n")}</tbody></table></section>
<p>Wall time is click to observed terminal state. Independent validation and cleanup are excluded.
One 256 KiB read and one bounded write at a time. Fixed 32 MiB WebAssembly heap.</p>${rows[0].slotBytes ?
  "<p>One 256 KiB output slot per job. Input may overlap a pending write; the same slot cannot be reused before acknowledgement. All slots released.</p>" : ""}
<p>${report.references.map(([file]) => `<a href="${file.slice(9)}">${file.slice(9)}</a>`).join(" · ")}</p></main></html>\n`;
  return { json: JSON.stringify(report, null, 2) + "\n", csv, html };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = render(await checkedSeries(slotRefs, true, true));
  assert.ok(process.argv[2] === "--write" || process.argv[2] === "--check");
  for (const [extension, data] of Object.entries(files)) {
    const target = new URL("evidence/" + slotStem + "." + extension, root);
    if (process.argv[2] === "--write") await writeFile(target, data, { flag: "wx" });
    else assert.equal(await readFile(target, "utf8"), data);
  }
  console.log(slotStem, sha(files.json), JSON.parse(files.json).incrementalPrivateMiB);
}
