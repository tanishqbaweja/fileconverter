import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { checkSlotStart,slotSeed } from "../scripts/lib/mkv-avc-scale.mjs";
import { renderScale, scaleProof, slotTrace } from "../scripts/report-mkv-avc-scale.mjs";

test("5.42 GB remux: three identical outputs, failed cleanup recorded, later deletion proven separately", async () => {
  const base = "evidence/2026-12-21T11-46-55-857Z-mkv-avc-mp4";
  const p = await scaleProof(base+".json", "74ae1ecc4eec216ce0de662131c7649b0f41733636309fc1e420d5b707044d86");
  assert.equal(p.passed, false);
  assert.equal(p.publicAcceptance, false);
  assert.equal(p.recovered.observedPids,40);
  assert.equal(p.bytes,5420421371);
  assert.equal(p.outputSha256,"3df22925fc06b17fef388c2e3b671c35ebb0dea166e22cee5aadc2e92e0ebcb5");
  assert.deepEqual(p.rows.map(j=>j.peakMiB),[163.26171875,158.8671875,168.84375]);
  assert.ok(p.rows.every(j=>j.verified && !j.missing && j.outputBytes===5420812642 &&
    j.cleanupMiB <= 96 && j.slotReleased && j.acknowledged === 20978 && j.peakPending === 1));
  assert.deepEqual(p.index.tracks.map(t=>t.above4GiB),[459,459]);
  assert.deepEqual(p.comparison.map(t=>t.inputBytes),[163327853,p.bytes]);
  assert.equal(p.session.sampleCount,11329);
  assert.equal(p.session.missing,0);
  assert.equal(p.session.peak.activeRound,null);
  assert.equal(p.session.peak.incrementMiB,359.99609375);
  assert.equal(p.session.bursts[0].activeSamples,0);
  assert.equal(p.session.bursts[0].atWholeSessionPeakMiB,286.0859375);
  const rendered = renderScale(p);
  assert.match(rendered.html,/original cleanup gate failed/);
  for (const [extension,content] of Object.entries(rendered)) {
    const asset = new URL("../"+base+"-scale."+extension,import.meta.url);
    assert.equal(await readFile(asset,"utf8"),content);
  }
});

test("10.06 GB: automatic stop counts the entire cancellation interval and never promotes a partial MP4", async () => {
  const base = "evidence/2026-12-21T12-36-57-240Z-mkv-avc-mp4";
  const p = await scaleProof(base+".json","285957afcbc1a79d51e2bb9556ae3488c80f09a36754a69fd2a0eb84fb56e4f3");
  assert.ok(p.nearTen && !p.passed && !p.publicAcceptance && !p.outputSha256);
  assert.equal(p.bytes,10055276357);
  assert.equal(p.sha256,"60cfb8092e3f03d5f618fb1f01353abc20391311af405dc12a6c761385fe1825");
  assert.deepEqual(p.comparison.map(j=>j.inputBytes),[163327853,5420421371]);
  assert.equal(p.rows.length,1);
  const [row] = p.rows;
  assert.equal(row.state,"cancelled");
  assert.ok(!row.verified && row.stopped && row.slotReleased && row.storageAfter===0);
  assert.deepEqual([row.bytesAtDecision,row.acknowledgedBytes,row.acknowledged],[8169396430,8170373801,31617]);
  assert.deepEqual([row.peakThroughDecisionMiB,row.peakMiB,row.cleanupMiB],[253.86328125,416.51171875,11]);
  assert.equal(row.peakMiB,p.session.peak.incrementMiB);
  assert.deepEqual([row.valid,p.session.sampleCount,p.session.missing],[2553,3079,0]);
  const {witness} = p.abort;
  assert.equal(p.abort.finalAcknowledgements,4);
  assert.equal(p.abort.elapsedMs,1712);
  assert.equal(witness.serviceBornAfterBrowserMs,180429);
  assert.equal(witness.wholeSessionAfterStop.serviceMiB,270.65625);
  assert.ok(!witness.postStopOutsideActiveWindow && !witness.processesExcluded);
  for (const [ext,contents] of Object.entries(renderScale(p)))
    assert.equal(await readFile(new URL("../"+base+"-scale."+ext,import.meta.url),"utf8"),contents);
});

test("the released probe requires a reproducible 12-picture opening, not the private high-rate fixture", () => {
  const packets = Array.from({length:12}, (_,i)=>({pts:40*i,dts:40*i,duration:40,size:"190123"}));
  assert.equal(checkSlotStart(packets), 8 * 190123);
  assert.equal(slotSeed.seedBytes,4885892);
  assert.ok(slotSeed.seedBytes * slotSeed.seconds > 2 ** 32);
  assert.throws(()=>checkSlotStart(packets.slice(0,11)));
  for (const change of [{dts:undefined},{pts:0},{dts:0},{duration:0},{size:NaN},{size:"900000"}]) {
    const altered = structuredClone(packets);
    Object.assign(altered[3],change);
    assert.throws(()=>checkSlotStart(altered));
  }
});

test("a peak outside the active job remains visible, never replaces the active peak and missing data is null", () => {
  const epoch = Date.UTC(2026,11,21,10);
  const time = ms => new Date(epoch+ms).toISOString();
  const data = {tabOrigin:epoch+100,blank:{privateBytes:100*1048576}, browserBirth:{createdAt:time(0)},
    slotWorkers:{stopped:true,overflow:false,forcedGc:false},jobs:[{round:1,start:epoch+600,end:epoch+900}]};
  const reading = (sequence,ms,mib) => {
    const privateBytes = mib*1048576;
    return {sequence,timestamp:time(ms),privateBytes,processes:[{privateBytes}],rssBytes:privateBytes};
  };
  const native = [reading(1,500,130),reading(2,700,260),reading(3,950,470),
    {sequence:4,timestamp:time(1200),privateBytes:null,processes:null}];
  const proof = slotTrace(data,native);
  assert.equal(proof.peak.incrementMiB,370);
  assert.equal(proof.peak.activeRound,null);
  assert.equal(proof.timeline[0].activeMiB,160);
  assert.equal(proof.timeline[0].peakMiB,370);
  assert.equal(proof.timeline[1].peakMiB,null);
  assert.equal(proof.missing,1);
  const duringStop = slotTrace({...data,jobs:[{round:1,start:epoch+600,stoppedAt:epoch+900,stopComplete:epoch+970}]},native);
  assert.equal(duringStop.peak.activeRound,1);
  assert.equal(duringStop.timeline[0].activeMiB,370);
  assert.throws(()=>slotTrace(data,native.slice(1)));
  native[0].processes[0].privateBytes = 0;
  assert.throws(()=>slotTrace(data,native));
});
