// Explicit opt-in. One fixed CPU job per authenticated, funded profile.
// No account rotation, quota retries, private checkout, media upload or GPU.
import "./lib/hidden-unit-subprocesses.mjs";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import path from "node:path";
import { inspectStressHostMemory } from "./lib/host-memory-preflight.mjs";
import { createOwnedRuntimeScratch } from "./lib/owned-runtime-scratch.mjs";

const root = path.resolve(import.meta.dirname, ".."), exec = promisify(execFile);
const revision = process.argv[2], mode = process.argv[3];
assert.match(revision ?? "", /^[0-9a-f]{40}$/);
assert.ok(process.argv.length === 4 && mode === "--18-paid-cpu-jobs");
const stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
const script = "scripts/colab-browser.py", runtime = await createOwnedRuntimeScratch("colab-batch-");
const options = { cwd: root, env: runtime.env, windowsHide: true, maxBuffer: 262144 };
const cli = (args, timeout = 0) => exec("colab.exe", args, { ...options, timeout });
const report = { revision, startedAt: new Date().toISOString(), jobs: [], windowsAcceptance: false,
  gpuRequested: false, localMediaUploaded: false, scriptSha256: createHash("sha256").update(await readFile(path.join(root, script))).digest("hex") };
try {
  const pin = await exec("git", ["-c", "credential.interactive=never", "ls-remote",
    "https://github.com/tanishqbaweja/fileconverter.git", "refs/heads/media-options"], options);
  assert.equal(pin.stdout.trim().split(/\s+/)[0], revision, "Run only the current public branch");
  const host = await inspectStressHostMemory();
  assert.ok(host.freePhysicalBytes >= 5 * 1024 ** 3 && host.freeVirtualBytes >= 5 * 1024 ** 3);
  const list = (await cli(["profiles"], 30000)).stdout;
  const profiles = list.split(/\r?\n/).map(line =>
    /^\s*\*?\s*([A-Za-z0-9_@.+-]{1,128})\s*\|\s*authenticated\s*$/.exec(line)?.[1]).filter(Boolean);
  assert.ok(profiles.length === 18 && new Set(profiles).size === 18);
  const queue = profiles.slice();
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (queue.length) {
      const usage = await cli(["--profile", queue.shift(), "usage"], 30000).catch(() => null);
      const balance = /Current balance:\s*([\d,.]+) compute units/i.exec(usage?.stdout ?? "");
      assert.ok(balance && Number(balance[1].replaceAll(",", "")) > 0, "Cannot verify positive compute balance");
    }
  }));
  const run = randomBytes(5).toString("hex");
  console.log("Starting 18 independent CPU-only jobs on the pinned revision");
  const jobs = profiles.map(async (profile, i) => {
    const job = i + 1, session = "within-" + run + "-" + job;
    const result = await cli(["--profile", profile, "run", "--session", session, "--timeout", "1800", script, revision, String(job)])
      .catch(error => ({ stdout: error.stdout ?? "", stderr: error.stderr ?? "", failed: true }));
    const lines = result.stdout + "\n" + result.stderr;
    const terminated = lines.includes("Session terminated.");
    const record = { job, session, terminated, status: "cli-failed" };
    try {
      const raw = lines.split(/\r?\n/).find(s => s.startsWith("WITHIN_JOB "));
      const payload = JSON.parse(raw.slice("WITHIN_JOB ".length), (_, value) => typeof value !== "string" ? value :
        value.replace(/\x1b\[[0-9;]*m/g, "").replace(/[\w+.-]+@[\w.-]+\.[a-z]{2,}/gi, "[account]"));
      assert.ok(payload.job === job && payload.revision === revision && payload.cpuOnly && !payload.memoryAcceptance);
      Object.assign(record, payload);
      if (result.failed || !payload.scratchRemoved || !terminated) record.status = "incomplete-cleanup-or-cli";
    } catch {
      record.error = "Missing or invalid CPU result. Do not resubmit on another account.";
    }
    console.log(JSON.stringify({ job, phase: record.phase, status: record.status, stats: record.stats, terminated }));
    return record;
  });
  report.jobs = await Promise.all(jobs);
  report.passed = report.jobs.filter(j => j.status === "passed").length;
  report.allTerminated = report.jobs.every(j => j.terminated);
  report.assigned = report.jobs.reduce((total, job) => total + (job.selected ?? 0), 0);
  report.testsPassed = report.jobs.reduce((total, job) => total + (job.stats?.expected ?? 0), 0);
  for (const group of Map.groupBy(report.jobs, row => row.suite).values()) {
    const [first] = group;
    if (!first.suite || group.some(row => row.inventorySha256 !== first.inventorySha256 ||
        row.parts !== group.length || row.total !== first.total) ||
        new Set(group.map(j => j.part)).size !== group.length ||
        group.reduce((sum, j) => sum + j.selected, 0) !== first.total) report.incompletePartition = true;
  }
  if (report.passed !== 18 || report.incompletePartition || !report.allTerminated) process.exitCode = 1;
} finally {
  await runtime.close();
  report.finishedAt = new Date().toISOString();
  const file = "evidence/" + stamp + "-colab-cpu-jobs.json";
  await writeFile(path.join(root, file), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ file, passed: report.passed }));
}
