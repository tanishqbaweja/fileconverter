import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { promisify } from "node:util";
import { readBuiltMkvConverterPage, stagePrivateMkvStaticPackage, verifyStaticAsset, verifyPrivateMkvStaticAssets } from "./mkv-static-package.mjs";
import { mkvHevcRegressionFixture as seed } from "./mkv-exact-aac-staged-reference.mjs";
import { auditPipelineOriginal } from "./mkv-pipeline-original.mjs";
import { hashLocalFile } from "./linux-mkv-scale.mjs";
import { prepareDualTrack, validateDualTrack, readAudioPlans, dualTrackPins } from "./mkv-dual-track.mjs";
import { selectOwnedLocalBrowserFile } from "./select-owned-local-browser-file.mjs";
import { selectExactLocalOriginal } from "./mpeg2-original-gate.mjs";
import { inspectStressHostMemory } from "./host-memory-preflight.mjs";
import { settleTree } from "./protected-mkv-mov.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";
import { observeMkvWorkerLifetimes } from "./mkv-worker-lifetimes.mjs";
import { assertOpfsOutputValidationBackingUnchanged, bindProtectedMkvOutputValidationBacking,
  bindSustainedMkvOutputValidationBacking } from "./opfs-output-validation-backing.mjs";

const marker = "private corrected writer";
const MiB = 1048576;
const small = "evidence/2026-12-21T07-27-47-265Z-mkv-transfer-small.json";
const originalProof = "evidence/2026-12-21T07-03-55-762Z-mkv-transfer-original-repeats.json";

async function build(root, runtime, enabled) {
  const env = { ...runtime.env, WITHIN_LOCAL_MKV_PICKER: enabled ? "1" : "0" };
  await promisify(execFile)(process.execPath, ["scripts/run-vinext.mjs", "build"],
    { cwd: root, windowsHide: true, env, timeout: 180000, maxBuffer: 4*MiB });
  const page = await readBuiltMkvConverterPage(root);
  const data = await readFile(path.join(root, "dist/client", page.relative), "utf8");
  assert.equal(data.includes(marker), enabled, "Unexpected picker code in the built bundle");
  return page;
}
export async function preparePicker(root, runtime, report, { syntheticOnly = false, dual = false } = {}) {
  if (dual) assert.ok(syntheticOnly);
  report.syntheticOnly = syntheticOnly;
  const bytes = await readFile(path.join(root, small));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), "c7567132d63a1496fba6f43b1f9d7d492a3e9296a797a0d7fb55d96633699e3a");
  const previous = JSON.parse(bytes), [arm] = previous.arms, fixture = arm.cases[0];
  assert.ok(fixture.validation.fullDecode && fixture.validation.completeDecodedVideoAndPcmEqual);
  report.references = [
    { file: small, inputBytes: previous.fixture.bytes, inputSha256: previous.fixture.sha256,
      outputBytes: fixture.metrics.outputBytes, outputSha256: fixture.validation.outputSha256 },
  ];
  if (syntheticOnly) assert.equal(report.originalBefore, undefined);
  else {
    const proof = await auditPipelineOriginal(originalProof, "f61d3609e4b47e6f3b3851427c80f18255a72673d58d74ef205115d44c870d17");
    assert.ok(proof.passed && proof.jobs.length === 4);
    const ref = proof.report.arms[0].cases[0];
    assert.deepEqual(proof.report.originalBefore, report.originalBefore);
    report.references.push({ file: originalProof, inputBytes: report.originalBefore.bytes, inputSha256: report.originalBefore.sha256,
      outputBytes: ref.metrics.outputBytes, outputSha256: ref.validation.outputSha256 });
  }
  for (const [file, hash] of Object.entries(previous.sourcePins)) {
    if (!/^(lib|app|workers)\//.test(file) || file === "app/converter/ConverterApp.tsx") continue;
    assert.equal(await hashLocalFile(path.join(root, file)), dual ? dualTrackPins.sources[file] ?? hash : hash, file);
  }
  report.workers = [arm.releaseWorker, arm.fileWorker].map(({ asset, sha256 }) => ({ asset, sha256 }));
  if (dual) report.workers[0] = dualTrackPins.worker;
  try {
    report.pickerPage = await build(root, runtime, true);
    for (const w of report.workers) {
      assert.equal(await hashLocalFile(path.join(root, "dist/client", w.asset.slice(1))), w.sha256, w.asset);
    }
    report.staged = await stagePrivateMkvStaticPackage({ root, directory: runtime.directory });
  } finally {
    // Even a failed stage must not leave the opt-in bundle as the default build.
    report.publicPage = await build(root, runtime, false);
  }
  assert.notEqual(report.pickerPage.sha256, report.publicPage.sha256);
  const sw = path.join(runtime.directory, "site/client/sw.js");
  const shipped = path.join(root, "dist/client/sw.js");
  const local = await readFile(sw, "utf8");
  const standard = await readFile(shipped, "utf8");
  const engines = Object.values(report.staged.layout).filter(p => /\.(mjs|wasm)$/.test(p));
  assert.equal(engines.length, 2);
  for (const asset of engines) {
    assert.ok(local.includes(JSON.stringify("/"+asset)) && !standard.includes(asset));
  }
  report.privateWorkerDigest = await hashLocalFile(sw);
  report.publicWorkerDigest = await hashLocalFile(shipped);
  assert.notEqual(report.privateWorkerDigest, report.publicWorkerDigest);
  const input = path.join(root, seed.file);
  assert.equal(await hashLocalFile(input), seed.sha256);
  const target = path.join(runtime.directory, "within-test-scaled-hevc.mkv");
  if (dual) {
    report.dual = await prepareDualTrack(runtime, input, target);
    const h264 = path.join(root, "fixtures/media/remux-source.mkv");
    assert.equal(await hashLocalFile(h264), "3d0baf6159dcf7219ba4ef8f29b265a26a2fccfb3eefa002e902ca24de68a84d");
    report.previewInput = await prepareDualTrack(runtime, h264, "within-test-dual-preview.mkv", "h264");
    report.references = [{ inputBytes: report.dual.bytes, inputSha256: await hashLocalFile(target) }];
    report.preLaunch = await inspectStressHostMemory();
    assert.ok(report.preLaunch.safeToStart);
    return;
  }
  await promisify(execFile)("C:/ffmpeg/bin/ffmpeg.exe", ["-v", "error", "-n", "-copyts", "-stream_loop", "1",
    "-i", input, "-map", "0", "-c", "copy", "-avoid_negative_ts", "disabled", "-fflags", "+bitexact", target],
  { windowsHide: true, cwd: runtime.directory, env: runtime.env, timeout: 60000, maxBuffer: 65536 });
  assert.equal((await lstat(target)).size, previous.fixture.bytes);
  assert.equal(await hashLocalFile(target), previous.fixture.sha256);
  report.preLaunch = await inspectStressHostMemory();
  assert.ok(report.preLaunch.safeToStart);
}

