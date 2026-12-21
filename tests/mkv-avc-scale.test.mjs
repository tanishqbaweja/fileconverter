import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { scaleProof, renderScale, serviceTrace } from "../scripts/report-mkv-avc-scale.mjs";
import { gunzipSync } from "node:zlib";
import { replay } from "../scripts/lib/mkv-iso-clock-replay.mjs";
import { avcProbeSource } from "../scripts/lib/mkv-avc-mp4-build.mjs";
import test from "node:test";
import { inspectScaleIndex, nearTenPreflight, trialPolicy } from "../scripts/lib/mkv-avc-scale.mjs";
import { AVC_MP4_LIMIT, mkvAvcSizeProblem } from "../lib/mkv-iso-clock-qualification.ts";
import { readArchivedGitSource } from "./helpers/archived-git-source.mjs";

const trialSource = () => readArchivedGitSource("74ed93fa37b28eba09819b8b9ef643ef5d9a0b1d",
  "lib/mkv-iso-clock-qualification.ts").toString();

const read = name => readFile(new URL("../" + name, import.meta.url), "utf8");
const sha = text => createHash("sha256").update(text).digest("hex");
const originalRun = "evidence/2026-12-21T10-53-55-483Z-mkv-avc-mp4";
const originalPin = "44791e47613bb8a97a703472543ad6e7fc51dcccb488be72003ca62531993ee4";
const repair = "evidence/2026-12-21T11-05-38-048Z-mkv-avc-mp4";
test("full corrected 5.39 GB output validates; the second attempt still fails the complete-tree limit", async () => {
  const result = await scaleProof(repair + ".json", "22924ba7afdabc08584547524cc82fb46c72e3ac19261df231417d33c9a6f2cf");
  assert.ok(!result.passed && !result.publicAcceptance);
  assert.deepEqual(result.rows.map(j => [j.state,j.verified,j.valid,j.missing]), [
    ["complete",true,1118,0],["cancelled",false,83,0],
  ]);
  assert.equal(result.rows[0].outputBytes, 5389027555);
  assert.equal(result.outputSha256, "8f757484ba2467b5d0c539832ede351e859c504e0cfca925dbc99717edd8fb7e");
  assert.equal(result.index.fragments, 1590);
  assert.deepEqual(result.index.tracks.map(t => t.above4GiB), [323,323]);
  assert.equal(result.rows[0].peakMiB, 161.06640625);
  assert.equal(result.rows[1].peakMiB, 322.1015625);
  assert.equal(result.burst.throughStop.treeAboveBlankMiB, result.rows[1].peakMiB);
  assert.equal(result.burst.firstOverLimit.treeAboveBlankMiB, 253.75);
  assert.equal(result.burst.wholeSessionAfterStop.treeAboveBlankMiB, 365.05078125);
  assert.equal(result.burst.serviceBornAfterBrowserMs, 180567);
  assert.ok(result.burst.postStopOutsideActiveWindow && !result.burst.processesExcluded);
  for (const [ext, data] of Object.entries(renderScale(result)))
    assert.equal(await read(repair + "-scale." + ext), data);
});

test("process attribution rejects same pid with a different creation time", async () => {
  const r = JSON.parse(await read(repair + ".json"));
  const data = await readFile(new URL("../" + repair + "-native.json.gz", import.meta.url));
  assert.equal(sha(data), r.archive.sha256);
  const samples = JSON.parse(gunzipSync(data, { maxOutputLength: 32 * 1048576 }));
  const row = r.burstRoleWitness.rows[0];
  const target = samples.find(s => s.sequence === row.before.sequence);
  const child = target.processes.find(p => p.pid === row.candidates[0].identity.pid);
  child.creationFileTime = String(BigInt(child.creationFileTime) + 1n);
  assert.throws(() => serviceTrace(r, samples, r.jobs[1], 2857));
});
test("identical high-rate startup packets fail at 2 MiB and preserve every timestamp with the private probe", async () => {
  const [before, after] = await Promise.all([
    replay("evidence/2026-12-21T11-00-57-365Z-mkv-avc-mp4.json", "d538c670542c1375463196c71f015587419a633bcb1eebd649ef6839bd63161f"),
    replay("evidence/2026-12-21T11-04-01-341Z-mkv-avc-mp4.json", "c3a0a887d6c9c38998baf198c03336cd29e19d7f23fd6732dcd0b9b77dd17734"),
  ]);
  assert.deepEqual(before.browser, after.browser);
  assert.deepEqual(before.inputs, after.inputs);
  assert.equal(before.status, "failed-mkv-avc-probe-control");
  assert.equal(after.status, "passed-mkv-avc-probe-candidate");
  const [control] = before.jobs, [candidate] = after.jobs;
  assert.equal(control.metrics.inputBytes, 2162688);
  assert.equal(control.metrics.outputBytes, 0);
  assert.match(control.error, /invalid or missing input timestamps/);
  const [{ facts, probes }] = after.inputs;
  assert.deepEqual(probes.map(p => p.limit), [2097152,3145728,4194304,5000000]);
  for (const probe of probes) {
    assert.deepEqual(probe.packets.map(p => p.data_hash), probes[0].packets.map(p => p.data_hash));
    assert.deepEqual(probe.packets.map(p => p.pts), [0,40,80,120]);
    if (probe.limit < 5000000) assert.ok(probe.packets.slice(0,3).every(p => p.dts === undefined));
    else assert.deepEqual(probe.packets.map(p => p.dts), [0,40,80,120]);
  }
  const v = candidate.validation;
  assert.equal(candidate.state, "complete");
  assert.deepEqual(v.errors, []);
  assert.deepEqual(v.streams.map(s => s.decoded), facts.streams.map(s => s.decoded));
  assert.deepEqual(v.streams.map(s => s.packetProof.packets), [50,95]);
  assert.ok(v.streams.every(s => s.packetProof.packetBytesIdentical));
  assert.equal(v.timeline.tracks[1].edits.at(-1).mediaTimeTicks, "1024");
  assert.equal(candidate.metrics.outputBytes, 33894143);
  assert.deepEqual([candidate.metrics.peakWasmMemoryBytes, candidate.metrics.peakPendingOperations], [33554432,1]);
  assert.equal(after.staged.pin, "59eb3882337aa85428532de71fcb743703be3caa9e7c14c108a067ba230e9955");
  assert.ok(!after.staged.directReleaseAssets && after.staged.privateOnly);
});

