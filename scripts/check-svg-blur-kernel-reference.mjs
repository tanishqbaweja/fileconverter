// Controlled reference only; no application server, SVG converter or user input.
import "./lib/hidden-unit-subprocesses.mjs";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, statfs, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { inspectInstalledChromePin, assertInstalledChromePinsEqual } from "./lib/installed-chrome-pin.mjs";
import { inspectStressHostMemory } from "./lib/host-memory-preflight.mjs";
import { svgOracleLimit, withIsolatedSvgComponentReferences } from "./lib/svg-isolated-component-reference.mjs";
import { compareSvgBlurKernelModels, blurProbeSize, svgBlurKernelProbeVariants } from "./lib/svg-shadow-kernel-control.mjs";

assert.equal(process.argv.length, 2);
const root = path.resolve(import.meta.dirname, ".."), run = promisify(execFile);
const sha = value => createHash("sha256").update(value).digest("hex");
const report = { schemaVersion: 1, startedAt: new Date().toISOString(), status: "running", sourcePins: {}, failures: [],
  scope: "Standalone Canvas2D SVG SourceAlpha Gaussian probes against bounded numeric models, not converter fidelity or memory acceptance",
  headed: false, oldConverterReplayed: false, productionConversionTested: false, publicPromotion: false };
try {
  assert.equal(blurProbeSize.width, svgOracleLimit.width); assert.equal(blurProbeSize.height, svgOracleLimit.height);
  const f = await statfs(root); assert.ok(f.bavail * f.bsize >= 512 * 1024 ** 2);
  const memory = await inspectStressHostMemory(); assert.ok(memory.safeToStart);
  for (const file of ["scripts/check-svg-blur-kernel-reference.mjs", "scripts/lib/svg-isolated-component-reference.mjs",
    "scripts/lib/svg-shadow-kernel-control.mjs", "scripts/lib/installed-chrome-pin.mjs"])
    report.sourcePins[file] = sha(await readFile(path.join(root, file)));
  report.executedHead = (await run("git", ["rev-parse", "HEAD"], { cwd: root, windowsHide: true, timeout: 10000 })).stdout.trim();
  report.browser = await inspectInstalledChromePin();
  const expected = svgBlurKernelProbeVariants();
  report.control = await withIsolatedSvgComponentReferences({ root, browserPin: report.browser, fixtureSet: "blur-kernel",
    consume: async (files, lifecycle) => {
      const rows = []; const byteCount = blurProbeSize.width * blurProbeSize.height * 4;
      for (const { file, ...proof } of files) {
        const known = expected.find(x => x.name === proof.name);
        assert.ok(known); assert.equal(proof.sourceSha256, known.sha256); assert.equal(proof.sourceBytes, known.bytes);
        const { stdout } = await run("ffmpeg", ["-v", "error", "-threads", "1", "-i", file, "-pix_fmt", "rgba", "-f", "rawvideo", "-"],
          { cwd: root, windowsHide: true, timeout: 15000, maxBuffer: byteCount + 65536, encoding: "buffer" });
        assert.equal(stdout.length, byteCount);
        rows.push({ ...proof, sigmaX: known.sigmaX, sigmaY: known.sigmaY, ...compareSvgBlurKernelModels(known.name, stdout) });
      }
      assert.equal(rows.length, expected.length);
      return { ...lifecycle, rows };
    } });
  report.temporaryReferencesRemoved = true;
  assertInstalledChromePinsEqual(report.browser, await inspectInstalledChromePin());
  for (const [file, hash] of Object.entries(report.sourcePins)) assert.equal(sha(await readFile(path.join(root, file))), hash);
  report.status = "completed-isolated-svg-blur-kernel-comparison-not-conversion-acceptance";
} catch (error) { report.status = "failed-svg-blur-kernel-comparison"; report.failures.push(String(error.stack ?? error).slice(0, 4096)); process.exitCode = 1; }
finally {
  report.finishedAt = new Date().toISOString();
  const file = `evidence/${report.startedAt.replaceAll(/[:.]/g, "-")}-svg-blur-kernel-reference.json`;
  await writeFile(path.join(root, file), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ file, status: report.status, failures: report.failures,
    models: report.control?.rows.map(row => ({ name: row.name, models: row.models })) }));
}
