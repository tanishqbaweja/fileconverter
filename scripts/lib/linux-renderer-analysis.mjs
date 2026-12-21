import assert from "node:assert/strict";

const MiB = 1048576;
const counters = ["Anonymous", "Pss_Anon", "Pss_File", "Pss_Shmem", "AnonHugePages"];
const categories = new Set(["stack", "heap", "partition", "v8", "blink", "named-anonymous", "shared-mapping",
  "anonymous-executable", "anonymous", "file-executable", "other"]);
const identity = p => p.pid + ":" + p.startTicks;
const mb = n => n == null ? null : n / MiB;
const delta = (a,b) => a == null || b == null ? null : mb(b - a);
const valid = n => Number.isSafeInteger(n) && n >= 0;

function observation(sample, renderer) {
  if (!sample) return null;
  const p = sample.processes?.find(p => identity(p) === identity(renderer));
  if (!p || p.parentPid !== renderer.parentPid) return null;
  const row = { sequence: sample.sequence, at: sample.elapsedMs, privateMiB: mb(p.privateBytes),
    dirtyMiB: mb(p.privateDirtyBytes), rssMiB: mb(p.rssBytes) };
  if (p.faults && p.afterFaults) row.faults = { before: p.faults, after: p.afterFaults };
  for (const k of counters) {
    assert.ok(p.backing[k] === null || valid(p.backing[k]));
    row[k] = mb(p.backing[k]);
  }
  return row;
}

// Each reading lies between two /proc stat observations of the same
// process. Return the inner and outer count bounds, not a byte estimate.
export function faultBounds(a,b) {
  const result = {};
  for (const key of ["minor", "major"]) {
    const observations = [a?.before?.[key], a?.after?.[key], b?.before?.[key], b?.after?.[key]];
    if (!observations.every((n,i) => valid(n) && (!i || n >= observations[i-1]))) {
      result[key] = null;
      continue;
    }
    const [first, second, third, last] = observations;
    result[key] = { min: third - second, max: last - first };
  }
  return result;
}

function change(a,b,next) {
  if (!a || !b || b.sequence !== a.sequence + 1) return null;
  const result = { sequence: b.sequence, at: b.at, ms: b.at - a.at,
    privateMiB: b.privateMiB - a.privateMiB, dirtyMiB: b.dirtyMiB - a.dirtyMiB,
    rssMiB: b.rssMiB - a.rssMiB, nextMiB: next && next.sequence === b.sequence + 1 ? next.privateMiB - b.privateMiB : null };
  for (const k of counters) result[k] = a[k] === null || b[k] === null ? null : b[k] - a[k];
  if (a.faults || b.faults) result.faults = faultBounds(a.faults, b.faults);
  return result;
}

function checkMap(m, loaded) {
  const out = { phase: m.phase, sequence: m.sequence, triggerMiB: mb(m.triggerBytes),
    readDelayMs: m.started == null ? null : m.started - m.tickMs, readEndMs: m.readEnd == null ? null : m.readEnd - m.tickMs,
    mapMiB: null, groups: null };
  if (!m.summary) return { ...out, reason: m.reason ?? "unavailable" };
  const { groups, count, privateBytes } = m.summary;
  assert.ok(valid(count) && count > 0 && count <= 32768 && m.started >= m.requested && m.readEnd >= m.started);
  assert.equal(Object.values(groups).reduce((n,g) => n + g.regions,0), count);
  assert.equal(Object.values(groups).reduce((n,g) => n + g.privateBytes,0), privateBytes);
  out.mapMiB = mb(privateBytes);
  out.groups = Object.keys(groups).map(key => {
    assert.ok(categories.has(key));
    const g = groups[key];
    assert.ok(Object.values(g).every(valid) && g.dirtyBytes <= g.privateBytes && g.largestPrivateBytes <= g.privateBytes);
    return { key, privateMiB: mb(g.privateBytes), dirtyMiB: mb(g.dirtyBytes),
      fromLoadedMiB: delta(loaded?.groups[key]?.privateBytes, g.privateBytes),
      largestPrivateMiB: mb(g.largestPrivateBytes) };
  }).sort((a,b) => b.privateMiB - a.privateMiB);
  return out;
}

