import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { checkRecoveryWindows } from "./report-avc-wide-recovery.mjs";
import { wideReference } from "./lib/avc-wide-reference.mjs";
import { wideFiles } from "./report-avc-wide.mjs";
import { releaseReference, verifyProductionInputs, pickerFile } from "./lib/check-avc-wide-release.mjs";

const file="evidence/2026-12-21T16-51-32-452Z-mkv-avc-mp4.json";
const pin="dd305e7b869a66c88d2317a847a65100595e5a47ba762b2f435ac20835d63d3d";
export const prefix=file.replace("-mkv-avc-mp4.json","-avc-wide-release");
const read=path=>readFile(new URL("../"+path,import.meta.url));
const sha=bytes=>createHash("sha256").update(bytes).digest("hex");

export async function checkReleaseIdentity(r,picker) {
  assert.equal(r.probeTrial,"wide-release");
  assert.ok(!r.publicEngineReplacement && r.staged.directReleaseAssets &&
    !r.staged.privateOnly && !r.staged.trialPolicySha256);
  assert.ok(r.serverLaunch.arguments.includes("dist/server/wrangler.json"));
  assert.ok(r.jobs[0].automatic);
  assert.notEqual(r.browserBirth.createdAt,picker.browserBirth.createdAt);
  const onlyWide=picker.served.filter(a=>!a.relative.endsWith("/within-mkv-avc-mp4.wasm"));
  assert.equal(onlyWide.length,2);
  assert.deepEqual(r.served,onlyWide);
  for(const asset of r.served) {
    assert.ok(asset.securityHeadersVerified);
    assert.equal(sha(await read("public/"+asset.relative)),asset.sha256);
  }
  assert.deepEqual([...new Set(r.engineRequests)].sort(),r.served.map(a=>"/"+a.relative).sort());
  for (const j of r.jobs) {
    assert.match(j.startupNotice,/5 MB.*without re-encoding/);
    assert.match(j.disclosure,/without re-encoding.*background services/is);
    assert.match(j.plan,/copy.*AAC/is);
  }
  await verifyProductionInputs(r);
}

export async function inspectRelease() {
  const raw=await read(file);
  assert.equal(sha(raw),pin);
  const r=JSON.parse(raw);
  assert.deepEqual(await releaseReference(r),r.wideReference);
  await checkReleaseIdentity(r,JSON.parse(await read(pickerFile)));
  const ref=await wideReference();
  const data=await checkRecoveryWindows(r,ref,file,pin,r.wideReference.recovery,true);
  return {...data,qualification:r.wideReference,publicApproval:data.passed};
}

export function releaseFiles(data) {
  return wideFiles(data,prefix,"packaged release");
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  assert.ok(["--write","--check"].includes(process.argv[2]));
  const data=await inspectRelease();
  for (const [ext,body] of Object.entries(releaseFiles(data))) {
    const name=prefix+"."+ext;
    if(process.argv[2]==="--write") await writeFile(new URL("../"+name,import.meta.url),body,{flag:"wx"});
    else assert.equal((await read(name)).toString(),body);
  }
  console.log(JSON.stringify({passed:data.passed,jobs:data.rows.map(r=>[r.outcome,r.peakMiB,r.cleanupMiB]),session:data.session.peak}));
}