test("5.39 GB high-rate AVC failure replays from full native samples and cannot count as a save", async () => {
  const result = await scaleProof(originalRun + ".json", originalPin);
  assert.ok(!result.passed && !result.publicAcceptance);
  assert.equal(result.bytes, 5388722601);
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].outputBytes, 0);
  assert.match(result.failures[0], /Cannot preserve invalid or missing input timestamps/);
  for (const [ext, data] of Object.entries(renderScale(result)))
    assert.equal(await read(originalRun + "-scale." + ext), data);
});

test("both high-rate AVC packages match, only the private wrapper and Wasm differ from release", async () => {
  const proof = JSON.parse(await read("evidence/2026-12-21-avc-probe-build.json"));
  const published = JSON.parse(await read("public/engines/mkv-avc-mp4/build-manifest.json"));
  assert.equal(proof.pin, "59eb3882337aa85428532de71fcb743703be3caa9e7c14c108a067ba230e9955");
  assert.equal(sha(JSON.stringify(proof.build,null,2) + "\n"), proof.pin);
  assert.equal(proof.head, proof.build.head);
  assert.equal(proof.run, proof.build.run);
  assert.equal(proof.artifacts.length, 2);
  assert.equal(new Set(proof.artifacts.map(a => a.id)).size, 2);
  assert.ok(proof.artifacts.every(a => a.buildSha256 === proof.pin));
  assert.equal(proof.jobs.length, 2);
  for (const job of proof.jobs) {
    assert.equal(job.conclusion, "success");
    assert.ok(job.steps.some(s => s.name.startsWith("Remove owned") && s.conclusion === "success"));
  }
  const wrapper = avcProbeSource(await read("media/ffmpeg/within_remux.c"), await read("media/ffmpeg/h264-startup-prefix.inc"));
  assert.equal(sha(wrapper), proof.build.wrapper);
  for (const k of ["link","config","muxer","header","heapBytes"]) assert.deepEqual(proof.build[k], published[k]);
  for (const [name, file] of Object.entries(published.files)) {
    if (name.endsWith(".wasm")) assert.notEqual(file.sha256, proof.build.files[name].sha256);
    else assert.deepEqual(file, proof.build.files[name]);
  }
});

test("older exact-size exceptions cannot be applied to the production range", async () => {
  const source = trialSource();
  const trial = trialPolicy(source, 5350000000);
  assert.equal(trial.replace("(f.size > AVC_MP4_LIMIT && f.size !== 5350000000)", "f.size > AVC_MP4_LIMIT"), source);
  const current = await read("lib/mkv-iso-clock-qualification.ts");
  assert.throws(()=>trialPolicy(current,5350000000));
  assert.equal(AVC_MP4_LIMIT, 5420421371);
  assert.equal(mkvAvcSizeProblem([{ size: 5350000000 }]),null);
  for (const bytes of [NaN, 5350000000.1, 2958573265, 5349999999, 5550000000])
    assert.throws(() => trialPolicy(source, bytes));
  assert.throws(() => trialPolicy(source + source, 5350000000));
});

