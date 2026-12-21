import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { inspectRelease, releaseFiles, checkReleaseIdentity, prefix } from "../scripts/report-avc-wide-release.mjs";
import { pickerFile } from "../scripts/lib/check-avc-wide-release.mjs";

test("packaged wide binary qualifies on the same 5.39 GB source after two late interruptions",async()=>{
  const data=await inspectRelease();
  assert.ok(data.passed && data.publicApproval);
  assert.deepEqual(data.rows.map(r=>r.outcome),["saved","cancelled","saved","write rejected","saved"]);
  assert.ok(data.rows.every(r=>r.peakMiB<=250 && r.cleanupMiB<=96 && r.valid>0 && !r.unavailable && r.storageAfter===0));
  assert.ok(data.rows.every(r=>r.verified ? r.outputBytes===5389027555 : r.outputBytes>=2**32 && r.outputBytes<5389027555));
  assert.equal(data.inputBytes,5388722601);
  assert.equal(data.verifiedOutputSha256,"8f757484ba2467b5d0c539832ede351e859c504e0cfca925dbc99717edd8fb7e");
  for (const [ext,body] of Object.entries(releaseFiles(data)))
    assert.equal(await readFile(prefix+"."+ext,"utf8"),body);
  const receipt=JSON.parse(await readFile(data.receipt));
  const picker=JSON.parse(await readFile(pickerFile));
  for (const mutate of [
    r=>r.staged.privateOnly=true,
    r=>r.sourcePins["workers/media-remux.ts"]="0".repeat(64),
    r=>r.engineRequests.push("/engines/mkv-avc-mp4/within-mkv-avc-mp4.wasm"),
    r=>r.jobs[0].automatic=false,
    r=>r.jobs[2].startupNotice="standard probe",
    r=>r.inputs[0].sha256="0".repeat(64)
  ]) {
    const copy=structuredClone(receipt);
    mutate(copy);
    await assert.rejects(checkReleaseIdentity(copy,picker));
  }
});
