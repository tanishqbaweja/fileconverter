import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { open, readFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { promisify } from "node:util";
import { selectExactLocalOriginal } from "./mpeg2-original-gate.mjs";
import { settleTree } from "./protected-mkv-mov.mjs";
import { cancelBrowserConversionBeforeCleanup } from "./cancel-browser-conversion-before-cleanup.mjs";
import { bindProtectedM4aOutputValidationBacking, bindProtectedRawAac, assertOpfsOutputValidationBackingUnchanged } from "./opfs-output-validation-backing.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";
import { headerProtectedReference, readHeaderProtectedReference } from "./mkv-header-protected-reference.mjs";
import { compareExtractedM4a, probeMkvSustainedAac } from "./mkv-sustained-aac-fidelity.mjs";
import { readMkvMp4TimelineBoxes } from "./mkv-mp4-timeline-boxes.mjs";

async function verifyIndex(file, size) {
  const reader = await open(file, "r");
  const at = async (pos, length) => {
    assert.ok(pos >= 0 && length <= 131072 && pos + length <= size);
    const data = Buffer.alloc(length);
    assert.equal((await reader.read(data, 0, length, pos)).bytesRead, length);
    return data;
  };
  try {
    const trailer = await at(size - 16, 16);
    assert.equal(trailer.toString("ascii", 4, 8), "mfro");
    const extent = trailer.readUInt32BE(12), end = size - extent;
    const index = await at(end, extent);
    assert.equal(index.toString("ascii", 4, 8), "mfra");
    assert.equal(index.readUInt32BE(0), extent);
    assert.equal(index.toString("ascii", 12, 16), "tfra");
    assert.equal(index.readUInt32BE(16), 0x01000000);
    assert.equal(index.readUInt32BE(24), 0);
    const count = index.readUInt32BE(28);
    assert.equal(extent, 48 + count * 19);
    let position = 0, checked = 0, boxes = 0;
    while (position < end) {
      assert.ok(++boxes <= 14000);
      const header = await at(position, 8), length = header.readUInt32BE(0);
      assert.ok(length >= 8 && position + length <= end);
      if (header.toString("ascii", 4) === "moof") {
        assert.equal(index.readBigUInt64BE(40 + checked * 19), BigInt(position));
        checked++;
      }
      position += length;
    }
    assert.ok(checked > 2000 && count === checked);
    return { checked, extent, boxes };
  } finally { await reader.close(); }
}

async function validateRaw({ file, job, original, prior, sourcePcm, exec, proof }) {
  const media = proof.structure;
  const [track] = media.streams;
  assert.equal(media.streams.length, 1);
  assert.deepEqual([media.format.format_name, Number(media.format.size), track.codec_name, track.profile, track.sample_rate, track.channels],
    ["aac", job.metrics.outputBytes, "aac", "HE-AAC", "48000", 6]);
  if (prior) {
    assert.equal(proof.sha256, prior.sha256);
    proof.fullValidationByIdenticalBytes = true;
  } else {
    const payload = async (src, strip) => (await exec("ffmpeg", ["-nostdin", "-xerror", "-threads", "1", "-i", src,
      "-map", "0:a:0", "-c:a", "copy", ...(strip ? ["-bsf:a", "aac_adtstoasc"] : []),
      "-f", "hash", "-hash", "sha256", "-"])).trim();
    proof.packets = Number(await exec("ffprobe", ["-select_streams", "a:0", "-count_packets", "-show_entries",
      "stream=nb_read_packets", "-of", "default=nw=1:nk=1", file]));
    assert.equal(proof.packets, 289221);
    proof.sourcePayload = await payload(original, false);
    assert.match(proof.sourcePayload, /^SHA256=[a-f0-9]{64}$/);
    proof.payload = await payload(file, true);
    assert.equal(proof.payload, proof.sourcePayload);
    console.log(JSON.stringify({ status: "validating-trimmed-raw-pcm", packets: proof.packets }));
    proof.missingSkipSamples = 5058;
    proof.trimmedPcm = (await exec("ffmpeg", ["-nostdin", "-xerror", "-threads", "1", "-i", file,
      "-map", "0:a:0", "-af", "atrim=start_sample=5058", "-c:a", "pcm_s16le", "-f", "streamhash", "-hash", "sha256", "-"])).trim();
    assert.equal(proof.trimmedPcm, sourcePcm);
  }
  proof.passed = true;
}

async function validate({ file, job, runtime, original, prior, sourcePcm, raw }) {
  const options = { env: runtime.env, cwd: runtime.directory, windowsHide: true, timeout: 480000, maxBuffer: 65536 };
  const exec = async (app, args) => (await promisify(execFile)("C:/ffmpeg/bin/" + app + ".exe", ["-v", "error", ...args], options)).stdout;
  const proof = job.validation = {};
  const digest = createHash("sha256");
  for await (const data of createReadStream(file, { highWaterMark: 262144 })) digest.update(data);
  proof.sha256 = digest.digest("hex");
  proof.structure = JSON.parse(await exec("ffprobe", ["-show_entries",
    "stream=codec_name,profile,sample_rate,channels,channel_layout,start_time,duration:stream_tags=language:format=format_name,duration,size", "-of", "json", file]));
  if (raw) return validateRaw({ file, job, original, prior, sourcePcm, exec, proof });
  const { streams, format } = proof.structure;
  assert.equal(streams.length, 1);
  const [audio] = streams;
  assert.deepEqual([audio.codec_name, audio.profile, audio.sample_rate, audio.channel_layout, audio.channels, audio.tags?.language],
    ["aac", "HE-AAC", "48000", "5.1", 6, "hin"]);
  assert.ok(format.format_name.split(",").includes("m4a"));
  assert.equal(Number(format.size), job.metrics.outputBytes);
  assert.ok(Math.abs(Number(format.duration) - 12340.096) < 0.05);
  proof.timeline = await readMkvMp4TimelineBoxes(file, { protectedPrefix: true });
  const [track] = proof.timeline.tracks;
  assert.deepEqual([track.kind, track.timeScale, track.firstFragmentDecodeTimeTicks, track.edits.length, track.edits[0]?.mediaTimeTicks],
    ["soun", 48000, "0", 1, "5058"]);
  proof.index = await verifyIndex(file, job.metrics.outputBytes);
  if (prior) {
    assert.equal(proof.sha256, prior.sha256);
    proof.fullValidationByIdenticalBytes = true;
  } else {
    console.log(JSON.stringify({ status: "validating-every-aac-packet", outputBytes: job.metrics.outputBytes, index: proof.index }));
    proof.packets = await compareExtractedM4a(probeMkvSustainedAac(original, options), probeMkvSustainedAac(file, options));
    assert.equal(proof.packets.packets, 289221);
    assert.equal(proof.packets.initialSkipSamples, 5058);
    console.log(JSON.stringify({ status: "validating-full-decoded-pcm", count: proof.packets.packets }));
    proof.decodedPcm = (await exec("ffmpeg", ["-xerror", "-threads", "1", "-i", file,
      "-map", "0:a:0", "-c:a", "pcm_s16le", "-f", "streamhash", "-hash", "sha256", "-"])).trim();
    assert.equal(proof.decodedPcm, sourcePcm);
  }
  proof.passed = true;
}

async function originalAudio(root, report) {
  const bytes = await readFile(path.join(root, headerProtectedReference.file));
  const prior = JSON.parse(bytes);
  readHeaderProtectedReference(bytes, prior.candidateBuild);
  assert.deepEqual(report.originalBefore, prior.originalBefore);
  report.audioReference = headerProtectedReference;
  return prior.arms[0].cases[0].validation.aac.sourcePcm;
}

export async function checkOriginalM4a({ root, runtime, page, profile, report, samples, drain, original, fresh, recovery, raw, rawReference, baseURL }) {
  const sourcePcm = await originalAudio(root, report);
  const outputName = raw ? "test.aac" : "test.m4a";
  let prior;
  if (rawReference) {
    const file = "evidence/" + rawReference[2] + "-mkv-raw-clean.json";
    const bytes = await readFile(path.join(root, file));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), rawReference[3]);
    const earlier = JSON.parse(bytes);
    assert.equal(earlier.status, "passed-mkv-raw-clean");
    for (const key of ["sourcePins", "browser", "staged", "originalBefore"]) assert.deepEqual(earlier[key], report[key], key);
    assert.deepEqual(earlier.originalAfter, report.originalBefore);
    assert.deepEqual(earlier.forbiddenRequests, []);
    assert.ok(earlier.ownedRuntimeRemoved && earlier.birthCleanup.allObservedBirthsAbsent);
    assert.equal(earlier.jobs.length, 1);
    const [first] = earlier.jobs;
    assert.ok(first.outputRemoved && first.memory.incrementalPrivateMiB <= 250 && first.memory.unavailableSamples === 0 &&
      first.cleanupAboveIdleMiB <= 96 && first.validation.passed);
    prior = first.validation;
    assert.equal(prior.trimmedPcm, sourcePcm);
    assert.equal(prior.packets, 289221);
    assert.equal(prior.payload, prior.sourcePayload);
    assert.match(prior.payload, /^SHA256=[a-f0-9]{64}$/);
    report.contentReference = { file, sha256: rawReference[3] };
  } else if (!raw && !fresh && (recovery || report.staged)) {
    const file = "evidence/2026-12-20T15-05-59-196Z-m4a-original.json", sha256 = "1f865b6ad497e3edb6cd3e8bf4703c991be74db2db81ac27d4cf19d5f569c824";
    const bytes = await readFile(path.join(root, file));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), sha256);
    const reference = JSON.parse(bytes);
    if (report.staged) {
      assert.deepEqual(reference.originalBefore, report.originalBefore);
      assert.deepEqual(reference.originalAfter, report.originalBefore);
      const v = reference.jobs[0].validation;
      assert.ok(v.passed && v.packets.packetBytesIdentical && v.packets.packets === 289221 && v.packets.initialSkipSamples === 5058);
      report.contentReference = { file, sha256 };
    } else for (const [name, pin] of Object.entries(reference.sourcePins)) {
      if (name !== "scripts/lib/check-original-m4a.mjs" && name !== "scripts/check-mkv-publication-hold.mjs")
        assert.equal(report.sourcePins[name], pin, name);
    }
    if (!report.staged) assert.deepEqual(reference.browser, report.browser);
    assert.equal(reference.status, "passed-m4a-original-three");
    prior = reference.jobs[0].validation;
    assert.equal(prior.decodedPcm, sourcePcm);
    if (!report.staged) report.sameSessionReference = { file, sha256 };
  } else if (fresh) {
    const file = "evidence/" + fresh[1] + (report.staged ? "-mkv-aac-original.json" : "-m4a-original.json");
    const bytes = await readFile(path.join(root, file));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), fresh[2]);
    const earlier = JSON.parse(bytes);
    assert.equal(earlier.status, "passed-m4a-original-three");
    assert.deepEqual(earlier.sourcePins, report.sourcePins);
    assert.deepEqual(earlier.browser, report.browser);
    assert.deepEqual(earlier.originalAfter, report.originalBefore);
    assert.equal(earlier.jobs.length, 3);
    prior = earlier.jobs[0].validation;
    if (report.staged) {
      assert.deepEqual(earlier.staged, report.staged);
      assert.ok(prior.fullValidationByIdenticalBytes);
      assert.equal(earlier.contentReference.sha256, "1f865b6ad497e3edb6cd3e8bf4703c991be74db2db81ac27d4cf19d5f569c824");
      assert.equal(prior.sha256, "a85babe893a484f4d4f68ea20c9b85fe31729aee421f208fbbb3c5fd87203157");
      report.contentReference = earlier.contentReference;
    } else assert.equal(prior.decodedPcm, sourcePcm);
    assert.ok(earlier.ownedRuntimeRemoved && earlier.birthCleanup.allObservedBirthsAbsent);
    for (const j of earlier.jobs) assert.ok(j.outputRemoved && j.validation.passed && j.validation.sha256 === prior.sha256 &&
      j.memory.incrementalPrivateMiB <= 250 && j.cleanupAboveIdleMiB <= 96);
    report.sameSessionReference = { file, sha256: fresh[2] };
  }
  report.loaded = await settleTree(drain, samples);
  report.jobs = [];
  for (let i = 0; i < (recovery ? 4 : fresh || raw === "clean" ? 1 : 3); i++) {
    const cancel = recovery && i === 0, reject = recovery && i === 2;
    if (recovery && i >= 2)
      await page.goto(baseURL + "/?test=1&directory=1" + (reject ? "&fault=write" : ""));
    await page.waitForFunction(() => window.__WITHIN_TEST__?.getState().workerStatus === "ready");
    const job = { selection: await selectExactLocalOriginal(page, original) };
    report.jobs.push(job);
    await page.getByTestId("media-inspection-status").getByText(/These stream facts came from bounded local header reads/).waitFor({ state: "attached" });
    await page.getByTestId("format-select").selectOption(raw ? "mkv-to-aac" : "mkv-to-m4a");
    if (raw) {
      job.trimWarning = await page.getByTestId("media-plan-presentation-1").innerText();
      assert.match(job.trimWarning, /cannot carry.*105\.375 ms/);
    }
    await page.getByTestId("media-plan-stream-1").filter({ hasText: /AAC/ }).waitFor();
    const button = page.getByTestId("convert-button");
    assert.ok(await button.isEnabled());
    await drain();
    job.start = Date.now();
    try {
      await button.click();
      if (cancel) {
        const observed = await page.waitForFunction(() => {
          const s = window.__WITHIN_TEST__.getState();
          const saved = (s.metrics?.outputBytes ?? 0) - (s.metrics?.queuedBytes ?? 0);
          return s.jobState === "running" && saved >= 1048576 ? saved : null;
        }, undefined, { timeout: 15000 });
        job.acknowledgedBeforeCancel = await observed.jsonValue();
        await observed.dispose();
        await page.getByRole("button", { name: "Cancel safely", exact: true }).click();
      }
      let state;
      do {
        await pause(500);
        state = await page.evaluate(() => window.__WITHIN_TEST__.getState());
        job.state = state.jobState;
        job.metrics = state.metrics;
        if (["complete", "cancelled", "error"].includes(job.state)) job.end = Date.now();
        const before = samples.length;
        await drain();
        for (const row of samples.slice(before)) {
          if (row.privateBytes !== null && Date.parse(row.timestamp) >= job.start && Date.parse(row.timestamp) <= (job.end ?? Infinity))
            assert.ok(row.privateBytes - report.blank.privateBytes <= 250 * 1048576, "Full Chrome tree exceeded 250 MiB");
        }
        assert.deepEqual(report.forbiddenRequests, []);
        assert.ok(Date.now() - job.start < 600000);
      } while (!job.end);
      if (cancel || reject) {
        job.error = state.error;
        assert.equal(job.state, cancel ? "cancelled" : "error", state.error ?? "Expected an interrupted extraction");
        if (reject) assert.match(state.error, /destination rejected a bounded write/i);
        assert.deepEqual([job.metrics.pendingOperations, job.metrics.queuedBytes], [0, 0]);
        const reader = job.metrics.mkvInputLifecycle;
        assert.ok(reader.opened > 0 && reader.released === reader.opened && !reader.releaseFailures);
        job.emptyOrAbsent = await page.evaluate(async expected => {
          const directory = await navigator.storage.getDirectory();
          for await (const [name, handle] of directory.entries())
            if (name !== expected || handle.kind !== "file" || (await handle.getFile()).size !== 0) return false;
          return true;
        }, outputName);
        assert.ok(job.emptyOrAbsent);
        continue;
      }
      assert.equal(job.state, "complete", state.error ?? "Incomplete audio copy");
      assert.deepEqual(state.batchOutputNames, [outputName]);
      assert.equal(state.opfsName, null);
      job.warnings = state.warnings;
      const m = job.metrics;
      if (report.staged?.general) {
        assert.equal(m.peakWasmMemoryBytes, 32 * 1048576);
        assert.ok(m.sharedArrayBufferBytes > m.peakWasmMemoryBytes);
      } else if (report.staged) {
        assert.equal(m.peakWasmMemoryBytes, 24 * 1048576);
        assert.ok(m.sharedArrayBufferBytes > 0 && m.sharedArrayBufferBytes < 1048576);
      }
      const reader = m.audioInputTransport, life = m.mkvInputLifecycle;
      assert.equal(reader.strategy, "persistent-byob");
      assert.deepEqual([reader.inFlight, reader.peakInFlight, reader.explicitBufferAllocations], [0, 1, 1]);
      assert.ok(reader.maximumReadBytes <= 262144 && reader.readCalls > 10000);
      assert.ok(life.opened > 0 && life.opened === life.released && !life.releaseFailures);
      assert.ok(m.outputBytes > 240000000 && m.outputBytes <= 256 * 1048576);
      assert.deepEqual([m.peakPendingOperations, m.pendingOperations, m.queuedBytes], [1, 0, 0]);
      for (const k of ["maxReadChunkBytes", "maxWriteChunkBytes", "peakQueuedBytes"]) assert.ok(m[k] > 0 && m[k] <= 262144);
      if (raw) {
        const writes = m.transportWrites;
        assert.equal(writes.capacityBytes, 262144);
        assert.equal(writes.acknowledgedBytes, m.outputBytes);
        assert.ok(writes.nativeWrites >= 289221 && writes.destinationWrites > 900 && writes.destinationWrites <= 1024);
      }
      const bind = raw ? bindProtectedRawAac : bindProtectedM4aOutputValidationBacking;
      const binding = await bind(page, profile, outputName, m.outputBytes);
      job.binding = binding.proof;
      // The external observer only queues 256 rows. Continue draining during
      // the independent native decode, without widening the conversion window.
      let observationError, inFlight;
      const timer = setInterval(() => {
        if (!observationError && !inFlight)
          inFlight = drain().catch(error => { observationError = error; }).finally(() => { inFlight = null; });
      }, 2000);
      try {
        await validate({ file: binding.file, job, runtime, original, prior, sourcePcm, raw });
        prior ??= job.validation;
      } finally {
        clearInterval(timer);
        await inFlight;
        await assertOpfsOutputValidationBackingUnchanged(binding);
      }
      if (observationError) throw observationError;
    } finally {
      job.cleanup = await cancelBrowserConversionBeforeCleanup(page);
      job.outputRemoved = await page.evaluate(async expected => {
        const directory = await navigator.storage.getDirectory();
        for await (const [name, handle] of directory.entries()) {
          if (name !== expected || handle.kind !== "file") throw new Error("Unexpected file in the owned browser directory");
          await directory.removeEntry(name);
        }
        return (await directory.entries().next()).done;
      }, outputName);
      assert.ok(job.outputRemoved);
      job.after = await settleTree(drain, samples);
      if (job.end) job.memory = summarizeProtectedWindow(samples, { start: job.start, end: job.end }, report.blank.privateBytes);
      if (job.end && report.staged) assert.equal(job.memory.unavailableSamples, 0);
      job.cleanupAboveIdleMiB = (job.after.privateBytes - report.loaded.privateBytes) / 1048576;
      assert.ok(job.cleanupAboveIdleMiB <= 96);
    }
    report.conversions++;
    console.log(JSON.stringify({ status: "saved-validated-removed", job: i + 1, elapsedMs: job.metrics.elapsedMs,
      peak: job.memory.incrementalPrivateMiB, cleanup: job.cleanupAboveIdleMiB }));
  }
}
