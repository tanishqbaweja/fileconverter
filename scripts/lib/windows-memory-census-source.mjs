import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { makeBirthAwareMemoryObserver } from "./birth-aware-memory-observer-source.mjs";

const read = name => readFile(new URL(name, import.meta.url), "utf8");
const sha = text => createHash("sha256").update(text).digest("hex");
export async function censusSource() {
  const [baseline, helper, census] = await Promise.all([
    read("windows-tree-monitor.cs"), read("windows-process-birth-proof.cs"), read("windows-memory-census.cs"),
  ]);
  const before = makeBirthAwareMemoryObserver(baseline, helper);
  // Keep the pinned observer's root identity, descendant traversal,
  // PID-reuse checks, queue, null handling and totals. No second process lookup
  // between discovering a member and recording its counters in Take().
  let generated = before.generated;
  function change(from, to) {
    assert.equal(generated.split(from).length, 2, "Expected unique observer anchor");
    generated = generated.replace(from, to);
  }
  // The opt-in census took < half the time of PSAPI on this host.
  // Sample twice as often to reduce unseen short child lifetimes.
  change("intervalMs < 100 || intervalMs > 1000", "intervalMs != 50");
  const start = generated.indexOf("        var entries = new Dictionary<int, Entry>();");
  const end = generated.indexOf("        if (!entries.ContainsKey(rootPid))", start);
  assert.ok(start > 0 && end > start);
  change(generated.slice(start, end), "        var entries = census.Capture();\n");
  change("    TreeSample Take() {", `    readonly MemoryCensus census = new MemoryCensus();
    ReadResult CensusRow(MemoryCensus.Record entry, long minimum, long expected) {
      if (ExcludeByBirth((uint)entry.pid, (uint)entry.parentPid, entry.created, entry.created,
          minimum, expected, "SystemProcessInformation")) return null;
      return new ReadResult { created=entry.created, row=census.Owned(entry) };
    }
    TreeSample Take() {`);
  change("          Entry entry;", "          MemoryCensus.Record entry;");
  change("Read(entry.pid, entry.parentPid, entry.exe, 0, identity.Value)", "CensusRow(entry, 0, identity.Value)");
  change("Read(pair.Value.pid, pair.Value.parentPid, pair.Value.exe, selected[(int)pair.Value.parentPid].created)",
    "CensusRow(pair.Value, selected[(int)pair.Value.parentPid].created, 0)");
  generated += "\n" + census;
  return { generated, generatedSha256: sha(generated), censusSha256: sha(census), parentSha256: before.generatedSha256 };
}
