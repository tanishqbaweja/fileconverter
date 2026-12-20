// Bounded, read-only parser benchmark. No browser/conversion speed claim.
import "./lib/hidden-unit-subprocesses.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { openAsBlob } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";
import { checkedOriginal } from "./lib/protected-mkv-mov.mjs";

const root = path.resolve(import.meta.dirname, ".."), original = path.join(root, "test.mkv");
const baseline = "03773e0f2dc0669cc289d82eadce19b139ddfe90";
const parser = "lib/media-source-inspection.ts";
const initial = await checkedOriginal(original);
const previous = execFileSync("git", ["show", baseline + ":" + parser], {
  cwd: root, windowsHide: true, timeout: 10000, maxBuffer: 262144,
});
const current = await readFile(path.join(root, parser));
const load = async data => {
  const result = await build({ stdin: { contents: data, loader: "ts", resolveDir: path.join(root, "lib") },
    bundle: true, platform: "node", format: "esm", write: false });
  const api = await import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].contents).toString("base64"));
  return api.inspectMediaSource;
};

const [before, after] = await Promise.all([load(previous), load(current)]);
const file = await openAsBlob(original);
const runs = [[], []];
const measure = async which => {
  let bytes = 0, calls = 0;
  const tracked = { size: file.size, slice(start, end) {
    bytes += end - start;
    assert.ok(++calls <= 320 && bytes <= 65536 && end > start && start >= 0 && end <= file.size);
    return file.slice(start, end);
  } };
  const inspect = which ? after : before;
  const start = performance.now();
  const { inspectedBytes, matroskaAttachments, ...facts } = await inspect(tracked, "mkv");
  const elapsed = performance.now() - start;
  assert.equal(inspectedBytes, bytes);
  assert.deepEqual(matroskaAttachments, which ? [{ kind: "PNG", bytes: 25923 }] : undefined);
  return { facts, bytes, calls, elapsed };
};
const reference = (await measure(0)).facts;
assert.deepEqual((await measure(1)).facts, reference);
for (let round = 0; round < 8; round++) {
  for (const index of [0, 1, 1, 0]) {
    const { facts, ...result } = await measure(index);
    assert.deepEqual(facts, reference);
    runs[index].push(result);
  }
}
const summary = (list, data) => {
  const sorted = list.map(row => row.elapsed).toSorted((a,b) => a - b);
  const { bytes, calls } = list[0];
  assert.ok(list.every(row => row.bytes === bytes && row.calls === calls));
  return { parserSha256: createHash("sha256").update(data).digest("hex"), bytes, calls,
    medianMs: (sorted[7] + sorted[8]) / 2, milliseconds: list.map(row => row.elapsed) };
};
assert.deepEqual(await checkedOriginal(original), initial);
console.log(JSON.stringify({ scope: "node-file-backed-source-inspection-only", initial, originalUnchanged: true,
  baseline, before: summary(runs[0], previous), after: summary(runs[1], current), trackFactsIdentical: true,
  order: "one warmup each, then ABBA eight times", conversions: 0, browserSpeedMeasured: false }, null, 2));
