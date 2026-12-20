import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createOwnedRuntimeScratch } from "../scripts/lib/owned-runtime-scratch.mjs";
import { selectOwnedLocalBrowserFile, selectOwnedLocalBrowserFiles } from "../scripts/lib/select-owned-local-browser-file.mjs";
function mockPage({ missing = false, fail = false, failDetach = false } = {}) {
  const commands = []; let detach = 0;
  const page = { context: () => ({ newCDPSession: async () => ({ async send(method, params) {
    commands.push({ method, params });
    if (method === "DOM.getDocument") return { root: { nodeId: 1 } };
    if (method === "DOM.querySelector") return { nodeId: missing ? 0 : 2 };
    assert.equal(method, "DOM.setFileInputFiles"); if (fail) throw new Error("Synthetic native chooser failure"); return {};
  }, async detach() { detach++; if (failDetach) throw new Error("Synthetic detach failure"); } }) }) };
  return { page, commands, get detached() { return detach; } };
}
test("a batch validates every local path before sending even one path to the browser", async () => {
  const runtime = await createOwnedRuntimeScratch("local-selection-batch-");
  try {
    const files = ["one.mkv", "two.mkv"].map(name => path.join(runtime.directory, name));
    for (const file of files) await writeFile(file, "fixture", { flag: "wx" });
    const mock = mockPage();
    await assert.rejects(selectOwnedLocalBrowserFiles(mock.page, [files[0], "test.mkv"], runtime.directory), /owned fixture/);
    assert.equal(mock.commands.length, 0);
    const result = await selectOwnedLocalBrowserFiles(mock.page, files, runtime.directory);
    assert.equal(result.selectedLocalPathCount, 2);
    assert.equal(result.contentPayloadsSent, 0);
    assert.deepEqual(mock.commands.at(-1).params.files, files);
  } finally { await runtime.close(); }
});

test("owned local selector sends only actual absolute file path through native DOM API and closes its diagnostic session", async () => {
  const runtime = await createOwnedRuntimeScratch("local-file-selection-test-");
  try {
    const file = path.join(runtime.directory, "input with spaces.docx"); await writeFile(file, "small fixture");
    const mock = mockPage(), result = await selectOwnedLocalBrowserFile(mock.page, file, runtime.directory);
    assert.deepEqual(mock.commands.map(c => c.method), ["DOM.getDocument", "DOM.querySelector", "DOM.setFileInputFiles"]);
    assert.deepEqual(mock.commands.at(-1).params, { nodeId: 2, files: [file] }); assert.equal(mock.detached, 1);
    assert.equal(result.selectedFileBytes, 13); assert.equal(result.contentPayloadsSent, 0); assert.equal(result.nodeFileContentsRead, false);
    assert.equal((await readFile(file, "utf8")), "small fixture");
    const source = await readFile(new URL("../scripts/lib/select-owned-local-browser-file.mjs", import.meta.url), "utf8");
    assert.doesNotMatch(source, /(?:readFile|createReadStream|arrayBuffer|readFileSync|\.setInputFiles)\s*\(/);
  } finally { await runtime.close(); }
});
test("offline picker borrows one session without detaching between selections or skipping path checks", async () => {
  const runtime = await createOwnedRuntimeScratch("local-chooser-offline-");
  try {
    const file = path.join(runtime.directory, "fixture.mkv");
    await writeFile(file, "x", { flag: "wx" });
    const mock = mockPage(), session = await mock.page.context().newCDPSession();
    try {
      await assert.rejects(selectOwnedLocalBrowserFile(mock.page, "test.mkv", runtime.directory, session));
      assert.equal(mock.commands.length, 0);
      for (let i = 0; i < 2; i++) {
        const s = await selectOwnedLocalBrowserFile(mock.page, file, runtime.directory, session);
        assert.equal(s.contentPayloadsSent, 0);
        assert.equal(mock.detached, 0);
      }
    } finally { await session.detach(); }
    assert.equal(mock.detached, 1);
  } finally { await runtime.close(); }
});
test("missing input/native selection failures release session and preserve primary error even if detach also fails", async () => {
  const runtime = await createOwnedRuntimeScratch("local-file-selection-test-");
  try {
    const file = path.join(runtime.directory, "input.docx"); await writeFile(file, "x");
    for (const options of [{ missing: true }, { fail: true, failDetach: true }]) {
      const mock = mockPage(options); await assert.rejects(selectOwnedLocalBrowserFile(mock.page, file, runtime.directory),
        options.missing ? /Actual production file input/ : /native chooser failure/); assert.equal(mock.detached, 1);
    }
  } finally { await runtime.close(); }
});
test("outside fixture directory or directory instead of file is refused before any browser command", async () => {
  const runtime = await createOwnedRuntimeScratch("local-file-selection-test-");
  try {
    const subdirectory = path.join(runtime.directory, "scope"); await mkdir(subdirectory);
    const file = path.join(runtime.directory, "outside.docx"); await writeFile(file, "x");
    const mock = mockPage(); await assert.rejects(selectOwnedLocalBrowserFile(mock.page, file, subdirectory), /caller.*owned fixture/);
    await assert.rejects(selectOwnedLocalBrowserFile(mock.page, subdirectory, runtime.directory)); assert.equal(mock.commands.length, 0);
  } finally { await runtime.close(); }
});
