import assert from "node:assert/strict";
import path from "node:path";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { verifyStaticAsset } from "./mkv-static-package.mjs";
import { selectOwnedLocalBrowserFiles } from "./select-owned-local-browser-file.mjs";

export const pickerFile="evidence/2026-12-21T16-47-15-921Z-mkv-avc-mp4.json";
export const pickerSha="28eac9caaf5821300a0450792e8a7bf7ad2c6da595642cc998650e0e4baec694";
const read=file=>readFile(new URL("../../"+file,import.meta.url));
export async function releaseReference(r) {
  const {inspectRecovery}=await import("../report-avc-wide-recovery.mjs");
  const recovery=await inspectRecovery();
  assert.ok(recovery.passed && !recovery.publicApproval);
  const bytes=await read(pickerFile);
  assert.equal(createHash("sha256").update(bytes).digest("hex"),pickerSha);
  const picker=JSON.parse(bytes);
  assert.equal(picker.status,"passed-mkv-avc-probe-wide-picker");
  assert.deepEqual(picker.browser,r.browser);
  assert.ok(picker.offline.serverStopped && picker.offline.offline && picker.requests===picker.offline.onlineRequests);
  assert.deepEqual(picker.jobs.map(j=>j.action),["online","online","offline","offline"]);
  return {pickerFile,pickerSha,recovery:recovery.receipt,recoveryPin:recovery.receiptSha256,
    source:recovery.inputSha256,output:recovery.verifiedOutputSha256};
}

export async function verifyProductionInputs(r) {
  const picker=JSON.parse(await read(pickerFile));
  const recovery=JSON.parse(await read(r.wideReference.recovery));
  assert.deepEqual(r.inputs,recovery.inputs);
  assert.deepEqual(r.staged,picker.staged);
  assert.ok(r.staged.directReleaseAssets && !r.staged.privateOnly);
  for (const [key,pin] of Object.entries(picker.sourcePins))
    if (!key.startsWith("scripts/")) assert.equal(r.sourcePins[key],pin,key);
}

export async function verifyWideRelease(baseURL,staged,both) {
  assert.ok(staged.directReleaseAssets && !staged.privateOnly && staged.avcMp4);
  const proof=JSON.parse(await readFile(new URL("../../evidence/2026-12-21-avc-probe-build.json",import.meta.url)));
  assert.equal(createHash("sha256").update(JSON.stringify(proof.build,null,2)+"\n").digest("hex"),
    "59eb3882337aa85428532de71fcb743703be3caa9e7c14c108a067ba230e9955");
  const stem="within-mkv-avc-mp4", dir="engines/mkv-avc-mp4/";
  const glue=staged.build.files[stem+".mjs"];
  assert.deepEqual(proof.build.files[stem+".mjs"],glue);
  const verify=(name,pin)=>verifyStaticAsset(baseURL,dir+name,pin,
    name.endsWith(".wasm") ? /^application\/wasm/ : /^(?:text|application)\/javascript/);
  return Promise.all([verify(stem+".mjs",glue),verify(stem+"-wide.wasm",proof.build.files[stem+".wasm"]),
    ...(both ? [verify(stem+".wasm",staged.build.files[stem+".wasm"])] : [])]);
}

export async function widePublicPicker(page,runtime,report) {
  assert.equal(await page.evaluate(()=>typeof window.__WITHIN_TEST__),"undefined");
  const [high,ordinary]=report.inputs;
  const checks=report.picker=[];
  for (const group of [[high],[ordinary,high],[ordinary]]) {
    const names=group.map(f=>path.join(runtime.directory,f.name));
    await page.getByTestId("file-input").evaluate(n=>{n.value="";});
    const selected=await selectOwnedLocalBrowserFiles(page,names,runtime.directory);
    const notice=page.getByTestId("mkv-startup-timing");
    if (group.includes(high)) {
      await notice.filter({hasText:group.length>1?/^File 2:.*5 MB/:/^The first 3.*5 MB/}).waitFor({timeout:15000});
    } else {
      await page.getByTestId("media-inspection-status").getByText(/bounded local header reads/).filter({hasText:ordinary.name}).waitFor({state:"attached",timeout:15000});
      await notice.waitFor({state:"detached"});
    }
    const format=page.getByTestId("format-select");
    await page.waitForFunction(()=>document.querySelector('[data-testid="format-select"]')?.value==="mkv-to-mp4-avc");
    assert.ok(await page.getByTestId("convert-button").isDisabled());
    checks.push({selected,id:await format.inputValue(),notice:await notice.count()?await notice.innerText():null});
    if(group.length===1 && group[0]===high) {
      await format.selectOption("mkv-to-mov");
      assert.doesNotMatch(await notice.innerText(),/5 MB/);
      await format.selectOption("mkv-to-m4a");
      await notice.waitFor({state:"detached"});
    }
  }
}
