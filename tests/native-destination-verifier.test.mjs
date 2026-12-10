import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, link, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { createOwnedRuntimeScratch } from "../scripts/lib/owned-runtime-scratch.mjs";
import { verifyNativeDestination } from "../scripts/verify-native-destination.mjs";

const root = path.resolve(import.meta.dirname, "..");
const target = filename => path.join(root, "fixtures/data", filename);
// Synthetic byte witnesses exercise the verifier only, not actual conversion.
const expectedTsv = "name\tnote\tcount\r\nalpha\t\"comma, quote \"\"and\"\" newline\ninside\"\t2\r\nβeta\tUnicode survives\t3\r\n";
const execute = promisify(execFile);
async function withFolder(run) {
  const runtime = await createOwnedRuntimeScratch("native-destination-verifier-");
  try {
    const directory = path.join(runtime.directory, "selected-test-folder");
    await mkdir(directory);
    await run(directory, runtime.directory);
  } finally { await runtime.close(); }
}
const verify = (phase, directory) => verifyNativeDestination({ phase, location: "project", directory });

test("native Save evidence checks exact input, retained sentinel, two outputs and the later empty folder without claiming a dialog", async () => {
  await withFolder(async directory => {
    const marker = path.join(directory, "keep-existing.tsv");
    const first = path.join(directory, "sample.tsv"), retry = path.join(directory, "retry.tsv");
    await copyFile(target("native-picker-sentinel.tsv"), marker);
    const before = await verify("before", directory);
    assert.equal(before.nativeDialogActionsVerifiedByTool, false);
    assert.equal(before.readOnlyVerification, true);
    assert.equal(before.source.bytes, 87);
    assert.deepEqual(Object.keys(before.results), ["sentinel"]);
    await assert.rejects(verify("after", directory), /missing/);
    await writeFile(first, expectedTsv);
    await writeFile(retry, expectedTsv);
    const after = await verify("after", directory);
    assert.deepEqual(before.source, after.source);
    assert.deepEqual(before.results.sentinel, after.results.sentinel);
    assert.deepEqual(after.results.firstSave, after.results.retrySave);
    assert.equal(after.results.firstSave.bytes, Buffer.byteLength(expectedTsv));
    assert.equal(after.folderIdentity, before.folderIdentity);
    assert.doesNotMatch(JSON.stringify(after), /selected-test-folder/);
    await assert.rejects(verify("empty", directory), /unexpected entry/);
    for (const file of [first, retry, marker]) await unlink(file);
    const empty = await verify("empty", directory);
    assert.equal(empty.folderIdentity, before.folderIdentity);
    assert.deepEqual(empty.results, {});
  });
});

test("native Save verifier refuses wrong bytes, unrelated files, unexpected size and ambiguous file identity", async () => {
  await withFolder(async (directory, runtime) => {
    const marker = path.join(directory, "keep-existing.tsv"), payload = await readFile(target("native-picker-sentinel.tsv"));
    await writeFile(marker, Buffer.alloc(payload.length, 65));
    await assert.rejects(verify("before", directory), /sentinel bytes differ/);
    await writeFile(marker, Buffer.alloc(513));
    await assert.rejects(verify("before", directory), /unexpected size/);
    await writeFile(marker, payload);
    const unrelated = path.join(directory, "not-a-protocol-file.txt");
    await writeFile(unrelated, "not part of the test");
    await assert.rejects(verify("before", directory), /unexpected entry/);
    const result = await execute(process.execPath, ["scripts/verify-native-destination.mjs", "before", "project", directory],
      { cwd: root, windowsHide: true }).then(() => assert.fail("Expected the CLI to refuse the extra file"), error => error);
    assert.equal(result.code, 1);
    assert.equal(result.stdout, "");
    assert.doesNotMatch(result.stderr, /selected-test-folder|not-a-protocol-file/);
    await unlink(unrelated);
    await unlink(marker);
    const existing = path.join(runtime, "owned-linked-file.tsv");
    await writeFile(existing, payload);
    await link(existing, marker);
    await assert.rejects(verify("before", directory), /not a single regular file/);
  });
});

test("project and second-location labels are checked from the resolved folder, not the caller label", async () => {
  await withFolder(async (directory, runtime) => {
    await assert.rejects(verify("empty", path.join(root, "work")), /strictly inside/);
    await assert.rejects(verify("empty", path.parse(directory).root), /root is not/);
    await assert.rejects(verify("empty", "//unneeded-share/do-not-resolve"), /local folder/);
    await assert.rejects(verifyNativeDestination({ phase: "empty", location: "second", directory }), /outside the repository/);
    // Simulate another location within the owned test scratch; no external
    // or second physical drive is used by the unit suite.
    const syntheticRepository = path.join(runtime, "reference-repository");
    await mkdir(path.join(syntheticRepository, "fixtures/data"), { recursive: true });
    await copyFile(target("sample.csv"), path.join(syntheticRepository, "fixtures/data/sample.csv"));
    const evidence = await verifyNativeDestination({ phase: "empty", location: "second", directory, repositoryRoot: syntheticRepository });
    assert.equal(evidence.location, "second");
    assert.equal(evidence.differentPathRootFromRepository, false);
    assert.equal(evidence.nativeDialogActionsVerifiedByTool, false);
  });
});
