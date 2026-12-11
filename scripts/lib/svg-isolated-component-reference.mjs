import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { access, open, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import { createOwnedRuntimeScratch, finishOwnedCleanup } from "./owned-runtime-scratch.mjs";
import { queryReliableProcessIdentity } from "./reliable-owned-identity.mjs";
import { sampleChromiumTree } from "./chromium-private-memory.mjs";
import { cleanupOwnedEdgeChromium } from "./graceful-owned-chromium-cleanup.mjs";
import { validateInstalledChromePin } from "./installed-chrome-pin.mjs";
import { svgAlphaComponentVariants } from "./svg-alpha-component-variants.mjs";
import { svgBlurKernelProbeVariants } from "./svg-shadow-kernel-control.mjs";
import { svgBlurPhaseVariants } from "./svg-blur-phase-control.mjs";
import { svgBlurOpacityVariants } from "./svg-blur-opacity-control.mjs";

export const svgOracleLimit = Object.freeze({ width: 960, height: 540, maximumPngBytes: 524288, maximumChunkBytes: 65536 });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

// Same SVG <img> -> default Canvas2D -> PNG path and transfer limit as the
// historic small control. This must only receive authenticated test fixtures.
export async function drawSvgFixtureInReferencePage(source) {
  const image = new Image(), url = URL.createObjectURL(new Blob([source], { type: "image/svg+xml;charset=utf-8" }));
  let canvas;
  try {
    image.src = url; await image.decode();
    canvas = document.createElement("canvas"); canvas.width = 960; canvas.height = 540;
    const ctx = canvas.getContext("2d"); if (!ctx) throw new Error("Independent Canvas2D unavailable");
    ctx.drawImage(image, 0, 0, 960, 540);
    const png = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    if (!(png instanceof Blob) || png.size < 1 || png.size > 524288) throw new Error("Bounded small reference");
    const reader = png.stream().getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read(); if (done) break;
        for (let at = 0; at < value.length; at += 65536) {
          let binary = ""; const part = value.subarray(at, Math.min(at + 65536, value.length));
          for (let start = 0; start < part.length; start += 16384) binary += String.fromCharCode(...part.subarray(start, Math.min(start + 16384, part.length)));
          await window.__withinImageValidationChunk(btoa(binary));
        }
      }
    } finally { await reader.cancel(); reader.releaseLock(); }
    return png.size;
  } finally { URL.revokeObjectURL(url); image.src = ""; if (canvas) { canvas.width = 0; canvas.height = 0; } }
}

export function decodeSvgOracleChunk(base64, previousBytes) {
  assert.ok(Number.isSafeInteger(previousBytes) && previousBytes >= 0);
  assert.ok(typeof base64 === "string" && base64.length > 0 && base64.length <= 87384);
  const bytes = Buffer.from(base64, "base64");
  assert.ok(bytes.length > 0 && bytes.length <= svgOracleLimit.maximumChunkBytes);
  assert.equal(bytes.toString("base64"), base64, "Non-canonical reference chunk");
  assert.ok(previousBytes + bytes.length <= svgOracleLimit.maximumPngBytes, "Reference exceeded its total cap");
  return bytes;
}

