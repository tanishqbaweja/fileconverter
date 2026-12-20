import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
const requireYaml = createRequire(path.resolve("node_modules/@eslint/eslintrc/package.json"));
const load = async () => requireYaml("js-yaml").load(await readFile(".github/workflows/ci.yml", "utf8"));

test("terminal SDK result preserves successful jobs and incomplete/cancellation evidence", async () => {
  const value = JSON.parse(await readFile("evidence/2026-10-27-cloudflare-ci-terminal.json", "utf8"));
  assert.equal(value.status, "completed"); assert.equal(value.conclusion, "cancelled");
  assert.equal(value.verify.portableUnits.passed, 1782); assert.equal(value.verify.portableUnits.skipped, 1);
  assert.equal(value.verify.privacyOffline.passed, 19);
  assert.deepEqual(value.completedBrowserSuites.map(row => row.passed).sort((a, b) => a - b), [8, 9, 153]);
  assert.equal(value.incompleteBrowserSuites[0].testsReached, false);
  assert.equal(value.incompleteBrowserSuites[1].lastStartedCase, 142);
  assert.equal(value.incompleteBrowserSuites[1].completeSummaryAvailable, false);
  assert.equal(value.incompleteBrowserSuites[1].crashCauseConfirmed, false);
  assert.equal(value.fullBrowserMatrixPassed, false);
});
test("new recovery selector runs only two incomplete suites while normal selection keeps all six", async () => {
  const workflow = await load(), jobs = workflow.jobs;
  assert.ok(workflow.on.workflow_dispatch.inputs.engine.options.includes("browser-recovery"));
  assert.match(jobs["engine-matrix"].if, /inputs.engine != 'browser-recovery'/);
  assert.doesNotMatch(jobs.verify.if, /browser-recovery/);
  assert.match(jobs["browser-conversions"].if, /inputs.engine == 'browser-recovery'/);
  const suites = jobs["browser-conversions"].strategy.matrix.suite;
  const recovery = suites.match(/inputs.engine == 'browser-recovery' && '([^']+)'/);
  const fallback = suites.match(/\|\| '([^']+)'\) \}\}$/);
  assert.ok(recovery && fallback);
  assert.deepEqual(JSON.parse(recovery[1]), ["media-remux", "streaming-conversions"]);
  assert.deepEqual(JSON.parse(fallback[1]), ["image-conversions", "media-remux", "audio-source-metadata", "audio-destination-scopes", "streaming-conversions", "media-options"]);
});
test("image-verify reruns only the image suite with independent validators and qualification package check", async () => {
  const workflow = await load(), jobs = workflow.jobs;
  assert.ok(workflow.on.workflow_dispatch.inputs.engine.options.includes("image-verify"));
  assert.match(jobs["engine-matrix"].if, /inputs.engine != 'image-verify'/);
  assert.doesNotMatch(jobs.verify.if, /image-verify/);
  const image = jobs["browser-conversions"];
  assert.match(image.if, /inputs.engine == 'image-verify'/);
  const selector = image.strategy.matrix.suite.match(/inputs.engine == 'image-verify' && '([^']+)'/);
  assert.ok(selector);
  assert.deepEqual(JSON.parse(selector[1]), ["image-conversions"]);
  const packageStep = image.steps.find(step => step.run === "node scripts/verify-svg-package-mode.mjs qualification");
  assert.equal(packageStep.if, "matrix.suite == 'image-conversions'");
});
test("browser-matrix runs all six conversion suites without repeating portable or engine verification", async () => {
  const workflow = await load(), jobs = workflow.jobs;
  assert.ok(workflow.on.workflow_dispatch.inputs.engine.options.includes("browser-matrix"));
  assert.match(jobs["engine-matrix"].if, /inputs.engine != 'browser-matrix'/);
  assert.doesNotMatch(jobs.verify.if, /browser-matrix/);
  assert.match(jobs["browser-conversions"].if, /inputs.engine == 'browser-matrix'/);
  assert.equal(jobs["browser-conversions"].strategy["fail-fast"], false);
  const suites = jobs["browser-conversions"].strategy.matrix.suite;
  assert.match(suites, /inputs.engine == 'browser-recovery' &&/);
  assert.doesNotMatch(suites, /browser-matrix/, "Browser-only dispatch must use the full default suite list");
  for (const name of ["verify", "browser-conversions", "engine-matrix"]) {
    assert.match(jobs[name].if, /github.event_name != 'workflow_dispatch'/);
  }
});
test("media-controls-verify selects branded settings plus IVF without rebuilding engines or replaying other suites", async () => {
  const workflow = await load(), jobs = workflow.jobs, job = jobs["browser-conversions"];
  assert.ok(workflow.on.workflow_dispatch.inputs.engine.options.includes("media-controls-verify"));
  assert.match(jobs["engine-matrix"].if, /inputs.engine != 'media-controls-verify'/);
  assert.doesNotMatch(jobs.verify.if, /media-controls-verify/);
  assert.match(job.if, /inputs.engine == 'media-controls-verify'/);
  const selected = job.strategy.matrix.suite.match(/inputs.engine == 'media-controls-verify' && '([^']+)'/);
  assert.ok(selected);
  assert.deepEqual(JSON.parse(selected[1]), ["media-options"]);
  const chrome = job.steps.find(step => step.run === "/opt/google/chrome/chrome --version");
  assert.equal(chrome.if, "matrix.suite == 'media-options'");
  const browser = job.steps.find(step => step.name === "Run browser conversions and independent validators");
  assert.ok(browser.run.includes("matrix.suite == 'media-options' && 'tests/browser/ivf-input.spec.ts'"));
  const ivf = await readFile("tests/browser/ivf-input.spec.ts", "utf8");
  assert.match(ivf, /copyAndDeleteSmallBrowserOutput\(page, state.opfsName!, outputPath\)/);
  assert.doesNotMatch(ivf, /btoa\(|\.arrayBuffer\(|readFile\(ivfInputs/);
});

test("media planner recovery runs only the tracked-fixture ordering proof", async () => {
  const workflow = await load(), jobs = workflow.jobs, job = jobs["browser-conversions"];
  assert.ok(workflow.on.workflow_dispatch.inputs.engine.options.includes("media-planner-verify"));
  assert.match(jobs["engine-matrix"].if, /inputs.engine != 'media-planner-verify'/);
  assert.doesNotMatch(jobs.verify.if, /media-planner-verify/);
  assert.match(job.if, /inputs.engine == 'media-planner-verify'/);
  const selected = job.strategy.matrix.suite.match(/inputs.engine == 'media-planner-verify' && '([^']+)'/);
  assert.ok(selected);
  assert.deepEqual(JSON.parse(selected[1]), ["media-planner-ordering"]);
  assert.equal(job.steps.find(step => step.name === "Install independent native validators").if, "matrix.suite != 'media-planner-ordering'");
  const run = job.steps.find(step => step.name === "Run browser conversions and independent validators");
  assert.ok(run.run.includes("matrix.suite == 'media-remux' && 'tests/browser/media-planner-ordering.spec.ts'"));
});
test("privacy-verify rebuilds and runs the complete privacy package gate without repeating portable units", async () => {
  const workflow = await load(), jobs = workflow.jobs;
  assert.ok(workflow.on.workflow_dispatch.inputs.engine.options.includes("privacy-verify"));
  assert.match(jobs["engine-matrix"].if, /inputs.engine != 'privacy-verify'/);
  assert.doesNotMatch(jobs["browser-conversions"].if, /privacy-verify/);
  assert.match(jobs.verify.if, /inputs.engine == 'privacy-verify'/);
  const step = run => jobs.verify.steps.find(row => row.run === run);
  const isolated = step("npm run build");
  assert.equal(isolated.if, "github.event_name == 'workflow_dispatch' && inputs.engine == 'privacy-verify'");
  for (const command of ["npm run test:unit:inventory", "npm run lint", "npx tsc --noEmit --incremental false", "npm test"])
    assert.equal(step(command).if, "github.event_name != 'workflow_dispatch' || inputs.engine != 'privacy-verify'");
  for (const name of ["Audit public route evidence", "Audit the staged release WebAssembly memory declarations",
    "Verify the release omits localhost SVG qualification bytes"]) {
    const row = jobs.verify.steps.find(item => item.name === name);
    assert.ok(row && row.if === undefined, name);
    assert.ok(jobs.verify.steps.indexOf(row) > jobs.verify.steps.indexOf(isolated) || name === "Audit public route evidence");
  }
});
test("optional SVG recovery narrows only manual privacy verification and retains the release package audit", async () => {
  const workflow = await load(), steps = workflow.jobs.verify.steps;
  const input = workflow.on.workflow_dispatch.inputs.svg_gate_only;
  assert.equal(input.type, "boolean");
  assert.equal(input.default, false);
  const full = steps.find(step => step.name === "Run network privacy and offline browser tests");
  const focused = steps.find(step => step.name === "Run focused SVG publication browser tests");
  assert.equal(full.if, "github.event_name != 'workflow_dispatch' || inputs.engine != 'privacy-verify' || !inputs.svg_gate_only");
  assert.equal(focused.if, "github.event_name == 'workflow_dispatch' && inputs.engine == 'privacy-verify' && inputs.svg_gate_only");
  assert.equal(focused.run, "npx playwright test tests/browser/svg-publication-gate.spec.ts --reporter=line,json,html");
  assert.deepEqual(focused.env, full.env);
  const omission = steps.find(step => step.name === "Verify the release omits localhost SVG qualification bytes");
  assert.ok(steps.indexOf(focused) < steps.indexOf(omission));
  assert.equal(omission.if, undefined);
});
test("validator setup is finite/noninteractive and omits optional recommendations without removing tools, versions or tests", async () => {
  const workflow = await load(), job = workflow.jobs["browser-conversions"], step = job.steps.find(row => row.name === "Install independent native validators");
  assert.equal(job["timeout-minutes"], 45); assert.equal(step["timeout-minutes"], 12);
  assert.equal(step.env.DEBIAN_FRONTEND, "noninteractive");
  assert.match(step.run, /apt-get install -y --no-install-recommends ffmpeg libarchive-tools/);
  assert.match(step.run, /python -m pip install --disable-pip-version-check -r scripts\/requirements-ci-validators.txt/);
  const tests = job.steps.find(row => row.name === "Run browser conversions and independent validators");
  assert.match(tests.run, /npx playwright test tests\/browser\/\$\{\{ matrix.suite \}\}.spec.ts/);
  assert.doesNotMatch(tests.run, /--grep|--last-failed|--max-failures|--skip/);
});

test("fresh hosted verification scopes scratch before installs and removes only its owned runtime after evidence", async () => {
  const workflow = await load();
  for (const name of ["verify", "browser-conversions"]) {
    const job = workflow.jobs[name], steps = job.steps;
    const prepare = steps.findIndex(step => step.run === "node scripts/ci-owned-runtime.mjs prepare");
    const setup = steps.findIndex(step => step.uses === "actions/setup-node@v4");
    const cleanup = steps.findIndex(step => step.run === "node scripts/ci-owned-runtime.mjs cleanup");
    assert.ok(prepare > 0 && prepare < setup && cleanup === steps.length - 1);
    assert.equal(steps[setup].with["node-version"], "24.7.0");
    assert.equal(steps[setup].with.cache, undefined, "Do not persist a cache that finally cleanup removes");
    assert.equal(steps[cleanup].if, "always()");
    assert.equal(steps[cleanup].env.NODE_DISABLE_COMPILE_CACHE, "1", "Cleanup must not recreate its own compile cache on exit");
    assert.equal(job.env.WRANGLER_SEND_METRICS, "false");
    assert.equal(job.env.NEXT_TELEMETRY_DISABLED, "1");
    for (const step of steps.filter(step => step.uses === "actions/upload-artifact@v4"))
      assert.equal(step.with["retention-days"], 1);
    const compact = steps.find(step => step.name?.startsWith("Retain compact"));
    assert.equal(compact.if, "always()"); assert.match(compact.with.path, /^output\/playwright\/.*results\.json$/);
  }
});

test("verification retains all unchanged browser cases and adds machine-readable results without headed launches or retries", async () => {
  const jobs = (await load()).jobs;
  const privacy = jobs.verify.steps.find(step => step.name === "Run network privacy and offline browser tests");
  assert.equal(privacy.run, "npx playwright test tests/browser/privacy-offline.spec.ts tests/browser/static-host-policy.spec.ts tests/browser/svg-publication-gate.spec.ts --reporter=line,json,html");
  const conversion = jobs["browser-conversions"].steps.find(step => step.name === "Run browser conversions and independent validators");
  assert.equal(conversion.run, "npx playwright test tests/browser/${{ matrix.suite }}.spec.ts ${{ matrix.suite == 'media-remux' && 'tests/browser/media-planner-ordering.spec.ts' || matrix.suite == 'media-options' && 'tests/browser/ivf-input.spec.ts' || '' }} --reporter=line,json,html");
  for (const step of [privacy, conversion]) {
    assert.match(step.env.PLAYWRIGHT_JSON_OUTPUT_NAME, /^output\/playwright\/.*results\.json$/);
    assert.doesNotMatch(step.run, /--headed|--retries|--grep|--last-failed|--max-failures/);
  }
});
