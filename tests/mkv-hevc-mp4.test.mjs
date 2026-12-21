import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { conversionProfiles } from "../lib/capability-registry.ts";
import { privateHevcSourceProblem } from "../lib/media-conversion-plan.ts";
import { AVC_MP4_ID, HEVC_MP4_ID, privateHevcMp4Preview, requireIsoClock } from "../lib/mkv-iso-clock-qualification.ts";
import { hevcMp4Build } from "../scripts/lib/stage-hevc-mp4.mjs";
import { requireHevcControl } from "../scripts/lib/hevc-mp4-control-evidence.mjs";
import { checkHevcSlot } from "../scripts/lib/check-hevc-mp4.mjs";
import { readHevcMp4Code } from "../scripts/lib/hevc-mp4-cache.mjs";
import { replayRejectedMp4Repeats } from "../scripts/lib/replay-hevc-mov-series.mjs";
import { compareWriters, prefix, render } from "../scripts/report-mkv-hevc-mp4.mjs";

test("HEVC packed saves, recovery, retained over-limit trial and graphs replay without media", async () => {
  const { data, csv } = await compareWriters();
  const read = suffix => readFile(new URL("../" + prefix + suffix, import.meta.url), "utf8");
  assert.deepEqual(data, JSON.parse(await read(".json")));
  assert.equal(csv, await read(".csv"));
  assert.equal(render(data), await read(".html"));
  assert.equal(data.publicApproval, false);
  assert.equal(data.packed.median, 17.528);
  assert.equal(data.packed.maxIncrementalMiB, 175.371);
  assert.equal(data.rows.filter(r=>r.outcome==="saved" && r.acknowledgedWrites===2908).length,5);
  assert.equal(data.rows.filter(r=>r.outcome==="over limit").length,1);
  assert.deepEqual(data.diagnostics.map(t=>t.missing), [0,0,0]);
});

test("failed HEVC MP4 third save counts the entire model service through cancellation", async () => {
  const { report, rejected } = await replayRejectedMp4Repeats();
  assert.deepEqual(rejected, { samples: 915, over: 10, peakMiB: 401.5078125,
    beforeMiB: 142.79296875, modelMiB: 286.0546875 });
  assert.equal(report.jobs[2].metrics.outputBytes, 2689927340);
  assert.equal(report.jobs[2].cleanupAboveIdleMiB, 39.04296875);
});
import { checkHevcMp4Names, matchMp4Control, mp4Original, verifyHevcMp4Original } from "../scripts/lib/hevc-mp4-original-evidence.mjs";

test("full private HEVC MP4 has a fresh complete decode and a replayable Windows census", async () => {
  const { report, replay, names } = await verifyHevcMp4Original(mp4Original.file, mp4Original.pin);
  assert.deepEqual([replay.count, replay.missing, replay.exceeded], [599,0,0]);
  assert.equal(report.fullJob.memory.incrementalPrivateMiB, 138.265625);
  assert.equal(report.fullJob.metrics.outputBytes, 2962295958);
  assert.throws(() => checkHevcMp4Names(report, { ...names, outputSha256: "another-file" }));
  assert.throws(() => checkHevcMp4Names(report, { ...names, physicalIdentity: {} }));
  const next = { ...report, browserBirth: { createdAt: "second session" } };
  assert.equal(matchMp4Control(report, next), report.fullJob);
  assert.throws(() => matchMp4Control(report, report));
  for (const key of ["workers/media-remux.ts","lib/media-conversion-plan.ts","scripts/lib/windows-census-monitor.mjs"])
    assert.throws(() => matchMp4Control(report, { ...next, sourcePins: { ...report.sourcePins, [key]: "changed" } }));
});

test("offline HEVC code requires both original assets, license and exact generated component list", async () => {
  const proof = await hevcMp4Build();
  const { wasm, js } = await readHevcMp4Code(proof);
  assert.deepEqual([wasm.length,js.length], [757012,22848]);
  await assert.rejects(readHevcMp4Code({ ...proof, configComponentsGzipBase64: "invalid" }));
  const changed = structuredClone(proof);
  changed.build.files["within-mkv-hevc-mp4.wasm"].sha256 = "0".repeat(64);
  await assert.rejects(readHevcMp4Code(changed), /within-mkv-hevc-mp4.wasm/);
});

test("HEVC copy cannot replace public AVC or use staging or a remote origin", () => {
  assert.ok(!conversionProfiles.some(p => p.id === HEVC_MP4_ID));
  const avc = conversionProfiles.find(p => p.id === AVC_MP4_ID);
  const preview = privateHevcMp4Preview(avc);
  assert.ok(avc.public);
  assert.deepEqual([preview.id,preview.public,preview.automatedTestStatus,preview.maxTestedBytes],
    [HEVC_MP4_ID,false,"pending",null]);
  const good = ["hevc-mp4","127.0.0.1",HEVC_MP4_ID,"handle"];
  const packed = good.with(0,"hevc-mp4-packed");
  assert.equal(requireIsoClock(...packed),"hevc-mp4-packed");
  for (const [i, value] of [[1,"remote.invalid"],[2,AVC_MP4_ID],[3,"staged-handle"]])
    assert.throws(() => requireIsoClock(...packed.with(i,value)), /Private HEVC MP4/);
  assert.equal(requireIsoClock(...good),"hevc-mp4");
  for (const [i, value] of [[0,undefined],[0,"hevc-mov"],[1,"127.0.0.1.example"],[2,AVC_MP4_ID],
    [2,"mkv-to-mov"],[3,"opfs"],[3,"staged-handle"]])
    assert.throws(() => requireIsoClock(...good.with(i,value)), /Private HEVC MP4/);
});

test("only HEVC and optional AAC are eligible for this packet-copy test", () => {
  const video = {mediaType:"video",codec:"HEVC"}, audio = {mediaType:"audio",codec:"AAC"};
  for (const streams of [[video],[video,audio,audio]]) assert.equal(privateHevcSourceProblem({streams},"MP4"),null);
  for (const streams of [[],[audio],[{...video,codec:"H.264"}],[video,{...audio,codec:"Opus"}]])
    assert.match(privateHevcSourceProblem({streams},"MP4"),/requires HEVC/);
});

test("dual-track HEVC copy has a reproducible build, matching decode and bounded memory", async () => {
  const r = JSON.parse(await readFile(new URL("../evidence/2026-12-21T13-48-17-097Z-mkv-hevc-mp4-dual.json",import.meta.url)));
  assert.deepEqual(r.staged.build, (await hevcMp4Build()).build);
  const proof = await requireHevcControl(r);
  assert.equal(proof.incrementalPrivateMiB,94.62109375);
  const m = structuredClone(r.jobs[0].metrics);
  m.mkvOutputTransfer.avcSlot.allocations++;
  assert.throws(() => checkHevcSlot(m));
  r.sourcePins["workers/media-remux.ts"] = "changed";
  await assert.rejects(requireHevcControl(r),/media-remux/);
});