export async function verifyPicker(origin, report) {
  const jsMime = /^(?:text|application)\/javascript(?:;|$)/i;
  report.pageBinding = await verifyStaticAsset(origin, report.pickerPage.relative, report.pickerPage, jsMime);
  return verifyPrivateMkvStaticAssets(origin, report.staged);
}

async function chooseFile(page, job, name) {
  const select = page.getByTestId("format-select"), button = page.getByTestId("convert-button");
  await page.getByTestId("private-mkv-picker").waitFor();
  await page.getByTestId("media-inspection-status").getByText(/These stream facts came from bounded local header reads/)
    .waitFor({ state: "attached", timeout: 15000 });
  job.initial = await select.inputValue();
  assert.notEqual(job.initial, "mkv-to-mp4");
  await select.selectOption("mkv-to-mp4");
  assert.match(await select.locator("option:checked").innerText(), /private corrected writer/);
  job.limits = await page.locator(".limitations").textContent();
  assert.match(job.limits, /directly to the selected file/);
  assert.doesNotMatch(job.limits, /quota-preflighted/);
  assert.ok(await button.isDisabled());
  const picker = page.getByRole("button", { name: /Choose destination file/ });
  await picker.click();
  assert.ok(await button.isDisabled());
  assert.equal(await page.evaluate(async () => (await (await navigator.storage.getDirectory()).entries().next()).done), true);
  job.dismissalLeftNoFile = true;
  await picker.click();
  await page.locator(".destination-button").filter({ hasText: name }).waitFor({ timeout: 5000 });
  assert.ok(await button.isEnabled());
  return button;
}

