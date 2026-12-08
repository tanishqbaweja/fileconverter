import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { finishOwnedCleanup } from "./owned-runtime-scratch.mjs";
import { startOwnedProductionTestServer } from "./owned-production-test-server.mjs";

export async function checkSourcePanelInOwnedChrome({ root, runtime, cases }) {
  const output = await runScenarioInOwnedChrome({ root, runtime, scenarioCode: `async page => {
    const cases = ${JSON.stringify(cases)};
    for (const [index, { input, includes, excludes = [] }] of cases.entries()) {
      if (index) await page.reload();
      await page.getByTestId("file-input").setInputFiles(input);
      const panel = page.getByTestId("source-inspection");
      await panel.getByText("Source inspection", { exact: true }).click();
      const stream = panel.locator("dd").filter({hasText: includes[0]});
      await stream.waitFor({state: "visible", timeout: 10000});
      const text = await stream.textContent();
      if (!includes.every(value => text.includes(value)) || excludes.some(value => text.includes(value))) throw new Error(text);
    }
    return "SOURCE_PANEL_PASS:" + cases.length;
  }` });
  assert.ok(output.includes(`SOURCE_PANEL_PASS:${cases.length}`));
}

export async function runScenarioInOwnedChrome({ root, runtime, scenarioCode, testMode = false }) {
  const wrapper = process.env.WITHIN_PLAYWRIGHT_WRAPPER;
  assert.ok(wrapper && path.isAbsolute(wrapper), "Set WITHIN_PLAYWRIGHT_WRAPPER to the absolute Playwright CLI wrapper path");
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address();
  await new Promise((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
  const server = await startOwnedProductionTestServer({ root, directory: runtime.directory, env: runtime.env, port });
  const preload = pathToFileURL(path.join(import.meta.dirname, "hidden-unit-subprocesses.mjs")).href;
  const env = { ...runtime.env, MSYS2_ARG_CONV_EXCL: "*", XDG_CACHE_HOME: path.join(runtime.directory, "cli-cache"),
    npm_config_cache: path.join(runtime.directory, "npm-cache"), npm_config_fetch_retries: "0",
    NODE_OPTIONS: [process.env.NODE_OPTIONS, `--import=${preload}`].filter(Boolean).join(" ") };
  const session = path.basename(runtime.directory);
  async function cli(...args) {
    const child = spawn(process.env.WITHIN_PLAYWRIGHT_BASH ?? "bash", [wrapper.replaceAll("\\", "/"), "--session", session, ...args],
      { env, cwd: runtime.directory, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", data => { output = (output + data).slice(-16000); });
    const [code] = await once(child, "close");
    assert.equal(code, 0, output);
    return output;
  }
  try {
    const scenario = path.join(runtime.directory, "scenario.js");
    await writeFile(scenario, scenarioCode);
    await cli("open", `${server.baseURL}/${testMode ? "?test=1" : ""}`, "--browser=chrome", "--persistent",
      `--profile=${path.join(runtime.directory, "profile")}`, "--idle-timeout=60000");
    // Capture the CLI's initial snapshot, then wait for the worker-backed facts.
    return await cli("run-code", `--filename=${scenario}`);
  } finally {
    await finishOwnedCleanup([() => cli("close"), () => server.close()]);
  }
}