test("near-10 GB trial needs independent disk quota and cannot widen other trial sizes", async () => {
  const source = trialSource();
  const size = 10055000000, quota = 10*1024**3;
  assert.ok(nearTenPreflight({usage:0,quota},size).minimum>size);
  for (const estimate of [{quota},{usage:0},{usage:1,quota},{usage:0,quota:size}])
    assert.throws(()=>nearTenPreflight(estimate,size));
  assert.throws(()=>trialPolicy(source,size));
  assert.throws(()=>trialPolicy(source,5420421371,true));
  assert.ok(trialPolicy(source,size,true).includes("f.size !== "+size));
  assert.ok(mkvAvcSizeProblem([{size}]));
});

// Metadata-reader unit test only. No placeholder media or disk allocation.
function indexExample(offset) {
  const boxes = new Map();
  let size = 0;
  function header(type, length, data = Buffer.alloc(8)) {
    data.writeUInt32BE(length);
    data.write(type, 4);
    boxes.set(size, data);
    size += length;
  }
  header("ftyp", 32); header("moov", 64);
  const first = size;
  for (let i = 0; i < 2; i++) {
    header("moof", 64); header("mdat", 2 ** 31 - 64);
  }
  const last = size;
  header("moof", 64); header("mdat", 128);
  const trailer = Buffer.alloc(8 + 2 * 62 + 16);
  for (const i of [0,1]) {
    const at = 8 + 62 * i;
    trailer.writeUInt32BE(62, at);
    trailer.write("tfra", at + 4);
    trailer[at + 8] = 1;
    trailer.writeUInt32BE(i + 1, at + 12);
    trailer.writeUInt32BE(2, at + 20);
    trailer.writeBigUInt64BE(BigInt(first), at + 32);
    trailer.writeBigUInt64BE(BigInt(offset ?? last), at + 51);
  }
  trailer.writeUInt32BE(16, trailer.length - 16);
  trailer.write("mfro", trailer.length - 12);
  trailer.writeUInt32BE(trailer.length, trailer.length - 4);
  header("mfra", trailer.length, trailer);
  return inspectScaleIndex({ read(buffer, start, n, at) {
    assert.ok(n === 8 || n === trailer.length);
    return { bytesRead: boxes.get(at).copy(buffer, start, 0, n) };
  } }, size);
}

test("AVC MP4 index checks 64-bit fragment starts on both tracks; wrapped or interior offsets fail", async () => {
  const result = await indexExample();
  assert.equal(result.fragments, 3);
  assert.deepEqual(result.tracks.map(t => [t.above4GiB, t.last]), [[1, 4294967392], [1, 4294967392]]);
  await assert.rejects(indexExample(96), /wrapped/);
  await assert.rejects(indexExample(4294967393), /Missing/);
});

test("near 10 GB requires complete 64-bit video AND audio indexes across the second 32-bit boundary", async () => {
  // Unit-level box headers only. The reader has no simulated media bytes.
  const metadata = new Map();
  let at = 0;
  const box = (name,n,payload=Buffer.alloc(8)) => {
    payload.writeUInt32BE(n); payload.write(name,4); metadata.set(at,payload); at+=n;
  };
  box("ftyp",32); box("moov",64);
  const offsets = [];
  for (let i=0;i<10;i++) {
    offsets.push(at);
    box("moof",64); box("mdat",1_000_000_000-64);
  }
  const trackBytes = 24 + 19*offsets.length;
  const trailer = Buffer.alloc(8 + 2*trackBytes + 16);
  for (let track=0;track<2;track++) {
    const start = 8+track*trackBytes;
    trailer.writeUInt32BE(trackBytes,start);
    trailer.write("tfra",start+4);
    trailer[start+8]=1;
    trailer.writeUInt32BE(track+1,start+12);
    trailer.writeUInt32BE(offsets.length,start+20);
    offsets.forEach((o,i)=>trailer.writeBigUInt64BE(BigInt(o),start+32+i*19));
  }
  trailer.writeUInt32BE(16,trailer.length-16);
  trailer.write("mfro",trailer.length-12);
  trailer.writeUInt32BE(trailer.length,trailer.length-4);
  box("mfra",trailer.length,trailer);
  const reader = {read(buf,start,count,pos) {
    assert.ok(count===8 || count===trailer.length);
    return { bytesRead:metadata.get(pos).copy(buf,start,0,count) };
  }};
  await assert.rejects(inspectScaleIndex(reader,at));
  const result = await inspectScaleIndex(reader,at,true);
  assert.deepEqual(result.tracks.map(t=>[t.above4GiB,t.above8GiB,t.last]),[[5,1,9000000096],[5,1,9000000096]]);
  trailer.writeBigUInt64BE(BigInt(offsets[9] % (2**32)),8+trackBytes+32+9*19);
  await assert.rejects(inspectScaleIndex(reader,at,true),/wrapped/);
});
