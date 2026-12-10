// Reference-only control; never starts the converter or installs native code.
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

assert.equal(process.argv.length, 2);
const cwd = path.resolve(import.meta.dirname, ".."), run = promisify(execFile);
const sha = value => createHash("sha256").update(value).digest("hex");
const source = "fixtures/images/svg-strip-filtered-alpha.svg";
const historic = "evidence/2026-10-29T21-07-53-279Z-svg-blur-boundary-alpha-components-control.json";
const report = { schemaVersion: 1, startedAt: new Date().toISOString(), status: "running",
  scope: "Repeatability of the isolated Canvas2D fixture oracle, not a production conversion or memory measurement",
  headed: false, launchedConverterBrowser: false, productionConversionTested: false, publicPromotion: false,
  previousFailuresChanged: false, referenceRendererMemoryDeducted: false, sourcePins: {}, runs: [], failures: [] };
const maxDecoded = svgOracleLimit.width * svgOracleLimit.height * 4;
try {
  const disk = await statfs(cwd); assert.ok(disk.bavail * disk.bsize >= 512 * 1024 ** 2);
  const host = await inspectStressHostMemory(); assert.ok(host.safeToStart);
  for (const file of [source, historic, "scripts/lib/svg-alpha-component-variants.mjs", "scripts/lib/svg-isolated-component-reference.mjs",
    "scripts/lib/svg-small-fidelity-test.txt", "scripts/check-svg-isolated-references.mjs"])
    report.sourcePins[file] = sha(await readFile(path.join(cwd, file)));
  assert.equal(report.sourcePins[historic], "8b9ff3fbd3e3cfdf728e153bb80f4df5707bf19d6f53bbc6816a74c7383c62c9");
  report.executedHead = (await run("git", ["rev-parse", "HEAD"], { cwd, windowsHide: true, timeout: 10000 })).stdout.trim();
  report.browser = await inspectInstalledChromePin();
  const sourceBytes = await readFile(path.join(cwd, source));
  const old = JSON.parse(await readFile(path.join(cwd, historic), "utf8")).diagnostic.results;
  assert.equal(old.length, 3);
  for (let i = 0; i < 2; i++) {
    const result = await withIsolatedSvgComponentReferences({ root: cwd, browserPin: report.browser, sourceBytes,
      consume: async (files, lifecycle) => {
        const values = [];
        for (const { file, ...reference } of files) {
          const anchor = old.find(row => row.component === reference.name);
          assert.equal(reference.sourceSha256, anchor?.sourcePin.sha256);
          assert.equal(reference.sourceBytes, anchor.sourcePin.bytes);
          const { stdout } = await run("ffmpeg", ["-v", "error", "-threads", "1", "-i", file, "-pix_fmt", "rgba", "-f", "rawvideo", "-"],
            { cwd, windowsHide: true, timeout: 15000, maxBuffer: maxDecoded + 65536, encoding: "buffer" });
          assert.equal(stdout.length, maxDecoded);
          const alpha = new Uint32Array(256);
          for (let n = 3; n < stdout.length; n += 4) alpha[stdout[n]]++;
          const historicAlphaHistogramMatches = [...alpha].every((count, bin) => count === anchor.spatialAlpha.referenceHistogram[bin]);
          values.push({ ...reference, rgbaSha256: sha(stdout), transparentPixels: alpha[0], opaquePixels: alpha[255],
            partialPixels: maxDecoded / 4 - alpha[0] - alpha[255],
            historicPngSha256Matches: reference.pngSha256 === anchor.referencePin.sha256, historicAlphaHistogramMatches });
        }
        return { ...lifecycle, values };
      } });
    report.runs.push({ ...result, temporaryReferencesRemoved: true });
  }
  const [first, second] = report.runs;
  assert.notDeepEqual(first.cleanup.identity, second.cleanup.identity);
  assert.ok(Date.parse(first.teardownCompletedAt) <= Date.parse(second.startedAt));
  assert.deepEqual(first.values, second.values, "The independent reference is not repeatable on the selected renderer");
  assert.ok(first.values.every(row => row.transparentPixels > 0));
  assert.ok(first.values.every(row => row.name === "square-no-filter" ? row.partialPixels === 0 : row.partialPixels > 0));
  report.exactReferenceRepeatability = true;
  assertInstalledChromePinsEqual(report.browser, await inspectInstalledChromePin());
  for (const [file, digest] of Object.entries(report.sourcePins)) assert.equal(sha(await readFile(path.join(cwd, file))), digest);
  report.status = "passed-isolated-svg-oracle-repeatability-not-conversion-acceptance";
} catch (error) {
  report.status = "failed-isolated-svg-oracle-control"; report.failures.push(String(error.stack ?? error).slice(0, 4096)); process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  const file = `evidence/${report.startedAt.replaceAll(/[:.]/g, "-")}-svg-isolated-references.json`;
  await writeFile(path.join(cwd, file), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ file, status: report.status, runs: report.runs.length, failures: report.failures }));
}
