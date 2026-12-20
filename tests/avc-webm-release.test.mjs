import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { openAsBlob } from "node:fs";
import test from "node:test";
import { AVC_WEBM_LIMIT, avcWebmSizeProblem, isAvcWebm } from "../lib/avc-webm.ts";
import { conversionProfiles, isPublishedProfile } from "../lib/capability-registry.ts";
import { inspectMediaSource } from "../lib/media-source-inspection.ts";
import { planMediaConversion } from "../lib/media-conversion-plan.ts";

test("only raw AVC WebM uses the bounded encoder; one oversize file disqualifies a batch", async () => {
  const profiles = conversionProfiles.filter(p => isAvcWebm(p.id));
  assert.deepEqual(profiles.map(p => p.id), ["h264-to-webm", "h264-to-webm-vp9"]);
  const limit = { size: AVC_WEBM_LIMIT };
  assert.equal(avcWebmSizeProblem([limit, limit]), null);
  for (const size of [0, -1, NaN, 1.5, AVC_WEBM_LIMIT + 1])
    assert.match(avcWebmSizeProblem([limit, { size }]), /^File 2: .*145,801,019/);
  const input = await inspectMediaSource(await openAsBlob("fixtures/media/h264-video-source.h264"), "h264");
  assert.equal(input.streams[0].avcEncoderFrameRate, 24);
  for (const p of profiles) {
    assert.ok(isPublishedProfile(p) && p.route === "re-encode" && p.maxTestedBytes === AVC_WEBM_LIMIT);
    assert.ok(p.browserRequirements.includes("WebAssembly JSPI"));
    const plan = planMediaConversion(p, input);
    assert.match(plan.metadataSummary, /constant 24 fps/);
    assert.deepEqual(plan.blockingReasons, []);
    const missing = { ...input, streams: [{ ...input.streams[0], avcEncoderFrameRate: null }] };
    assert.match(planMediaConversion(p, missing).blockingReasons.join(" "), /progressive H.264/);
  }
});

test("release engine, caps and disconnected outputs reproduce the authenticated qualification", () => {
  const result = execFileSync(process.execPath, ["scripts/report-avc-webm-release.mjs", "--check"],
    { windowsHide: true, timeout: 30000, encoding: "utf8", maxBuffer: 131072 });
  assert.deepEqual(result.trim().split(/\r?\n/).map(s => JSON.parse(s).peak), [173.01953125, 208.05859375]);
});
