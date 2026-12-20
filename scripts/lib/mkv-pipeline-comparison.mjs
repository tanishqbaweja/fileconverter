// Numeric presentation only. The caller must first verify the originals,
// both reference chains, Chrome journals, and each completed disk output.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { replayChromiumBurstRoles, sameChromiumBirth } from "./replay-chromium-burst-role.mjs";

// Keep the complete observation period visible alongside (not in place
// of) the specified per-conversion test. Do not guess a process role from
// the time or size of a spike in another browser session.
export async function sessionDiagnostics(read, reports) {
  const sha = value => createHash("sha256").update(value).digest("hex");
  const sessions = [];
  for (const report of reports) for (const [i, arm] of report.arms.entries()) {
    const packed = await read(arm.archive.file);
    assert.equal(sha(packed), arm.archive.sha256);
    const raw = gunzipSync(packed, { maxOutputLength: 32 * 1048576 });
    assert.equal(sha(raw), arm.archive.decodedSha256);
    const rows = JSON.parse(raw);
    const roles = arm.burstRoleWitness ? replayChromiumBurstRoles(arm.burstRoleWitness, rows) : [];
    const delta = s => (s.privateBytes - arm.blank.privateBytes) / 1048576;
    const job = s => arm.cases.findIndex(({ conversionWindow: w }) =>
      w && Date.parse(s.timestamp) >= w.start && Date.parse(s.timestamp) <= w.end);
    const observed = rows.filter(s => Date.parse(s.timestamp) >= Date.parse(arm.blank.lastTimestamp));
    const valid = observed.filter(s => s.privateBytes !== null);
    for (const s of valid) {
      assert.equal(s.privateBytes, s.processes.reduce((sum, p) => sum + p.privateBytes, 0));
    }
    const active = valid.filter(s => job(s) !== -1);
    const peak = samples => samples.reduce((a, b) => a.privateBytes >= b.privateBytes ? a : b);
    assert.deepEqual(peak(active), arm.memory.peak);
    assert.equal(delta(peak(active)), arm.memory.incrementalPrivateMiB);
    const high = peak(valid);
    const largest = high.processes.reduce((a, b) => a.privateBytes >= b.privateBytes ? a : b);
    const over = valid.filter(s => delta(s) > 250);
    sessions.push({
      inputBytes: report.fixture?.bytes ?? report.originalBefore.bytes, session: i + 1,
      validSamples: valid.length, unavailableSamples: observed.length - valid.length,
      activePeakMiB: delta(peak(active)), observedPeakMiB: delta(high), peakTimestamp: high.timestamp,
      peakDuringJob: job(high) < 0 ? null : job(high) + 1,
      activeOverLimitSamples: over.filter(s => job(s) !== -1).length,
      outsideJobOverLimitSamples: over.filter(s => job(s) === -1).length,
      largestAtPeak: { pid: largest.pid, creationFileTime: largest.creationFileTime,
        browserAgeAtBirthMs: Date.parse(largest.createdAt) - Date.parse(arm.identity.createdAt),
        privateMiB: largest.privateBytes / 1048576,
        role: roles.find(p => sameChromiumBirth(p, largest))?.role ?? (largest.type === "unknown" ? null : largest.type) },
    });
  }
  return sessions;
}

export function summarizePipelineSizes(original, middle, large) {
  const receipts = [original, middle, large], rows = [];
  const sizes = [2958573265, 5347972392, 9507509956];
  for (const [index, r] of receipts.entries()) {
    const inputBytes = index === 0 ? r.originalBefore.bytes : r.fixture.bytes;
    assert.equal(inputBytes, sizes[index]);
    assert.deepEqual(r.originalAfter, original.originalBefore);
    assert.equal(r.peakLimitMiB, 250);
    assert.equal(r.cleanupLimitMiB, 96);
    assert.equal(r.nativeConversionUsed, false);
    assert.equal(r.browserServicesDisabled, false);
    const passed = r.status.startsWith("passed-");
    if (passed) assert.deepEqual(r.arms.map(a => a.cases.length), [3, 1]);
    for (const [session, a] of r.arms.entries()) {
      assert.equal(a.schedule, "pipeline");
      assert.deepEqual(a.browser, original.arms[0].browser);
      assert.equal(a.releaseWorker.sha256, original.arms[0].releaseWorker.sha256);
      assert.equal(a.productionPageBinding.sha256, original.arms[0].productionPageBinding.sha256);
      for (const [job, c] of a.cases.entries()) {
        const verified = Boolean(c.outputRemoved && c.validation?.candidateGate.passed && c.state === "complete");
        const wallMs = verified ? c.metrics.elapsedMs : null;
        if (verified) assert.ok(Number.isFinite(wallMs) && wallMs > 0);
        const outputBytes = verified ? c.metrics.outputBytes : null;
        const peakMiB = c.memory?.incrementalPrivateMiB ?? null;
        const cleanupMiB = c.cleanupAboveIdleMiB ?? null;
        const accepted = verified && Number.isFinite(peakMiB) && peakMiB <= 250 &&
          Number.isFinite(cleanupMiB) && cleanupMiB <= 96;
        if (passed) assert.ok(accepted);
        rows.push({ inputBytes, session: session + 1, job: job + 1, verified, outputBytes, peakMiB, cleanupMiB,
          seconds: verified ? wallMs / 1000 : null,
          outputMiBps: verified ? outputBytes * 1000 / (1048576 * wallMs) : null,
          queuedBytes: c.metrics?.peakQueuedBytes ?? null,
          pendingWrites: c.metrics?.peakPendingOperations ?? null, bothMemoryChecksPassed: accepted });
      }
    }
  }
  return { mode: "Headless Chrome HEVC/AAC stream copy, one pending write, private only",
    allThreeSizesPassed: receipts.every(r => r.status.startsWith("passed-")),
    peakFormula: "Complete Chrome tree peak private MiB during conversion minus stable blank private MiB",
    cleanupFormula: "Stable post-job private MiB minus loaded idle private MiB",
    rows };
}

