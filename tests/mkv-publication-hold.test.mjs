import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { conversionProfiles, publicProfilesFor, isPublishedProfile, temporarilyWithheldProfilesFor } from "../lib/capability-registry.ts";
import { preMkvPublicationHoldRegistry } from "../scripts/lib/reviewed-mkv-publication-hold.mjs";
import { MKV_TRANSPORT_ID, MKV_TRANSPORT_LIMIT, mkvTransportSizeProblem } from "../lib/mkv-transport-limit.ts";
import { readArchivedGitSource } from "./helpers/archived-git-source.mjs";
import { aacRelease } from "../scripts/lib/mkv-aac-replay.mjs";
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const profile = conversionProfiles.find(p => p.id === "mkv-to-mp4");
const gate = JSON.parse(await readFile("evidence/2026-11-16-mkv-publication-hold.json"));
const previousReason="The original muxer changed timestamps. A replacement passed four 2.96 GB saves, but Chrome exceeded the 250 MiB limit on larger files: 368.6 MiB on the second 5.35 GB save and 382.5 MiB on the second 9.51 GB save. MPEG-4 Part 2 re-encodes video without audio.";
test("production Chrome rendered the historical transfer hold, video-only fallback and trim limitation", async () => {
  const bytes = await readFile("evidence/2026-12-21T07-16-26-916Z-mkv-publication-ui.json");
  assert.equal(sha(bytes), "44cbf340a7d507531598ff5e83904a431b0fa781cc7cffecd1abc46db36054b5");
  const r = JSON.parse(bytes);
  assert.equal(r.status, "passed-headless-selector-only-not-conversion-acceptance");
  assert.ok(r.publicWarning.includes(previousReason));
  assert.ok(r.publicOptionIds.includes(MKV_TRANSPORT_ID) && !r.originalOptions.includes(MKV_TRANSPORT_ID));
  assert.match(r.transportCatalogue, /input limit 140 MiB/);
  assert.equal(r.transportRestriction, mkvTransportSizeProblem([{ size: r.originalBefore.bytes }]));
  assert.equal(r.transportWorkerRefusal.message, r.transportRestriction);
  for (const key of ["inputBytes", "outputBytes", "peakWasmMemoryBytes", "peakPendingOperations"])
    assert.equal(r.transportWorkerRefusal.metrics[key], 0);
  assert.match(r.publishedAudioPlan, /^EXCLUDE[\s\S]*AAC/);
  assert.ok(r.audioTrimLimitationShown && r.originalMovBlocked && r.ownedRuntimeRemoved);
  assert.deepEqual(r.originalBefore, r.originalAfter);
  assert.deepEqual(r.forbiddenRequests, []);
  assert.equal(r.publishedRoutes, 403);
  assert.equal(r.publishedRoutes, conversionProfiles.filter(p =>
    isPublishedProfile(p) && !["3gp-to-m4v", "mkv-to-mp4-avc", "mp4-to-ivf"].includes(p.id)).length);
  assert.equal(r.conversions, 0);
});
test("production picker shows the selected-file failure and never offers the HEVC candidate",async()=>{
  const bytes=await readFile("evidence/2026-12-21T18-20-53-957Z-mkv-publication-ui.json");
  assert.equal(sha(bytes),"c831da19617839de5cab3563523a29e5c6ebe07b2cafd14f370be6d3eebabc50");
  const r=JSON.parse(bytes);
  assert.equal(r.status,"passed-headless-selector-only-not-conversion-acceptance");
  assert.equal(r.compatibleDefault,"mkv-to-mp4-avc");
  assert.equal(r.publicWarning,profile.publicationHold.title+"\n"+profile.publicationHold.reason);
  assert.ok(!r.originalOptions.includes("mkv-to-mp4-hevc") && !r.originalOptions.includes("mkv-to-mp4"));
  assert.equal(r.fullDefault,"");
  assert.match(r.publishedAudioPlan,/EXCLUDE[\s\S]*AAC/);
  assert.deepEqual(r.originalBefore,r.originalAfter);
  assert.deepEqual(r.forbiddenRequests,[]);
  assert.ok(r.ownedRuntimeRemoved && !r.conversions);
});
test("MKV transport limit follows public evidence and applies to each batch member", async () => {
  const ledger = JSON.parse(await readFile("evidence/public-profile-evidence.json"));
  const row = ledger.profiles.find(p => p.profileId === MKV_TRANSPORT_ID);
  assert.equal(MKV_TRANSPORT_LIMIT, 147131071);
  assert.equal(MKV_TRANSPORT_LIMIT, row.maxTestedBytes);
  assert.deepEqual(row.repeatableEvidence, {
    report: "2026-08-09T19-38-24-893Z-mkv-to-mpeg-ts-stress.json",
    reportSha256: "5cff7dd1cf26e723d13d13cc7d5a19a76e4956eb48ca3df14c59c30e5c1d3883",
    runs: 3, sourceBytes: MKV_TRANSPORT_LIMIT, incrementalPrivateMiB: 187.37109375,
  });
  const profile = publicProfilesFor("mkv").find(p => p.id === MKV_TRANSPORT_ID);
  assert.match(profile.fidelityLimitations.join(" "), /2\.96 GB.*250 MiB/);
  const ok = { size: MKV_TRANSPORT_LIMIT };
  assert.equal(mkvTransportSizeProblem([ok, ok]), null);
  for (const size of [MKV_TRANSPORT_LIMIT + 1, 0, -1, NaN, Infinity, 1.5])
    assert.match(mkvTransportSizeProblem([ok, { size }]), /^File 2:.*147,131,071 bytes.*250 MiB/);
});
test("timestamp-defective MKV copy route is withheld but remains available to explicit private qualification", () => {
  assert.equal(profile.public, false); assert.equal(profile.automatedTestStatus, "failed");
  assert.equal(profile.maxTestedBytes, gate.historicalPublicEvidence.maxTestedBytes);
  assert.equal(publicProfilesFor("mkv").some(p => p.id === profile.id), false);
  assert.equal(publicProfilesFor("mkv", true).some(p => p.id === profile.id), true);
  assert.deepEqual(temporarilyWithheldProfilesFor("mkv").map(p => p.id), [profile.id]);
  assert.match(profile.publicationHold.reason, /HEVC video and AAC audio.*2\.96 GB.*5\.35 GB recovery save.*250 MiB limit/);
  assert.match(profile.publicationHold.reason, /MPEG-4 Part 2.*without audio/);
  assert.equal(isPublishedProfile({ ...profile, public: true, automatedTestStatus: "passed" }), false,
    "Hold must be explicitly resolved, not bypassed by toggling pass/public flags");
  assert.equal(isPublishedProfile({ ...profile, public: true, automatedTestStatus: "passed", publicationHold: undefined }), true);
});
test("hold is supported by exact retained failure receipts and unchanged shipping binary", async () => {
  for (const item of gate.evidence) assert.equal(sha(await readFile(item.path)), item.sha256);
  const binary = await readFile("public/engines/remux/within-direct.wasm");
  assert.equal(binary.length, 1197888); assert.equal(sha(binary), "306d44ccae312668190f6e43c6e51867981e75868c6c45a7267f1b24e3ce30d0");
  const repeats = "evidence/2026-12-11-mkv-repeat-change-headroom.json";
  const latest = "evidence/2026-12-20T14-09-16-945Z-mkv-pipeline-scale-near10gb-repeats-sessions.json";
  const transfer = "evidence/2026-12-21T02-05-59-521Z-mkv-hevc-header-core-production-static-scale-5gb-repeats-sessions.json";
  const standby = "evidence/2026-12-21T04-23-59-721Z-mkv-transfer-original-repeats-sessions.json";
  const full = "evidence/2026-12-21T07-03-55-762Z-mkv-transfer-original-repeats.json";
  const scale = "evidence/2026-12-21T07-09-48-251Z-mkv-hevc-header-core-production-static-scale-5gb-repeats-sessions.json";
  assert.deepEqual(profile.publicationHold.evidenceFiles,
    [...gate.evidence.map(item => item.path), repeats, latest, transfer, standby, full, scale,
      "evidence/2026-12-21T18-10-44-356Z-mp4-hevc-picked-original.json",
      "evidence/2026-12-21T18-13-21-519Z-mp4-hevc-picked-5gb.json"]);
  const original = await readFile(full);
  assert.equal(sha(original), "f61d3609e4b47e6f3b3851427c80f18255a72673d58d74ef205115d44c870d17");
  assert.equal(JSON.parse(original).status, "passed-pipeline-original-repeats-not-public-acceptance");
  const updated = JSON.parse(await readFile(scale));
  assert.equal(updated.sha256, "6523df66091dceea8df610e9b87331dc2c4b1a9b4af59e614a3f7864ba706162");
  assert.equal(sha(await readFile(updated.file)), updated.sha256);
  const [held] = updated.sessions;
  assert.deepEqual([held.peakDuringJob, held.activePeakMiB, held.activeOverLimitSamples], [2, 368.57421875, 14]);
  assert.equal(held.largestAtPeak.role, "on_device_model.mojom.OnDeviceModelService");
  assert.ok(previousReason.includes(held.activePeakMiB.toFixed(1) + " MiB on the second 5.35 GB save"));
  assert.match(previousReason, /passed four 2\.96 GB saves/);
  const last = JSON.parse(await readFile(standby));
  assert.equal(last.sha256, "595e3ce12e0bfde57251f2400874a2b436b3a6ce252cf891e72c160786c4be04");
  assert.equal(sha(await readFile(last.file)), last.sha256);
  assert.deepEqual([last.sessions[0].peakDuringJob, last.sessions[0].activeOverLimitSamples], [3, 9]);
  assert.equal(last.sessions[0].activePeakMiB, 375.3359375);
  const current = JSON.parse(await readFile(transfer));
  assert.equal(current.sha256, "dbf52df5e7bdcf888192804b9cf89b405a3c209825eea62cf570f6cb5b08742f");
  assert.equal(sha(await readFile(current.file)), current.sha256);
  const [failed] = current.sessions;
  assert.deepEqual([failed.peakDuringJob, failed.activePeakMiB, failed.activeOverLimitSamples], [2, 348.18359375, 7]);
  assert.equal(failed.largestAtPeak.role, "on_device_model.mojom.OnDeviceModelService");
  assert.ok(held.activePeakMiB > failed.activePeakMiB);
  const data = JSON.parse(await readFile(repeats));
  assert.equal(data.sourceBytes, 5347972392);
  const failedChrome = data.traces.find(t => t.browser === "chrome" && t.failedJob === 2);
  assert.equal((failedChrome.recordedPeak.actualIncrementBytes / 1048576).toFixed(1), "343.4");
  const peak = JSON.parse(await readFile(latest)).sessions.at(-1);
  assert.deepEqual([peak.peakDuringJob, peak.activePeakMiB], [2, 382.53515625]);
  assert.ok(previousReason.includes(peak.activePeakMiB.toFixed(1) + " MiB"));
  assert.match(previousReason, /second 9\.51 GB.*without audio/);
  assert.equal(gate.qualifiedLosslessMkvMp4StillRequiredByGoal, true);
  for (const key of ["wholeGoalComplete", "publicEngineReplacement", "fidelityMemoryPrivacyOrCleanupThresholdsWeakened", "otherPublicProfilesOrNativeEnginesChanged"]) assert.equal(gate[key], false);
});
test("active evidence withholds general MP4 but adds the independent AVC writer, SubRip and refreshed audio, ISO and M4V proofs", async () => {
  const beforeBytes = readArchivedGitSource("149e6241be68dbd8dbfdff25627c14ebb99f302f", "evidence/public-profile-evidence.json");
  assert.equal(sha(beforeBytes), gate.historicalPublicManifestSha256);
  const before = JSON.parse(beforeBytes), current = JSON.parse(await readFile("evidence/public-profile-evidence.json"));
  assert.deepEqual(gate.historicalPublicEvidence, before.profiles.find(p => p.profileId === profile.id));
  const report = "2026-12-20T17-40-34-029Z-mkv-to-srt-stress.json";
  const proof = await readFile("evidence/" + report);
  assert.equal(sha(proof), "b05f62a54f9f4aa7231a3e8a056724d6fb8925c5abb06e8b1434ba8d9c9c0d6d");
  const row = { report, reportSha256: sha(proof), runs: 3, sourceBytes: 2958573265, incrementalPrivateMiB: 164.0390625 };
  const profiles = before.profiles.filter(p => p.profileId !== profile.id);
  profiles.push({ profileId: "mkv-to-srt", maxTestedBytes: row.sourceBytes, repeatableEvidence: row, maximumSizeEvidence: row });
  for (const id of ["mkv-to-aac", "mkv-to-m4a"]) {
    const result = await aacRelease(id);
    const name = result.receipts[0][0].slice(9, 34) + id + "-stress.json";
    const bytes = await readFile("evidence/" + name);
    assert.deepEqual(JSON.parse(bytes), result);
    const evidence = { report: name, reportSha256: sha(bytes), runs: result.runs.length,
      sourceBytes: result.source.bytes, incrementalPrivateMiB: result.incrementalPrivateMiB };
    const index = profiles.findIndex(p => p.profileId === id);
    assert.ok(index >= 0);
    profiles[index] = { profileId: id, maxTestedBytes: result.source.bytes, repeatableEvidence: evidence, maximumSizeEvidence: evidence };
  }
  for (const id of ["mkv-to-mov", "mkv-to-3gp"]) {
    const name = "2026-12-20T20-36-46-944Z-" + id + "-stress.json";
    const bytes = await readFile("evidence/" + name);
    const result = JSON.parse(bytes);
    assert.equal(result.profileId, id);
    assert.deepEqual([result.passed, result.source.bytes, result.runs.length], [true, 163327853, 3]);
    assert.ok(result.incrementalPrivateMiB <= 250);
    const evidence = { report: name, reportSha256: sha(bytes), runs: result.runs.length,
      sourceBytes: result.source.bytes, incrementalPrivateMiB: result.incrementalPrivateMiB };
    const index = profiles.findIndex(p => p.profileId === id);
    assert.ok(index >= 0);
    profiles[index] = { profileId: id, maxTestedBytes: result.source.bytes, repeatableEvidence: evidence, maximumSizeEvidence: evidence };
  }
  // Neither published size changed. Bind exactly the corrected direct sessions.
  for (const [id, receipt, scopes] of [
    ["avi-to-flv", "avi-to-flv-browser-2026-09-12.json", ["repeatableEvidence", "maximumSizeEvidence"]],
    ["m4a-to-aiff", "aiff-specialist-browser-acceptance-2026-09-20.json", ["maximumSizeEvidence"]],
  ]) {
    const record = JSON.parse(await readFile("evidence/" + receipt));
    const target = profiles.find(p => p.profileId === id);
    const direct = id === "avi-to-flv" ? record.browser.directDestination : record.repeatableSessions.directSelectedDestination;
    assert.equal((record.stressSource ?? record.source).bytes, target.maxTestedBytes);
    assert.equal(direct.incrementalPrivateMiB.length, 3);
    for (const scope of scopes) target[scope] = {
      report: direct.report, reportSha256: direct.reportSha256, sourceBytes: target.maxTestedBytes,
      runs: 3, incrementalPrivateMiB: Math.max(...direct.incrementalPrivateMiB),
    };
  }
  const avc = profiles.find(p => p.profileId === "h264-to-mp4");
  const clockReport = "2026-12-20T22-15-41-962Z-h264-to-mp4-stress.json";
  const clock = {
    report: clockReport, reportSha256: sha(await readFile("evidence/" + clockReport)),
    runs: 3, sourceBytes: avc.maxTestedBytes, incrementalPrivateMiB: 212.44140625,
  };
  assert.equal(clock.reportSha256, "15b9ab7801ccbfcb1872885dc58cb59a3f495ba3496c6ee65cd0e5bef41224f2");
  avc.repeatableEvidence = avc.maximumSizeEvidence = clock;
  for (const [profileId, pin, peak] of [
    ["h264-to-webm", "00c3ac817db463b178cf7c4272ff8c64caa631392724dc954f3460c6d221dd37", 173.01953125],
    ["h264-to-webm-vp9", "8af59b3a93b91f733a792d6b8ece3374eb8adaec14046e662b28c0333bb42772", 208.05859375],
  ]) {
    const webm = profiles.find(p => p.profileId === profileId);
    const report = "2026-12-20T23-33-50-124Z-" + profileId + "-stress.json";
    assert.equal(sha(await readFile("evidence/" + report)), pin);
    webm.repeatableEvidence = webm.maximumSizeEvidence = {
      report, reportSha256: pin, runs: 3, sourceBytes: webm.maxTestedBytes, incrementalPrivateMiB: peak,
    };
  }
  const mobile = "2026-12-21T09-37-03-496Z-3gp-to-m4v-stress.json";
  const hash = sha(await readFile("evidence/" + mobile));
  assert.equal(hash, "6cdd7706c23cac128b4cee5870c3ab7b156a0c87cba176f11e1ca479ee62ec31");
  const extraction = { report: mobile, reportSha256: hash, runs: 3, sourceBytes: 173294378, incrementalPrivateMiB: 186.52734375 };
  profiles.push({ profileId: "3gp-to-m4v", maxTestedBytes: 173294378, repeatableEvidence: extraction, maximumSizeEvidence: extraction });
  const avcName = "2026-12-21T12-57-38-565Z-mkv-to-mp4-avc-stress.json";
  const avcHash = sha(await readFile("evidence/" + avcName));
  assert.equal(avcHash, "7919d93d5e7bbb372f716d738e2945f60c52b060b5f77e75946f0a1cbefdf19c");
  const avcMp4 = { report: avcName, reportSha256: avcHash, runs: 3, sourceBytes: 5420421371, incrementalPrivateMiB: 177.1640625 };
  profiles.push({ profileId: "mkv-to-mp4-avc", maxTestedBytes: avcMp4.sourceBytes, repeatableEvidence: avcMp4, maximumSizeEvidence: avcMp4 });
  const ivf = {
    "profileId": "mp4-to-ivf",
    "maxTestedBytes": 170007911,
    "repeatableEvidence": {
      "report": "2026-12-21T15-24-15-224Z-mp4-to-ivf-stress.json",
      "reportSha256": "069f4a7bebee370308ccdf51da9a818dbc63873733d202a6e6193e8069c05ece",
      "runs": 3,
      "sourceBytes": 148917852,
      "incrementalPrivateMiB": 221.78515625
    },
    "maximumSizeEvidence": {
      "report": "2026-12-21T15-16-51-434Z-mp4-to-ivf-stress.json",
      "reportSha256": "7ea5923a0979cfa2f66978af7c544078d0770af291c7d4fcad5392d5beff64dc",
      "runs": 3,
      "sourceBytes": 170007911,
      "incrementalPrivateMiB": 195.4296875
    }
  };
  for (const ref of [ivf.repeatableEvidence, ivf.maximumSizeEvidence])
    assert.equal(sha(await readFile("evidence/" + ref.report)), ref.reportSha256);
  profiles.push(ivf);
  profiles.sort((a,b) => a.profileId.localeCompare(b.profileId));
  assert.deepEqual(current, { ...before, profiles });
  assert.equal(before.profiles.length, 403); assert.equal(current.profiles.length, 406);
  assert.equal(conversionProfiles.filter(isPublishedProfile).length, 406);
});

test("historical registry adapter reverses only exact reviewed hold; unrelated mutations remain rejected", async () => {
  const file = "lib/capability-registry.ts";
  const reviewed = readArchivedGitSource("437cda44fb692debbba1f484a137f0ae425e4afe", file);
  const before = readArchivedGitSource("149e6241be68dbd8dbfdff25627c14ebb99f302f", file);
  assert.deepEqual(preMkvPublicationHoldRegistry(reviewed), before);
  for (const input of [reviewed, await readFile(file)]) {
    const unrelated = Buffer.concat([input, Buffer.from("\n// unrelated edit\n")]);
    assert.equal(preMkvPublicationHoldRegistry(unrelated), unrelated);
  }
  const runner = await readFile("scripts/qualify-installed-compatibility.mjs", "utf8");
  assert.ok(runner.indexOf("Compatibility plan needs a newly validated public replacement") < runner.indexOf("const id = process.argv[2]"));
});
