import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { inspectRecovery, recoveryAction, prefix, recoveryFiles } from "../scripts/report-avc-wide-recovery.mjs";

test("same high-rate MKV and output after two late interruptions; all five recovery windows count", async()=>{
  const report=await inspectRecovery();
  assert.equal(report.publicApproval,false);
  assert.equal(report.passed,true);
  assert.deepEqual(report.rows.map(row=>row.outcome),["saved","cancelled","saved","write rejected","saved"]);
  assert.deepEqual(report.rows.map(row=>row.verified),[true,false,true,false,true]);
  assert.ok(report.rows.every(row=>row.valid>0 && !row.unavailable && row.storageAfter===0 && row.peakMiB<=250 && row.cleanupMiB<=96));
  assert.equal(report.rows[1].outputBytes,4322390068);
  for (const [ext,body] of Object.entries(recoveryFiles(report)))
    assert.equal(await readFile(prefix+"."+ext,"utf8"),body);
  const receipt=JSON.parse(await readFile(report.receipt));
  for (const job of [receipt.jobs[1],receipt.jobs[3]]) {
    for (const mutate of [
      j=>j.emptyOrAbsent=false,
      j=>j.storageAfter=1024,
      j=>j.metrics.outputBytes=2**32-1,
      j=>j.metrics.mkvOutputTransfer.avcSlot.released=false,
      j=>j.metrics.pendingOperations=1,
      j=>j.action="save"
    ]) {
      const copy=structuredClone(job);
      mutate(copy);
      assert.throws(()=>recoveryAction(copy,receipt.jobs[0]));
    }
  }
});
