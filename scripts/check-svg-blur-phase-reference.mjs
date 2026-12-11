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
import { compareSvgBlurOpacity, svgBlurOpacityVariants } from "./lib/svg-blur-opacity-control.mjs";

const opacity = process.argv[2] === "--opacity";
assert.equal(process.argv.length, opacity ? 3 : 2);
const root = path.resolve(import.meta.dirname, ".."), run = promisify(execFile);
const sha = value => createHash("sha256").update(value).digest("hex");
const baselineFile = opacity ? "evidence/2026-12-11T06-49-04-586Z-svg-blur-phase-reference.json"
  : "evidence/2026-12-10T21-02-31-699Z-svg-blur-kernel-reference.json";
const suffix = opacity ? "opacity" : "phase";
const report = { schemaVersion: 1, startedAt: new Date().toISOString(), status: "running", sourcePins: {}, failures: [],
  scope: opacity ? "Known integer-aligned alpha, single versus split Gaussian blur, pass order and opacity scaling, using fixed synthetic references only. Not renderer, performance, or release qualification."
    : "Exact alpha comparisons for integer shifts, axis reflection, and half-pixel placement in isolated Canvas2D references. Synthetic fixtures only; not converter, performance, or release qualification.",
  headed: false, browserServicesDisabled: false, oldConverterReplayed: false, productionConversionTested: false, publicPromotion: false };
try {
  const disk = await statfs(root); assert.ok(disk.bavail * disk.bsize >= 512 * 1024 ** 2);
  report.host = await inspectStressHostMemory(); assert.equal(report.host.safeToStart, true);
  for (const file of ["scripts/check-svg-blur-phase-reference.mjs", "scripts/lib/svg-isolated-component-reference.mjs",
    "scripts/lib/svg-blur-phase-control.mjs", "scripts/lib/svg-blur-opacity-control.mjs", "scripts/lib/svg-shadow-kernel-control.mjs", "scripts/lib/installed-chrome-pin.mjs", baselineFile])
    report.sourcePins[file] = sha(await readFile(path.join(root, file)));
  assert.equal(report.sourcePins[baselineFile], opacity ? "e28f24fe04588255c181600bd7ac1cf7228bca061491c2ed0d403cecd18504d5"
    : "bbc04a04d9615374bdf637ec6c54e3c358193c50df23611eefbddd6940d4ee0c");
  const prior = JSON.parse(await readFile(path.join(root, baselineFile), "utf8"));
  const baseline = opacity ? null : prior.control.rows.find(row => row.name === "blur-both");
  report.executedHead = (await run("git", ["rev-parse", "HEAD"], { cwd: root, windowsHide: true, timeout: 10000 })).stdout.trim();
  report.browser = await inspectInstalledChromePin();
  const expected = opacity ? svgBlurOpacityVariants() : svgBlurPhaseVariants(), byteCount = svgOracleLimit.width * svgOracleLimit.height * 4;
  if (!opacity) assert.equal(expected[0].sha256, baseline.sourceSha256, "Geometry must reproduce the archived comparison before transforming it");
  report.control = await withIsolatedSvgComponentReferences({ root, browserPin: report.browser, fixtureSet: `blur-${suffix}`,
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
      if (opacity) return { ...lifecycle, proofs, ...compareSvgBlurOpacity(alpha), prior: { file: baselineFile,
        exactBrowserCode: prior.browser.launcher.sha256 === report.browser.launcher.sha256 && prior.browser.library.sha256 === report.browser.library.sha256 } };
      const comparison = compareSvgBlurPhases(alpha);
      const exactAlpha = comparison.probes[0].alphaSha256 === baseline.alphaSha256;
      return { ...lifecycle, proofs, ...comparison, prior: { file: baselineFile, priorBrowserVersion: prior.browser.version,
        exactSource: true, exactAlpha, exactPng: proofs[0].pngSha256 === baseline.pngSha256 } };
    } });
  report.temporaryReferencesRemoved = true;
  assertInstalledChromePinsEqual(report.browser, await inspectInstalledChromePin());
  for (const [file, hash] of Object.entries(report.sourcePins)) assert.equal(sha(await readFile(path.join(root, file))), hash);
  report.status = `completed-svg-blur-${suffix}-reference-not-conversion-acceptance`;
} catch (error) { report.status = `failed-svg-blur-${suffix}-reference`; report.failures.push(String(error.stack ?? error).slice(0, 4096)); process.exitCode = 1; }
finally {
  report.finishedAt = new Date().toISOString();
  const file = `evidence/${report.startedAt.replaceAll(/[:.]/g, "-")}-svg-blur-${suffix}-reference.json`;
  await writeFile(path.join(root, file), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ file, status: report.status, failures: report.failures,
    ...(opacity ? { raw: report.control?.raw, twoAxis: report.control?.twoAxis }
      : { comparisons: report.control?.comparisons.map(row => [row.name, row.mismatches, row.maximumError]) }) }));
}
