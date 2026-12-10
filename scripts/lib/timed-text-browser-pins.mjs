// Closed set of installed targets. Never resolve through PATH, a channel
// download, a user profile, or an arbitrary command-line executable.
import assert from "node:assert/strict";
import path from "node:path";
import { inspectInstalledChromePin, inspectWindowsBrowserBinary, inspectWindowsLauncherVersion,
  validateInstalledChromePin } from "./installed-chrome-pin.mjs";
import { INSTALLED_COMPATIBILITY_TARGETS, installedCompatibilityPaths } from "./installed-compatibility-plan.mjs";

const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
export const TIMED_TEXT_BROWSERS = Object.freeze(["chrome", "edge", "brave", "opera-gx"]);

export function timedTextAlternativeBrowserPaths(id, version) {
  assert.match(version, /^\d+\.\d+\.\d+\.\d+$/);
  if (id === "edge") {
    const directory = path.win32.join(path.win32.dirname(EDGE), version);
    return { launcher: EDGE, executable: EDGE, library: path.win32.join(directory, "msedge.dll"),
      rendererLibrary: path.win32.join(directory, "msedge_renderer.dll") };
  }
  return installedCompatibilityPaths(id, version);
}

export async function inspectTimedTextBrowserPin(id, versionTimeoutMs = 5000) {
  assert.ok(id === "edge" || versionTimeoutMs === 5000);
  if (id === "chrome") return inspectInstalledChromePin();
  assert.ok(TIMED_TEXT_BROWSERS.includes(id));
  const launcher = id === "edge" ? EDGE : INSTALLED_COMPATIBILITY_TARGETS[id].launcher;
  const version = await inspectWindowsLauncherVersion(launcher, versionTimeoutMs), binaries = new Map();
  const pin = { version };
  for (const [role, file] of Object.entries(timedTextAlternativeBrowserPaths(id, version))) {
    if (!binaries.has(file)) binaries.set(file, await inspectWindowsBrowserBinary(file));
    pin[role] = binaries.get(file);
  }
  assert.equal(await inspectWindowsLauncherVersion(launcher, versionTimeoutMs), version, "Installed version changed while pinning browser");
  return pin;
}

export function assertTimedTextBrowserPinsEqual(id, before, after) {
  const validate = pin => {
    if (id === "chrome") return validateInstalledChromePin(pin);
    const files = timedTextAlternativeBrowserPaths(id, pin.version);
    assert.deepEqual(Object.keys(pin).sort(), ["version", ...Object.keys(files)].sort());
    for (const [role, exactPath] of Object.entries(files)) {
      const row = pin[role];
      assert.equal(row.path, exactPath);
      assert.ok(Number.isSafeInteger(row.bytes) && row.bytes > 0 && row.bytes <= 1073741824);
      assert.match(row.sha256, /^[0-9a-f]{64}$/);
      assert.deepEqual(Object.keys(row.identity).sort(), ["birthtimeNs", "dev", "ino", "mtimeNs"]);
      for (const value of Object.values(row.identity)) assert.match(value, /^\d+$/);
    }
  };
  validate(before); validate(after);
  assert.deepEqual(after, before, "Installed browser version, identities, or bytes changed during qualification");
}
