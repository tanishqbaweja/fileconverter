import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { validateNativeBatch } from "./persistent-chromium-memory.mjs";
import { censusSource } from "./windows-memory-census-source.mjs";

export function validateCensusProofs(batch) {
  assert.equal(batch.birthFallbackQueries, 0);
  assert.ok(Array.isArray(batch.ownershipProofs) && batch.ownershipProofs.length <= 32);
  for (const p of batch.ownershipProofs) {
    assert.equal(p.source, "SystemProcessInformation");
    assert.ok(Number.isSafeInteger(p.pid) && p.pid > 0 && Number.isSafeInteger(p.parentPid) && p.parentPid >= 0);
    assert.ok(Number.isSafeInteger(p.observations) && p.observations > 0);
    assert.equal(p.earliestFileTime, p.latestFileTime);
    for (const s of [p.earliestFileTime, p.boundaryFileTime]) assert.match(s, /^[1-9]\d{16,18}$/);
    if (p.reason === "predates-current-parent") assert.ok(BigInt(p.latestFileTime) < BigInt(p.boundaryFileTime));
    else {
      assert.equal(p.reason, "previous-owned-pid-reused");
      assert.notEqual(p.earliestFileTime, p.boundaryFileTime);
    }
  }
}

// Opt-in observer only. The wx source and compiler files are owned by the
// caller's finally-cleaned runtime, not by the main process or the browser.
export async function startCensusMonitor(rootPid, runtime) {
  assert.equal(process.platform, "win32");
  assert.ok(Number.isSafeInteger(rootPid) && rootPid > 0);
  const dir = await realpath(runtime.directory);
  assert.equal(path.dirname(dir), path.resolve(import.meta.dirname, "../../work"));
  const { generated, ...pins } = await censusSource();
  const file = path.join(dir, "windows-memory-census.generated.cs");
  await writeFile(file, generated, { flag: "wx" });
  const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-File",
    path.join(import.meta.dirname, "windows-tree-monitor-birth-aware.ps1"),
    "-SourcePath", file, "-SourceSha256", pins.generatedSha256, "-RootPid", String(rootPid), "-IntervalMs", "50"],
    { cwd: dir, env: runtime.env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  let log = "", sequence = 0, cpuMs = 0, pending, closed, failure, proofs = [];
  const fail = e => { failure ??= e; pending?.reject(failure); };
  child.on("error", fail); child.stdin.on("error", fail); child.stdout.on("error", fail);
  child.stderr.on("data", data => { log = (log + data.toString()).slice(-4096); });
  const exited = once(child, "close").then(([code]) => {
    if (!closed || code !== 0) fail(new Error("Census observer exited " + code + ": " + log));
    return code;
  }, e => { fail(e); return null; });
  let buffer = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", value => {
    if (failure) return;
    buffer += value;
    if (!pending || buffer.length > 8 * 1024 * 1024) return fail(new Error("Census response outside bounds"));
    if (!buffer.includes("\n")) return;
    try { pending.resolve(JSON.parse(buffer)); buffer = ""; }
    catch (e) { fail(e); }
  });
  async function receive(request, deadline) {
    if (failure) throw failure;
    assert.ok(!closed && !pending);
    let timer;
    try {
      return await new Promise((resolve, reject) => {
        pending = { resolve, reject };
        timer = setTimeout(() => fail(new Error("Census deadline exceeded")), deadline);
        if (request) child.stdin.write(request + "\n");
      });
    } finally { clearTimeout(timer); pending = null; }
  }
  const close = () => closed ??= (async () => {
    if (!child.stdin.destroyed) child.stdin.end("quit\n");
    assert.equal(await exited, 0, log);
    if (failure) throw failure;
  })();
  try { assert.equal((await receive(null, 15000)).ready, true); }
  catch (e) { await close().catch(() => {}); throw e; }
  return { pid: child.pid, intervalMs: 50, close,
    ownershipSummary: () => ({ ...pins, backend: "SystemProcessInformation-x64", intervalMs: 50,
      sequence, observerCpuMs: cpuMs, proofs, memoryFormulaChanged: false, processNameOrSandboxExclusions: false }),
    async drain() {
      const batch = await receive("drain", 5000);
      sequence = validateNativeBatch(batch, rootPid, sequence);
      validateCensusProofs(batch);
      assert.ok(batch.observerCpuMs >= cpuMs);
      cpuMs = batch.observerCpuMs;
      proofs = batch.ownershipProofs;
      return batch;
    },
  };
}
