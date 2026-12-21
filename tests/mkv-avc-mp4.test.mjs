import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { publicProfilesFor, conversionProfiles, isPublishedProfile } from "../lib/capability-registry.ts";
import { AVC_MP4_ID, AVC_MP4_LIMIT, isMkvIsoCopy, mkvAvcSizeProblem, requireIsoClock } from "../lib/mkv-iso-clock-qualification.ts";
import { planMediaConversion, mkvAvcMp4SourceProblem } from "../lib/media-conversion-plan.ts";
import { avcMp4Source } from "../scripts/lib/mkv-avc-mp4-build.mjs";
import { checkedSeries, refs, privateRefs, render, stem } from "../scripts/report-mkv-avc-mp4.mjs";
import { replay } from "../scripts/lib/mkv-iso-clock-replay.mjs";

const read = name => readFile(new URL("../" + name, import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

test("ordinary selector picked MP4 for H.264 and refused the unchanged full HEVC original before output", async () => {
  const raw = await read("evidence/2026-12-21T10-43-35-787Z-mkv-publication-ui.json");
  assert.equal(sha(raw), "23ecc7bca14e09237cca2a4d050e2bd26c1d7ea75ec72df989de1964e5c5983c");
  const r = JSON.parse(raw);
  assert.equal(r.compatibleDefault, AVC_MP4_ID);
  assert.match(r.avcPlan, /H\.264.*AAC.*MP4 track edit list/is);
  assert.ok(r.publicOptionIds.includes(AVC_MP4_ID) && !r.originalOptions.includes(AVC_MP4_ID));
  assert.equal(r.fullDefault, "");
  assert.deepEqual(r.originalBefore, r.originalAfter);
  // The previous release refused this HEVC original by size. The new
  // release checks the codec; never change the older browser receipt.
  assert.match(r.avcWorkerRefusal.message,/163,327,853 bytes/);
  assert.equal(r.avcWorkerRefusal.metrics.outputBytes, 0);
  assert.ok(r.ownedRuntimeRemoved && r.birthCleanup.allObservedBirthsAbsent && !r.conversions);
});

test("all H.264 timing cases use the byte-identical MP4 engine and preserve AAC sample edits", async () => {
  const r = await replay("evidence/2026-12-21T10-24-29-930Z-mkv-avc-mp4.json",
    "8c56fec8b0d192a3ac65dbf3ad1952e08fdd1911822dd6e78d503a44e3e83bbd");
  assert.equal(r.status, "passed-private-mkv-avc-mp4-quality");
  const manifest = JSON.parse(await read("public/engines/mkv-avc-mp4/build-manifest.json"));
  assert.deepEqual(r.staged.build.files, manifest.files);
  assert.equal(r.jobs.length, 4);
  for (const [i, job] of r.jobs.entries()) {
    const v = job.validation;
    assert.equal(job.id, AVC_MP4_ID);
    assert.equal(v.format.tags.major_brand, "iso5");
    assert.deepEqual(v.errors, []);
    assert.deepEqual(v.streams.map(s => s.decoded), r.inputs[i].facts.streams.map(s => s.decoded));
    for (const track of v.timeline.tracks.slice(1)) assert.equal(track.edits.at(-1).mediaTimeTicks, "1024");
    if (i > 0) {
      assert.ok(v.presentation.completeDecodedContentEqual);
      assert.equal(v.presentation.output.start, i === 3 ? 5 : 0);
      assert.deepEqual(v.streams.slice(1).map(s => s.packetProof.initialSkipSamples), [1024, 1024]);
      for (const kind of ["subtitle", "chapter", "attachment"]) assert.ok(job.warnings.some(w => w.toLowerCase().includes(kind)));
    }
  }
});

test("static release and private 3+1 plus both interruption recoveries reproduce from full process samples", async () => {
  const a = await checkedSeries(privateRefs, false), b = await checkedSeries(refs, true);
  assert.deepEqual(a.source, b.source);
  assert.equal(a.source.bytes, 163327853);
  assert.equal(b.incrementalPrivateMiB, 155.6484375);
  for (const [ext, contents] of Object.entries(render(b)))
    assert.equal((await read("evidence/" + stem + "." + ext)).toString(), contents);
});

test("repeated H.264 to MP4 builds agree on the exact wrapper, AAC patch, configuration and bytes", async () => {
  const proof = JSON.parse(await read("evidence/2026-12-21-mkv-avc-mp4-build.json"));
  assert.equal(proof.head, "c2f7a57689a9679a8a966f3afc3284d948acea66");
  assert.equal(proof.pin, "f2f1af7dbc93d54c67ed9435865febd9e34c7abf544fa9e27b2e31532f2aeb17");
  const { build, jobs, artifacts } = proof;
  assert.equal(sha(JSON.stringify(build, null, 2) + "\n"), proof.pin);
  assert.equal(build.head, proof.head);
  assert.equal(build.run, "50778929040");
  assert.equal(build.publicAcceptance, false);
  assert.equal(jobs.length, 2);
  for (const job of jobs) {
    assert.ok(job.conclusion === "success" && job.steps.every(s => s.conclusion === "success"));
    assert.ok(job.steps.some(s => s.name.startsWith("Remove owned")));
  }
  assert.equal(new Set(artifacts.map(a => a.id)).size, 2);
  assert.ok(artifacts.every(a => a.buildSha256 === proof.pin));
  const source = file => read("media/ffmpeg/" + file).then(b => b.toString());
  assert.equal(sha(avcMp4Source(await source("within_remux.c"), await source("h264-startup-prefix.inc"))), build.wrapper);
  assert.equal(build.muxer, "f927c6e1919a17186cade3b67565f4f418c3247b464e92f4f0a9eaeafdac1d6e");
  assert.ok(build.config.includes("--enable-muxer=mp4") && build.config.includes("--disable-network"));
  assert.equal(build.heapBytes, 32 * 1048576);
  assert.ok(build.link.includes("-sALLOW_MEMORY_GROWTH=0") && build.link.includes("-sFILESYSTEM=0"));
});

test("the new profile never enables the held HEVC writer, staged flow or unknown codecs", () => {
  assert.ok(isMkvIsoCopy(AVC_MP4_ID));
  const [route, ...others] = publicProfilesFor("mkv").filter(p => p.output === "mp4");
  assert.ok(route && isPublishedProfile(route));
  assert.equal(route.id, AVC_MP4_ID);
  assert.deepEqual(others, []);
  assert.equal(route.maxTestedBytes, AVC_MP4_LIMIT);
  assert.equal(AVC_MP4_LIMIT, 5420421371);
  assert.equal(mkvAvcSizeProblem([{ size: AVC_MP4_LIMIT }]), null);
  for (const size of [AVC_MP4_LIMIT + 1, 0, -1, Infinity, NaN, 1.5])
    assert.match(mkvAvcSizeProblem([{ size: 1024 }, { size }]), /^File 2:.*5,420,421,371.*250 MiB/);
  const opening = {streams:[{mediaType:"video",codec:"H.264/AVC",avcStartup:{blocks:3,payloadBytes:2122945}}]};
  assert.equal(mkvAvcSizeProblem([{size:163327853}],[opening]),null);
  for (const size of [163327854,5388722601])
    assert.equal(mkvAvcSizeProblem([{size:1000},{size}],[null,opening]),null);
  for (const size of [5388722602,AVC_MP4_LIMIT])
    assert.match(mkvAvcSizeProblem([{size:1000},{size}],[null,opening]),/^File 2:.*5,388,722,601/);
  assert.match(mkvAvcSizeProblem([{size:10055276357}]), /250 MiB/);
  assert.ok(conversionProfiles.find(p => p.id === "mkv-to-mp4").publicationHold);
  assert.equal(requireIsoClock(undefined, "localhost", route.id, "handle"), false);
  assert.equal(requireIsoClock(undefined, "example.org", route.id, "handle"), false);
  for (const mode of ["opfs-test", "staged-handle"])
    assert.throws(() => requireIsoClock(undefined, "localhost", route.id, mode), /selected file/);
  assert.throws(() => requireIsoClock("hevc-mov", "localhost", route.id, "handle"));
  assert.ok(mkvAvcMp4SourceProblem(null));
  const sample = (...codecs) => ({ metadataSignals: [], streams: codecs.map((codec, i) =>
    ({ codec, mediaType: i ? "audio" : "video", ...(i ? { codecDelayNs: 21333333 } : {}) })) });
  for (const item of [sample("HEVC", "AAC"), sample("H.264", "Opus"), sample("AV1"), sample("H.264", "AAC", "MP3")])
    assert.ok(planMediaConversion(route, item).blockingReasons.length);
  const valid = planMediaConversion(route, sample("H.264/AVC", "AAC", "AAC"));
  assert.deepEqual(valid.blockingReasons, []);
  assert.deepEqual(valid.streams.map(s => s.action), ["copy", "copy", "copy"]);
  assert.match(valid.streams[2].presentationNotes[0], /21\.333 ms.*MP4 track edit list/);
});
