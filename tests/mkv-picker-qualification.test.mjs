import assert from "node:assert/strict";
import test from "node:test";
import { addMkvPickerCandidate, localMkvPicker } from "../lib/mkv-picker-qualification.ts";
import { conversionProfiles, isPublishedProfile, publicProfilesFor } from "../lib/capability-registry.ts";
import { initialMkvCopyProfile, planMediaConversion } from "../lib/media-conversion-plan.ts";

test("picker preview requires an explicit build, loopback origin and no test switches", () => {
  assert.equal(localMkvPicker(true), false);
  for (const host of ["127.0.0.1","localhost","[::1]"]) {
    const url = new URL("http://" + host + ":8080/");
    assert.equal(localMkvPicker(false,url), false);
    assert.equal(localMkvPicker(true,url), true);
    for (const suffix of ["?test=1","?directory=1","?mkv-direct=pipeline-transfer","?fault=write","other"])
      assert.equal(localMkvPicker(true, new URL(suffix,url)), false);
  }
  for (const host of ["localhost.example","127.0.0.2","[::2]","example.com"])
    assert.equal(localMkvPicker(true, new URL("https://" + host + "/")), false);
});

test("only the withdrawn MKV stream copy can be added, never advertised or selected automatically", () => {
  const published = publicProfilesFor("mkv"), held = conversionProfiles.find(p => p.id === "mkv-to-mp4");
  const before = structuredClone(held);
  const list = addMkvPickerCandidate("mkv", published, conversionProfiles);
  assert.equal(list.length, published.length + 1);
  const p = list.at(-1);
  assert.deepEqual(list.slice(0,-1), published);
  assert.equal(p.id, held.id);
  assert.equal(isPublishedProfile(p), false);
  assert.equal(p.maxTestedBytes, null);
  assert.equal(p.automatedTestStatus, "pending");
  assert.ok(p.publicationHold && !p.public);
  assert.match(p.metadataLimitations.join(" "), /directly to the selected file/);
  assert.doesNotMatch(p.metadataLimitations.join(" "), /quota-preflighted/);
  assert.match(p.fidelityLimitations.join(" "), /exceeded/);
  const inspection = { metadataSignals: [], streams: [{ mediaType:"video", codec:"HEVC" }, { mediaType:"audio", codec:"AAC" }] };
  assert.equal(initialMkvCopyProfile(list, inspection, 2958573265), null);
  assert.deepEqual(planMediaConversion(p, inspection).streams.map(s => s.action), ["copy","copy"]);
  assert.ok(planMediaConversion(p, { ...inspection, streams: [{ mediaType:"video",codec:"VP9" }] }).blockingReasons.length);
  for (const bad of [[], [{ ...held, public: true }], [{ ...held, publicationHold: undefined }], [{ ...held, route: "re-encode" }]])
    assert.equal(addMkvPickerCandidate("mkv",published,bad), published);
  assert.equal(addMkvPickerCandidate("mkv",list,conversionProfiles),list);
  assert.equal(addMkvPickerCandidate("webm",published,conversionProfiles),published);
  assert.deepEqual(held,before);
  assert.deepEqual(publicProfilesFor("mkv"),published);
});