const display = n => n === null ? "unavailable" : typeof n === "number" && !Number.isInteger(n) ? n.toFixed(3) : String(n);
export function formatPipelineSizes(summary) {
  const keys = Object.keys(summary.rows[0]);
  const csv = [keys, ...summary.rows.map(row => keys.map(k => display(row[k])))].map(row => row.join(",")).join("\n") + "\n";
  const cols = [
    ["inputBytes", "Input GB", 1e9], ["outputBytes", "Output GB", 1e9],
    ["peakMiB", "Peak MiB", 1, 250], ["cleanupMiB", "Cleanup MiB", 1, 96],
    ["seconds", "Seconds", 1], ["outputMiBps", "Output MiB/s", 1],
  ];
  const ceilings = cols.map(([key, , , limit]) => Math.max(1, limit ?? 0, ...summary.rows.map(r => r[key] ?? 0)));
  const header = cols.map(([, title, , limit]) => "<th>" + title + (limit ? "<br>limit " + limit : "") + "</th>").join("");
  const body = summary.rows.map(row => {
    const cells = cols.map(([key, , unit, limit], i) => {
      const n = row[key];
      if (n === null) return "<td>—</td>";
      assert.ok(Number.isFinite(n));
      const width = Math.max(0, n / ceilings[i] * 100).toFixed(2);
      const color = limit && n > limit ? "#ffd7c6" : "#bde3da";
      return '<td style="background:linear-gradient(to right,' + color + ' ' + width + '%,transparent ' + width + '%)">' +
        display(n / unit) + "</td>";
    }).join("");
    return "<tr><th>S" + row.session + " · " + row.job + "</th>" + cells + "<td>" +
      (row.bothMemoryChecksPassed ? "Pass" : row.verified ? "Saved; memory not passed" : "Not verified") + "</td></tr>";
  }).join("");
  const spikes = summary.sessions.filter(s => s.observedPeakMiB > 250).map(s => {
    const p = s.largestAtPeak;
    assert.ok(p.role === null || /^[\w. -]+$/.test(p.role));
    return "<li>" + display(s.inputBytes / 1e9) + " GB, session " + s.session + ": " + display(s.observedPeakMiB) +
      " MiB over blank " + (s.peakDuringJob === null ? "outside conversion" : "during job " + s.peakDuringJob) +
      ". Largest process: " + (p.role ?? "unidentified") + ", " + display(p.privateMiB) + " MiB.</li>";
  }).join("");
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>MKV to MP4 scaling</title>
<meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'">
<style>body{font:16px system-ui;color:#15322c;max-width:74rem;margin:auto;padding:1rem}table{width:100%;border-spacing:4px}td,th{text-align:right;padding:.5rem;white-space:nowrap}section{overflow:auto}h1{line-height:1.15}</style>
<h1>MKV → MP4 · ${summary.allThreeSizesPassed ? "All three repeat gates passed" : "Repeat gate incomplete or failed"}</h1>
<p>${summary.mode}. S1 repeats on the same page; S2 is a new browser. Different source structures; not a matched speed comparison.</p>
<section><table><thead><tr><th>Session · job</th>${header}<th>Job result</th></tr></thead><tbody>${body}</tbody></table></section>
<h2>Whole-session observations</h2><p>The table uses the required conversion windows. These session peaks include time between jobs and do not replace the conversion measurements.</p>
<ul>${spikes}</ul>
<p>${summary.peakFormula}. ${summary.cleanupFormula}. Bars use the largest value or limit in each column.
Throughput uses verified output bytes and browser elapsed time, excluding validation. A dash means unavailable.</p></html>\n`;
  return { csv, html, json: JSON.stringify(summary, null, 2) + "\n" };
}