export async function checkMkvPicker({ runtime, page, browser, profile, report, samples, drain, original, origin, debugPort }) {
  const debugPath = (await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).trim().split(/\r?\n/)[1];
  assert.match(debugPath, /^\/devtools\/browser\/[a-f0-9-]+$/);
  const watch = await observeMkvWorkerLifetimes({ browser, page, origin,
    socketUrl: "ws://127.0.0.1:" + debugPort + debugPath });
  report.lifetimes = watch.record;
  report.jobs = [];
  try {
    await page.goto(origin + "/");
    await page.locator(".readiness.ready").filter({ hasText: /^Ready$/ }).waitFor({ state: "attached", timeout: 15000 });
    assert.equal(page.url(), origin + "/");
    assert.equal(await page.evaluate(() => typeof window.__WITHIN_TEST__), "undefined");
    assert.ok(await page.evaluate(() => crossOriginIsolated));
    // Only the OS picker is substituted. The coordinator and both production
    // workers receive an actual FileSystemFileHandle. No test-mode messages.
    await page.evaluate(async () => {
      const dir = await navigator.storage.getDirectory();
      if (!(await dir.entries().next()).done) throw new Error("Expected fresh storage");
      const allowed = ["within-test-scaled-hevc.mp4", "test.mp4"];
      let calls = 0;
      Object.defineProperty(window, "showSaveFilePicker", { configurable: true, value: async options => {
        const wanted = allowed[Math.floor(calls/2)];
        if (!wanted || options.suggestedName !== wanted) throw new Error("Unexpected destination proposal");
        if (++calls % 2) throw new DOMException("Dismissed", "AbortError");
        return dir.getFileHandle(wanted, { create: true });
      } });
    });
    report.loaded = await settleTree(drain, samples);
    await page.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL === location.origin + "/sw.js",
      undefined, { timeout: 10000 });
    report.controlled = true;
    await watch.capture("loaded");
    for (const [index, reference] of report.references.entries()) {
      await drain();
      const source = index ? original : path.join(runtime.directory, "within-test-scaled-hevc.mkv");
      const name = index ? "test.mp4" : "within-test-scaled-hevc.mp4";
      const job = { index, selection: index ? await selectExactLocalOriginal(page, source) :
        await selectOwnedLocalBrowserFile(page, source, runtime.directory) };
      report.jobs.push(job);
      const snapshot = phase => watch.capture((index+1) + "-" + phase);
      try {
        const button = await chooseFile(page, job, name);
        if (report.dual) {
          job.plan = await page.getByTestId("media-conversion-plan").innerText();
          assert.match(job.plan, /HEVC/);
          assert.ok((job.plan.match(/AAC/g) ?? []).length >= 2);
          job.audioPlans = await readAudioPlans(page);
        }
        // textContent contains a decorative aria-hidden arrow. Read the
        // same accessible name that keyboard and screen reader users get.
        const completed = page.getByRole("button", { name: "Convert again", exact: true });
        assert.equal(await completed.count(), 0);
        await drain();
        const first = samples.length;
        job.start = Date.now();
        await button.click();
        let checked = first;
        for (;;) {
          await pause(120);
          await drain();
          for (const s of samples.slice(checked)) {
            if (Date.parse(s.timestamp) < job.start) continue;
            assert.ok(s.processes && s.privateBytes !== null, "Missing active private bytes");
            assert.ok(s.privateBytes - report.blank.privateBytes <= 250 * MiB, "Whole Chrome tree exceeded 250 MiB");
          }
          checked = samples.length;
          assert.ok(Date.now() - job.start <= (index ? 300000 : 20000), "Picker save deadline");
          assert.deepEqual(report.forbiddenRequests, []);
          assert.deepEqual(report.pageErrors, []);
          const status = await page.evaluate(() => ({
            elapsed: document.querySelector(".live-metrics")?.textContent?.slice(0,512),
            problem: Boolean(document.querySelector('[role="alert"]')),
          }));
          if (await completed.isVisible()) {
            job.end = Date.now();
            job.terminalMetrics = status.elapsed;
            break;
          }
          if (status.problem) throw new Error("Picker save reported a visible error");
          if (status.elapsed && !job.activeMetrics) {
            job.activeMetrics = status.elapsed;
            await snapshot("writing");
          }
        }
        await snapshot("terminal");
        const bind = index ? bindProtectedMkvOutputValidationBacking : bindSustainedMkvOutputValidationBacking;
        const size = report.dual ? await page.evaluate(async key => {
          const dir = await navigator.storage.getDirectory();
          return (await (await dir.getFileHandle(key)).getFile()).size;
        }, name) : reference.outputBytes;
        const binding = await bind(page, profile, name, size);
        job.binding = binding.proof;
        try {
          job.outputSha256 = await hashLocalFile(binding.file);
          if (report.dual) {
            job.outputBytes = size;
            await validateDualTrack(runtime, report.dual, binding.file, job);
            assert.equal(job.outputSha256, "108204d4144fc7861fc83d151c40bd2524c5a9a826fc20e3877e2370de5df31c");
            assert.equal(await hashLocalFile(source), reference.inputSha256);
          } else assert.equal(job.outputSha256, reference.outputSha256);
        } finally { await assertOpfsOutputValidationBackingUnchanged(binding); }
        report.conversions++;
      } finally {
        if (job.start && !job.end) {
          const cancel = page.getByRole("button", { name: "Cancel safely", exact: true });
          if (await cancel.isVisible()) {
            await cancel.click();
            await cancel.waitFor({ state: "hidden", timeout: 30000 });
          }
          job.end = Date.now();
        }
        job.outputRemoved = await page.evaluate(async target => {
          const dir = await navigator.storage.getDirectory();
          for await (const [key, file] of dir.entries()) {
            if (key !== target || file.kind !== "file") throw new Error("Unexpected output");
            await dir.removeEntry(key);
          }
          return (await dir.entries().next()).done;
        }, name);
        assert.ok(job.outputRemoved);
      }
      job.after = await settleTree(drain, samples);
      const after = await snapshot("cleanup");
      assert.deepEqual(after.readers, []);
      assert.ok(after.realms?.every(r => r.type !== "worker"));
      job.memory = summarizeProtectedWindow(samples, { start: job.start, end: job.end }, report.blank.privateBytes);
      assert.equal(job.memory.unavailableSamples, 0);
      job.cleanupMiB = (job.after.privateBytes - report.loaded.privateBytes) / MiB;
      assert.ok(job.cleanupMiB <= 96);
      for (const list of [watch.record.targets, watch.record.playwright]) {
        assert.equal(list.length, (index+1)*3);
        assert.ok(list.every(w => w.closed >= w.born && w.closed <= after.startedAt));
      }
    }
    if (report.dual) {
      report.previewSelection = await selectOwnedLocalBrowserFile(page,
        path.join(runtime.directory, "within-test-dual-preview.mkv"), runtime.directory);
      const select = page.getByTestId("format-select");
      await page.getByTestId("media-conversion-plan").filter({ hasText: /Stream 1: H\.264/ }).waitFor({ timeout: 10000 });
      report.previewPlans = {};
      for (const ext of ["mov", "3gp"]) {
        await select.selectOption("mkv-to-" + ext);
        const notes = await readAudioPlans(page);
        assert.ok(notes.every(s => s.includes(ext.toUpperCase() + " track edit list")));
        report.previewPlans[ext] = notes;
      }
    }
    for (const asset of report.served.filter(a => /\.(?:mjs|wasm)$/.test(a.relative)))
      assert.ok(report.engineRequests.includes("/" + asset.relative));
    const script = await readFile(path.join(runtime.directory, "site/client/sw.js"), "utf8");
    const pinned = JSON.parse(/^const buildPaths = (\[.*\]);$/m.exec(script)[1]);
    report.cache = await page.evaluate(async paths => {
      const names = await caches.keys();
      if (names.length !== 1) throw new Error("Unexpected service worker cache inventory");
      const requests = await (await caches.open(names[0])).keys();
      if (requests.length > 256) throw new Error("Unexpected cache size");
      return { count: requests.length, invalid: requests.filter(req => {
        const url = new URL(req.url);
        return req.method !== "GET" || url.origin !== location.origin || url.search || url.hash ||
          !["/", "/manifest.webmanifest", "/THIRD_PARTY_NOTICES.txt", "/icon.svg", "/og.png"].includes(url.pathname) &&
          !paths.includes(url.pathname);
      }).length };
    }, pinned);
    assert.ok(report.cache.count > 0 && report.cache.invalid === 0);
  } finally { await watch.close(); }
}
