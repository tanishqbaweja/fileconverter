import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { settleTree } from "./protected-mkv-mov.mjs";
import { summarizeProtectedWindow } from "./mkv-protected-repeat-contract.mjs";
import { selectOwnedLocalBrowserFiles } from "./select-owned-local-browser-file.mjs";

export async function checkAvcStartupPicker({ page, runtime, report, samples, drain, fixture, root, stamp }) {
  const [input] = report.inputs;
  assert.equal(input.sha256, "bcba402731ed9bf2cc311df3ab311adcc3c35a300c81da2578bb579ceb063f52");
  assert.equal(report.staged.directReleaseAssets, true);
  const file = path.join(runtime.directory, input.name);
  const select = page.getByTestId("format-select");
  const warning = page.getByTestId("mkv-startup-timing");
  const button = page.getByTestId("convert-button");
  await page.locator(".readiness.ready").filter({ hasText: /^Ready$/ }).waitFor({ state: "attached" });
  assert.equal(await page.evaluate(() => typeof window.__WITHIN_TEST__), "undefined");
  assert.equal(await page.evaluate(() => crossOriginIsolated), true);
  const destination = "within-test-scaled-avc.mp4";
  await page.evaluate(async name => {
    const dir = await navigator.storage.getDirectory();
    if (!(await dir.entries().next()).done) throw new Error("Expected fresh storage");
    Object.defineProperty(window, "showSaveFilePicker", { configurable: true, value: async options => {
      if (options.suggestedName !== name) throw new Error("Unexpected proposed name");
      return dir.getFileHandle(name, { create: true });
    } });
  }, destination);
  const choose = async paths => {
    await page.getByTestId("file-input").evaluate(n => { n.value = ""; });
    return selectOwnedLocalBrowserFiles(page, paths, runtime.directory);
  };
  report.loaded = await settleTree(drain, samples);
  const view = report.picker = {};
  view.single = await choose([file]);
  await warning.filter({ hasText: /first 3 H.264 blocks fill/ }).waitFor({ timeout: 12000 });
  view.initial = await select.inputValue();
  assert.equal(view.initial, "");
  assert.ok(await button.isDisabled() && await page.locator(".destination-button").isDisabled());
  view.notice = await warning.innerText();
  assert.match(view.notice, /2 MiB timing window.*Choose a destination/);
  for (const id of ["mkv-to-mov","mkv-to-3gp","mkv-to-mp4-avc"]) {
    await select.selectOption(id);
    assert.equal(await select.inputValue(), id);
    assert.equal(await warning.isVisible(), true);
    assert.doesNotMatch(await warning.innerText(), /Choose a destination/);
  }
  await select.selectOption("mkv-to-m4a");
  await warning.waitFor({state: "detached"});
  view.batch = await choose([fixture,file]);
  await warning.filter({hasText: /^File 2:/}).waitFor({timeout: 12000});
  view.batchNotice = await warning.innerText();
  assert.equal(await select.inputValue(), "");
  await select.selectOption("mkv-to-mp4-avc");
  assert.match(await warning.innerText(), /^File 2:/);
  await choose([file]);
  await warning.filter({hasText: /^The first 3/}).waitFor({timeout: 12000});
  await select.selectOption("mkv-to-mp4-avc");
  assert.equal(await select.inputValue(), "mkv-to-mp4-avc");
  view.plan = await page.getByTestId("media-conversion-plan").innerText();
  assert.match(view.plan, /copy.*H\.264.*copy.*AAC/is);
  const screenshots = path.join(root, "output/playwright", stamp + "-avc-timing");
  await mkdir(screenshots, { recursive: true });
  await warning.scrollIntoViewIfNeeded();
  await page.screenshot({path: path.join(screenshots, "before-save.png")});
  const job = { state: "pending" };
  report.jobs = [job];
  try {
    await page.locator(".destination-button").click();
    await page.locator(".destination-button").filter({hasText: destination}).waitFor({ timeout: 5000 });
    assert.ok(await button.isEnabled());
    await drain();
    job.start = Date.now();
    await button.click();
    const summary = page.getByTestId("conversion-error-summary");
    await summary.waitFor({ timeout: 15000 });
    job.end = Date.now();
    job.summary = await summary.innerText();
    assert.match(job.summary, /timing couldn’t be verified.*large opening frames/);
    const details = page.getByTestId("conversion-error-details");
    assert.equal(await details.evaluate(d => d.open), false);
    await details.locator("summary").click();
    job.diagnostic = await page.getByTestId("conversion-error-native-message").innerText();
    assert.match(job.diagnostic, /Cannot preserve invalid or missing input timestamps\./);
    job.state = "rejected";
    await details.scrollIntoViewIfNeeded();
    await page.screenshot({path: path.join(screenshots, "diagnostic.png")});
    job.empty = await page.evaluate(async name => {
      const dir = await navigator.storage.getDirectory();
      for await (const [key,handle] of dir.entries())
        if (key !== name || handle.kind !== "file" || (await handle.getFile()).size !== 0) return false;
      return true;
    }, destination);
    assert.ok(job.empty);
  } finally {
    // Only the fresh, owned test handle can be removed. The outer finally
    // owns the browser shutdown and the profile even on an assertion error.
    if (job.state === "rejected") {
      job.outputRemoved = await page.evaluate(async name => {
        const dir = await navigator.storage.getDirectory();
        for await (const [key,handle] of dir.entries()) {
          if (key !== name || handle.kind !== "file") throw new Error("Unexpected storage entry");
          await dir.removeEntry(key);
        }
        return (await dir.entries().next()).done;
      }, destination);
      assert.ok(job.outputRemoved);
    }
  }
  job.after = await settleTree(drain,samples);
  job.memory = summarizeProtectedWindow(samples, {start: job.start,end: job.end}, report.blank.privateBytes);
  job.cleanupAboveIdleMiB = (job.after.privateBytes - report.loaded.privateBytes) / 1048576;
  assert.equal(job.memory.unavailableSamples, 0);
  assert.ok(job.cleanupAboveIdleMiB <= 96);
  await choose([fixture]);
  await page.waitForFunction(() => document.querySelector('[data-testid="format-select"]')?.value === "mkv-to-mp4-avc",
    undefined, { timeout: 12000 });
  view.recovered = await select.inputValue();
  assert.equal(await warning.count(), 0);
  assert.equal(await page.getByRole("alert").count(), 0);
  assert.ok(await button.isDisabled());
  view.destinationReset = true;
}