/** Consumer may use the fixed reference PNGs only after browser teardown. */
export async function withIsolatedSvgComponentReferences({ root, browserPin, fixtureSet = "alpha-components", sourceBytes, consume }) {
  assert.equal(process.platform, "win32"); validateInstalledChromePin(browserPin);
  assert.ok(["alpha-components", "blur-kernel", "blur-phase", "blur-opacity"].includes(fixtureSet));
  if (fixtureSet !== "alpha-components") assert.equal(sourceBytes, undefined, "The blur probe cannot accept external SVG input");
  // Exact tracked preimage or fixed generated controls; never arbitrary SVG.
  const variants = fixtureSet === "alpha-components" ? svgAlphaComponentVariants(sourceBytes)
    : fixtureSet === "blur-kernel" ? svgBlurKernelProbeVariants() : fixtureSet === "blur-phase" ? svgBlurPhaseVariants() : svgBlurOpacityVariants();
  const output = await createOwnedRuntimeScratch("svg-oracle-files-");
  try {
    const runtime = await createOwnedRuntimeScratch("svg-oracle-chrome-");
    const seen = new Set(); const files = []; let child, born, browser, cleanup, launchError;
    let blockedRequests = 0, launchedAt;
    try {
      const profile = path.join(runtime.directory, "profile");
      const args = ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "about:blank"];
      launchedAt = new Date().toISOString();
      child = spawn(browserPin.launcher.path, args, { cwd: root, env: runtime.env, windowsHide: true, stdio: "ignore" });
      child.on("error", error => { launchError = error; });
      born = await queryReliableProcessIdentity(child.pid); assert.ok(born && born.parentPid === process.pid);
      let port; const deadline = Date.now() + 15000;
      while (Date.now() < deadline) {
        if (launchError) throw launchError;
        assert.equal(child.exitCode, null, "Oracle browser exited before CDP startup");
        try { [port] = (await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split(/\r?\n/); }
        catch (error) { if (error.code !== "ENOENT") throw error; }
        if (/^\d+$/.test(port ?? "")) break;
        await delay(250);
      }
      assert.ok(/^\d+$/.test(port ?? "") && Number(port) > 0 && Number(port) <= 65535);
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 10000 });
      assert.equal(browser.version(), browserPin.version);
      const context = browser.contexts()[0];
      const blank = context.pages().filter(page => page.url() === "about:blank" && !page.isClosed());
      assert.equal(blank.length, 1);
      const page = blank[0]; let sink, position = 0, digest, evaluating = false;
      const remember = async () => {
        const sample = await sampleChromiumTree(born.pid);
        const rootProcess = sample.processes.find(row => row.pid === born.pid);
        assert.equal(rootProcess.createdAt, born.createdAt); assert.equal(rootProcess.parentPid, born.parentPid);
        for (const row of sample.processes) seen.add(row.pid);
        assert.ok(seen.size <= 512);
      };
      await remember();
      await page.route(/^https?:\/\//, async route => { blockedRequests++; await route.abort(); });
      await page.exposeBinding("__withinImageValidationChunk", async (sender, base64) => {
        assert.ok(sink && evaluating && sender.page === page && sender.frame === page.mainFrame());
        const bytes = decodeSvgOracleChunk(base64, position);
        const write = await sink.write(bytes, 0, bytes.length, position); assert.equal(write.bytesWritten, bytes.length);
        position += bytes.length; digest.update(bytes);
      });
      for (const { name, sha256, source, bytes } of variants) {
        const file = path.join(output.directory, name + ".png");
        position = 0; digest = createHash("sha256"); sink = await open(file, "wx");
        let timer;
        try {
          evaluating = true;
          const reported = await Promise.race([page.evaluate(drawSvgFixtureInReferencePage, source), new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error("Canvas2D oracle render deadline")), 10000);
          })]);
          assert.equal(reported, position);
        } finally { clearTimeout(timer); evaluating = false; await sink.close(); sink = undefined; }
        assert.ok(position > 0 && position === (await stat(file)).size);
        files.push({ name, file, sourceBytes: bytes, sourceSha256: sha256, pngBytes: position, pngSha256: digest.digest("hex") });
        await remember();
      }
      assert.equal(blockedRequests, 0, "Pinned oracle must not try network requests");
    } finally {
      await finishOwnedCleanup([async () => {
        if (!born) { assert.ok(!child?.pid || child.exitCode !== null, "Never remove an identity-unverified live browser profile"); return; }
        cleanup = await cleanupOwnedEdgeChromium({ identity: born, observedPids: [...seen],
          requestGracefulClose: browser?.isConnected() ? async () => {
            const session = await browser.newBrowserCDPSession(); let timer;
            try { await Promise.race([session.send("Browser.close"), new Promise((_, reject) => {
              timer = setTimeout(() => reject(new Error("Oracle browser close deadline")), 2500);
            })]); } finally { clearTimeout(timer); }
          } : undefined,
          disconnect: async () => { await browser?.close(); } });
        assert.equal(cleanup.status, "owned-observed-pids-absent");
      }]);
      await runtime.close(); await assert.rejects(access(runtime.directory), { code: "ENOENT" });
    }
    assert.equal(files.length, variants.length);
    return await consume(files, { startedAt: launchedAt, teardownCompletedAt: new Date().toISOString(), blockedRequests,
      profileRemovedBeforeConsumer: true, observedBrowserTreeAbsentBeforeConsumer: true, cleanup });
  } finally { await output.close(); await assert.rejects(access(output.directory), { code: "ENOENT" }); }
}
