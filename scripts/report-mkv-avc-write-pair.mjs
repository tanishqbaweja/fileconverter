import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { replay } from "./lib/mkv-iso-clock-replay.mjs";
import { checkedReleaseSave } from "./lib/mkv-iso-release-evidence.mjs";

const root = new URL("../",import.meta.url);
const order = ["current","slot","slot","current","current","slot","slot","current"];
const median = items => {
  const values = items.toSorted((a,b) => a-b);
  assert.equal(values.length,4);
  return (values[1]+values[2])/2;
};
export function pairedTime(rows) {
  assert.deepEqual(rows.map(r => r.writer), order);
  const pairs = [];
  for (let i = 0; i < 8; i+=2) {
    const pair = rows.slice(i,i+2);
    const current = pair.find(r => r.writer === "current").elapsedMs;
    const slot = pair.find(r => r.writer === "slot").elapsedMs;
    assert.ok([current,slot].every(ms => Number.isFinite(ms) && ms>0));
    pairs.push({ first: pair[0].writer, current, slot, improvementPercent: (current-slot)*100/current });
  }
  const wins = pairs.filter(p => p.improvementPercent > 0).length;
  const medianPercent = median(pairs.map(p => p.improvementPercent));
  return { pairs, wins, medianPercent, currentMedianMs: median(pairs.map(p => p.current)),
    slotMedianMs: median(pairs.map(p => p.slot)), speedScreenPassed: wins >= 3 && medianPercent >= 5 };
}

export async function checkedComparison(file, pin) {
  const [report, release] = await Promise.all([
    replay(file,pin),
    replay("evidence/2026-12-21T10-37-40-091Z-mkv-avc-mp4.json",
      "44e41027be4d56fdb1a6b04f7a308039ca192402817c57249b602d1a5b00539b"),
  ]);
  assert.equal(report.status,"completed-mkv-avc-slot-comparison");
  assert.deepEqual(report.failures,[]);
  assert.deepEqual(report.pageErrors,[]);
  assert.deepEqual(report.inputs,release.inputs);
  assert.deepEqual(report.browser,release.browser);
  assert.deepEqual(report.staged,release.staged);
  assert.equal(report.conversions,8);
  assert.deepEqual(report.writePair,{order,minimumWins:3,minimumMedianPercent:5});
  const rows = report.jobs.map((j,index) => {
    assert.equal(j.round,index+1);
    assert.equal(j.action,"save");
    assert.equal(j.id,"mkv-to-mp4-avc");
    const checked = checkedReleaseSave(report.inputs[0],j,release.jobs[0]);
    const t = j.metrics.mkvOutputTransfer;
    if (j.writer === "slot") {
      assert.equal(t.strategy,"copy");
      assert.deepEqual(t.avcSlot,{capacityBytes:262144,allocations:1,released:true});
      assert.ok(!t.borrowedBytes && !t.slotWorker);
      assert.equal(t.copiedBytes,checked.outputBytes);
      assert.equal(t.pipeline.submitted,t.pipeline.completed);
      assert.equal(t.pipeline.completedBytes,t.copiedBytes);
      assert.ok(t.pipeline.readsDuringWrite>0);
    } else assert.equal(t,undefined);
    return { round:j.round,writer:j.writer,wallMs:j.end-j.start,validSamples:j.memory.validSamples,
      activeOnlyMiB:(j.memory.peak.privateBytes-report.loaded.privateBytes)/1048576,
      ...checked, ...t?.pipeline };
  });
  return { file,pin,browser:report.browser.version,sourceSha256:report.inputs[0].sha256,
    ...pairedTime(rows),rows,publicApproval:false };
}

export const receipt = "evidence/2026-12-21T11-27-01-533Z-mkv-avc-mp4.json";
export const pin = "873cf2c7ff0563ac4368076e74168019523899259d0be38634bd59245f2c54db";
export const stem = receipt.replace(".json","-write-pair");

export function renderPair(proof) {
  const columns = ["round","writer","elapsedMs","wallMs","incrementalPrivateMiB","activeOnlyMiB",
    "cleanupAboveIdleMiB","validSamples","peakQueuedBytes","completed","readsDuringWrite"];
  const csv = [columns.join(","), ...proof.rows.map(j => columns.map(k => j[k] ?? "").join(","))].join("\n")+"\n";
  const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>H.264 MP4 writer comparison</title>
<style>body{max-width:60rem;margin:3rem auto;padding:0 1rem;color:#16334a;font:16px/1.55 system-ui}
section{overflow:auto}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
th,td{padding:.6rem;text-align:left;border-bottom:1px solid #cbd5e1}
meter{width:9rem}a{color:#076460}</style>
<main><p>Within · Windows Chrome ${proof.browser} · Headless</p>
<h1>H.264 MKV to MP4: per-write copy vs reusable slot</h1>
<p>163,327,853 bytes in · 163,338,156 bytes out. Same shipped Wasm, one browser session.
Each save loaded the same app build. A direct handle replaced the native picker. Eight identical
outputs with independent packet and decoded-content verification. Only one write at a time.</p>
<p>The slot won ${proof.wins}/4 pairs. Median paired reduction: ${proof.medianPercent.toFixed(2)}%.
Positive means faster. Screen requires three wins and a median of at least 5%.
Engine times exclude validation. No cache control, large-file extrapolation or release approval.</p>
<section><table><thead><tr><th>Run</th><th>Writer</th><th>Seconds</th><th>Time (0–5 s)</th><th>Peak MiB</th>
<th>Cleanup MiB</th><th>Samples</th></tr></thead><tbody>
${proof.rows.map(j => `<tr><td>${j.round}</td><td>${j.writer}</td><td>${(j.elapsedMs/1000).toFixed(3)}</td>
<td><meter min="0" max="5000" value="${j.elapsedMs}"></meter></td><td>${j.incrementalPrivateMiB.toFixed(3)}</td>
<td>${j.cleanupAboveIdleMiB.toFixed(3)}</td><td>${j.validSamples}</td></tr>`).join("\n")}</tbody></table></section>
<p>Peak is the entire process tree above blank Chrome during conversion (250 MiB limit).
Cleanup is relative to loaded idle (96 MiB limit). <a href="${proof.file.slice(9)}">Evidence</a></p></main></html>\n`;
  return { json:JSON.stringify(proof,null,2)+"\n", csv,html };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2];
  assert.ok(mode === "--write" || mode === "--check");
  const proof = await checkedComparison(receipt,pin);
  for(const [ext,content] of Object.entries(renderPair(proof))) {
    const target = new URL(stem+"."+ext,root);
    if(mode === "--write") await writeFile(target,content,{flag:"wx"});
    else assert.equal(await readFile(target,"utf8"),content);
  }
  console.log(proof.pairs, proof.medianPercent, proof.wins);
}
