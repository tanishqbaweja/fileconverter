import assert from "node:assert/strict";

// Phase heap observations are not summed with each other or the OS counters.
// Return the original readings alongside the activity they were taken during.
export function windowsWritingPhases(report) {
  return report.sessions.flatMap((s, index) => {
    const phases = s.workers.phases;
    const loaded = phases.find(p => p.phase === "loaded");
    assert.ok(loaded.storage.usage === 0 && loaded.storage.quota > 0);
    return s.jobs.map(job => {
      const locate = kind => phases.find(p => p.phase === (job.index+1) + "-" + kind);
      const active = locate("writing"), terminal = locate("terminal"), after = locate("cleanup");
      const observed = role => {
        const realm = active?.realms?.find(x => x.role === role);
        return realm?.available ? realm.usedJSHeapBytes : null;
      };
      if (active) assert.ok(active.startedAt >= job.start && active.completedAt <= job.end);
      if (job.completeByteMatch && after) {
        assert.ok(terminal.startedAt >= job.end && after.startedAt >= terminal.completedAt);
        assert.ok(terminal.storage.usage >= report.plan.outputBytes);
        assert.equal(after.storage.usage, loaded.storage.usage);
      }
      return { session: index+1, save: job.index+1, progressBytes: job.writing ?? null,
        pageHeap: observed("page"), converterHeap: observed("conversion"), writerHeap: observed("mkv-transfer"),
        storageWriting: active?.storage.usage ?? null, storageTerminal: terminal?.storage.usage ?? null,
        storageCleanup: after?.storage.usage ?? null };
    });
  });
}

// Compare the same deployment and the same HEVC/AAC workload, on different
// hosted Windows machines. Never present this as a matched speed A/B test.
export function compareWindowsSizes(five, near) {
  assert.ok(five.passed && five.version === near.version);
  assert.ok(five.originalLocalFailureStillApplies && near.originalLocalFailureStillApplies);
  function evaluate(section) {
    const { rows, passed } = section;
    assert.ok(rows.length >= 1 && rows.length <= 4);
    const input = rows[0].inputBytes;
    assert.ok(rows.every(x => x.inputBytes === input));
    const completed = rows.filter(x => x.verifiedOutputBytes !== null);
    const output = completed[0]?.verifiedOutputBytes ?? null;
    assert.ok(completed.every(x => x.verifiedOutputBytes === output && x.workerMs > 0));
    if (passed) {
      assert.deepEqual(rows.map(x => x.session), [1,1,1,2]);
      assert.deepEqual(rows.map(x => x.save), [1,2,3,1]);
      assert.equal(completed.length, 4);
      assert.ok(rows.every(x => x.passed && !x.missing && x.valid > 0 && x.peakMiB <= 250 &&
        x.cleanupMiB !== null && x.cleanupMiB <= 96 && x.overLimit === 0));
    }
    const durations = rows.slice(0,3).map(x => x.workerMs);
    const medianMs = passed ? durations.sort((a,b) => a-b)[1] : null;
    const observed = rows.map(x => x.cleanupMiB).filter(x => x != null);
    return { input, output, passed, attempts: rows.length, verified: completed.length,
      medianMs, medianMiBps: medianMs === null ? null : input / 1048576 * 1000 / medianMs,
      freshMs: passed ? rows[3].workerMs : null,
      peakMiB: Math.max(...rows.map(x => x.peakMiB)),
      highestCleanupMiB: observed.length ? Math.max(...observed) : null,
      valid: rows.reduce((sum,x) => sum+x.valid,0), missing: rows.reduce((sum,x) => sum+x.missing,0),
      maxRead: rows.every(x => x.maximumReadBytes > 0) ? Math.max(...rows.map(x => x.maximumReadBytes)) : null,
      maxQueue: rows.every(x => x.queue > 0) ? Math.max(...rows.map(x => x.queue)) : null };
  }
  const sizes = [evaluate(five), evaluate(near)];
  const [a,b] = sizes;
  assert.deepEqual([a.input,b.input], [5347972392,9507509956]);
  return { sizes, inputRatio: b.input / a.input, peakDifferenceMiB: b.passed ? b.peakMiB-a.peakMiB : null,
    publicAcceptance: false, speedImprovementProven: false };
}

export function renderWindowsSizes({ sizes }) {
  const html = [];
  for (const [key, label, divisor, floor] of [
    ["input", "MKV · GB", 1e9, 10],
    ["output", "Verified MP4 · GB", 1e9, 10],
    ["peakMiB", "Observed peak · MiB", 1, 250],
    ["medianMs", "Median · seconds", 1000, 0],
    ["medianMiBps", "Median · MiB/s", 1, 0],
  ]) {
    const numbers = sizes.map(s => s[key] === null ? null : s[key]/divisor);
    const maximum = Math.max(floor, ...numbers.filter(n => n !== null));
    html.push("<tr><th>" + label + "</th>" + numbers.map((n,i) => n === null ? "<td>—</td>" :
      '<td style="width:35%">' + n.toFixed(3) +
      '<div style="margin-left:auto;background:' + (i ? "#2859ac" : "#0a676e") + ';height:6px;width:' +
      (100*n/maximum).toFixed(2) + '%"></div></td>').join("") + "</tr>");
  }
  return '<h2>Windows scaling · same Chrome binaries</h2>' +
    '<p>Independent CPU runners, same generator and build. Peak includes every attempted save, even failure. ' +
    'Medians use the first three worker times only if the entire series passed; blank means unavailable. ' +
    'Each row has its own scale. The input and output rows share a 10 GB scale. No speedup is inferred.</p>' +
    '<table><tr><th>Measure</th>' + sizes.map(s => '<th>' + (s.input/1e9).toFixed(2) + ' GB · ' + s.verified + '/' + s.attempts +
    ' matched · ' + (s.passed ? 'passed' : 'held') + '</th>').join("") + '</tr>' + html.join("") + '</table>';
}
