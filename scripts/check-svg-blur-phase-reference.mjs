// Fixed SVG shape transforms, with a separate standalone headless pixel oracle.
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
import { compareSvgBlurPhases, svgBlurPhaseVariants, svgPhaseAlpha } from "./lib/svg-blur-phase-control.mjs";

assert.equal(process.argv.length, 2);
const root = path.resolve(import.meta.dirname, ".."), run = promisify(execFile);
const sha = value => createHash("sha256").update(value).digest("hex");
const baselineFile = "evidence/2026-12-10T21-02-31-699Z-svg-blur-kernel-reference.json";
const report = { schemaVersion: 1, startedAt: new Date().toISOString(), status: "running", sourcePins: {}, failures: [],
  scope: "Exact alpha comparisons for integer shifts, axis reflection, and half-pixel placement in isolated Canvas2D references. Synthetic fixtures only; not converter, performance, or release qualification.",
  headed: false, browserServicesDisabled: false, oldConverterReplayed: false, productionConversionTested: false, publicPromotion: false };
try {
  const disk = await statfs(root); assert.ok(disk.bavail * disk.bsize >= 512 * 1024 ** 2);
  report.host = await inspectStressHostMemory(); assert.equal(report.host.safeToStart, true);
  for (const file of ["scripts/check-svg-blur-phase-reference.mjs", "scripts/lib/svg-isolated-component-reference.mjs",
    "scripts/lib/svg-blur-phase-control.mjs", "scripts/lib/svg-shadow-kernel-control.mjs", "scripts/lib/installed-chrome-pin.mjs", baselineFile])
    report.sourcePins[file] = sha(await readFile(path.join(root, file)));
  assert.equal(report.sourcePins[baselineFile], "bbc04a04d9615374bdf637ec6c54e3c358193c50df23611eefbddd6940d4ee0c");
  const prior = JSON.parse(await readFile(path.join(root, baselineFile), "utf8"));
  const baseline = prior.control.rows.find(row => row.name === "blur-both");
  assert.ok(baseline);
  report.executedHead = (await run("git", ["rev-parse", "HEAD"], { cwd: root, windowsHide: true, timeout: 10000 })).stdout.trim();
  report.browser = await inspectInstalledChromePin();
  const expected = svgBlurPhaseVariants(), byteCount = svgOracleLimit.width * svgOracleLimit.height * 4;
  assert.equal(expected[0].sha256, baseline.sourceSha256, "Geometry must reproduce the archived comparison before transforming it");
  report.control = await withIsolatedSvgComponentReferences({ root, browserPin: report.browser, fixtureSet: "blur-phase",
    consume: async (files, lifecycle) => {
      const proofs = [], alpha = new Map();
      for (const { file, ...proof } of files) {
        const same = expected[proofs.length];
        assert.equal(proof.name, same.name);
        assert.equal(proof.sourceSha256, same.sha256);
        assert.equal(proof.sourceBytes, same.bytes);
        const { stdout } = await run("ffmpeg", ["-v", "error", "-threads", "1", "-i", file, "-pix_fmt", "rgba", "-f", "rawvideo", "-"],
          { cwd: root, windowsHide: true, timeout: 15000, maxBuffer: byteCount + 65536, encoding: "buffer" });
        alpha.set(proof.name, svgPhaseAlpha(stdout));
        proofs.push(proof);
      }
      assert.equal(proofs.length, expected.length);
      const comparison = compareSvgBlurPhases(alpha);
      const exactAlpha = comparison.probes[0].alphaSha256 === baseline.alphaSha256;
      return { ...lifecycle, proofs, ...comparison, prior: { file: baselineFile, priorBrowserVersion: prior.browser.version,
        exactSource: true, exactAlpha, exactPng: proofs[0].pngSha256 === baseline.pngSha256 } };
    } });
  report.temporaryReferencesRemoved = true;
  assertInstalledChromePinsEqual(report.browser, await inspectInstalledChromePin());
  for (const [file, hash] of Object.entries(report.sourcePins)) assert.equal(sha(await readFile(path.join(root, file))), hash);
  report.status = "completed-svg-blur-phase-reference-not-conversion-acceptance";
} catch (error) { report.status = "failed-svg-blur-phase-reference"; report.failures.push(String(error.stack ?? error).slice(0, 4096)); process.exitCode = 1; }
finally {
  report.finishedAt = new Date().toISOString();
  const file = `evidence/${report.startedAt.replaceAll(/[:.]/g, "-")}-svg-blur-phase-reference.json`;
  await writeFile(path.join(root, file), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ file, status: report.status, failures: report.failures,
    comparisons: report.control?.comparisons.map(row => [row.name, row.mismatches, row.maximumError]) }));
}