export function regionAnalysis(job, active, loaded, labels, peak) {
  const { renderer, observations, limit, stopped, error, busy, capped } = job.rendererRegions;
  assert.ok(stopped && limit === 16 && observations.length <= limit && observations[0].phase === "loaded");
  assert.equal(labels.get(identity(renderer)), "renderer");
  const initial = observation(loaded, renderer);
  assert.equal(initial.sequence, observations[0].sequence);
  assert.equal(initial.privateMiB, mb(observations[0].triggerBytes));
  const rows = active.map(s => observation(s, renderer));
  const changes = rows.map((row,i) => change(rows[i-1], row, rows[i+1])).filter(Boolean);
  const late = changes.filter(c => c.at - job.start > 1000);
  const largest = list => list.reduce((a,b) => !a || a.privateMiB < b.privateMiB ? b : a, null);
  const selected = observations.filter(m => m.job === job.index || m.phase === "loaded");
  for (const m of selected) {
    assert.ok(["rise","loaded","cleanup","active"].includes(m.phase));
    if (m.phase === "rise" || m.phase === "active") {
      const row = rows.find(x => x?.sequence === m.sequence);
      assert.equal(row.privateMiB, mb(m.triggerBytes));
      assert.equal(row.at, m.tickMs);
      if (m.phase === "rise") {
        assert.ok(m.riseBytes >= 28*MiB);
        assert.equal(changes.find(c => c.sequence === m.sequence).privateMiB, mb(m.riseBytes));
      }
    }
  }
  return { renderer: identity(renderer), error, busy, capped, loaded: initial,
    peak: observation(peak, renderer), valid: rows.filter(Boolean).length,
    largest: largest(changes), largestAfterFirstSecond: largest(late),
    probes: selected.map(m => checkMap(m, observations[0].summary)) };
}

const fmt = n => Number.isFinite(n) ? n.toFixed(3) : "—";
export function regionTable(details) {
  const changes = details.map(({ writer, regions: { largestAfterFirstSecond: c } }) =>
    `<tr><td>${writer}</td><td>${c?.sequence ?? "—"}</td><td>${c?.ms ?? "—"}</td>` +
    ["privateMiB","dirtyMiB","rssMiB","Anonymous","Pss_Anon","Pss_File","Pss_Shmem","nextMiB"]
      .map(k => `<td>${fmt(c?.[k])}</td>`).join("") + "</tr>").join("");
  const probes = details.flatMap(({ writer,regions },i) => regions.probes.filter(p => !i || p.phase !== "loaded").map(p =>
    `<tr><td>${p.phase === "loaded" ? "session" : writer}</td><td>${p.phase}</td><td>${p.sequence}</td><td>${fmt(p.triggerMiB)}</td><td>${fmt(p.mapMiB)}</td><td>${p.readEndMs ?? "—"}</td><td>${p.groups?.slice(0,3).map(g=>g.key + " " + fmt(g.privateMiB)).join(", ") ?? "unavailable"}</td></tr>`)).join("");
  return `<h2>Largest renderer rise after the first second</h2>
<p>MiB change from the preceding valid tick of this same renderer birth. "Next" is the following private change.
Anonymous resident and proportional shares (PSS) overlap private memory; these are diagnostics, not sums or replacements for the whole-tree limit. The first second still counts toward that limit.</p>
<div class="scroll"><table><tr><th>Job</th><th>Tick</th><th>ms</th><th>Private</th><th>Dirty</th><th>RSS</th><th>Anon</th><th>Anon PSS</th><th>File PSS</th><th>Shared PSS</th><th>Next</th></tr>${changes}</table></div>
<h2>Follow-up map reads of the loaded renderer</h2>
<p>Absolute private MiB by mapping class. The delay includes time from tick start to the end of reading the maps.
The process may change during the read; the later snapshot is not the spike and does not identify an allocation call site.</p>
<div class="scroll"><table><tr><th>Job</th><th>Phase</th><th>Tick</th><th>Tick MiB</th><th>Later MiB</th><th>Delay ms</th><th>Largest classes, MiB</th></tr>${probes}</table></div>`;
}
