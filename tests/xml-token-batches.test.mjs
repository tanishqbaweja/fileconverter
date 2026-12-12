import assert from "node:assert/strict";
import test from "node:test";
import { runXmlToNdjson } from "../workers/xml-conversion.ts";

const windowBytes = 262144;

function harness(content, writeHook = () => {}, { cancelError } = {}) {
  const blob = new Blob([content]);
  const metrics = { inputBytes: 0, maxReadChunkBytes: 0 };
  const state = { pending: 0, peak: 0, closes: 0, cancels: 0, reads: 0, writes: 0, bytes: 0 };
  return { state, metrics, runtime: {
    file: { size: blob.size, stream() {
      const reader = blob.stream().getReader({ mode: "byob" });
      return { getReader(opts) {
        assert.equal(opts.mode, "byob");
        return {
          async read(buffer) {
            assert.equal(state.pending, 0, "No read ahead of a pending write");
            assert.equal(buffer.length, windowBytes);
            state.reads++;
            return reader.read(buffer);
          },
          async cancel() {
            state.cancels++;
            await reader.cancel();
            if (cancelError) throw cancelError;
          },
          releaseLock() { state.closes++; reader.releaseLock(); },
        };
      } };
    } },
    metrics, warn() {}, progress() {}, assertActive() {},
    async write(bytes) {
      assert.equal(++state.pending, 1);
      state.peak = Math.max(state.peak, state.pending);
      assert.ok(bytes.length > 0 && bytes.length <= windowBytes);
      state.writes++; state.bytes += bytes.length;
      try { await writeHook(bytes); } finally { state.pending--; }
    },
  } };
}

test("lazy XML batches preserve event semantics, UTF-8 boundaries and awaited writes", async () => {
  const payload = '🧪 & 😀 α\\"'.repeat(52000);
  const xml = '<?xml version="1.0" encoding="UTF-8"?><r xmlns:p="urn:x"><p:a k="a&amp;b"><![CDATA[' +
    payload + ']]></p:a><!--keep--><?record sentinel?><empty/>tail&#10;</r>';
  const output = [];
  const { runtime, metrics, state } = harness(xml, async bytes => {
    output.push(bytes);
    await new Promise(resolve => setImmediate(resolve));
  });
  await runXmlToNdjson(runtime);
  const events = Buffer.concat(output).toString("utf8").trimEnd().split("\n").map(line => JSON.parse(line));
  assert.deepEqual(events.slice(0, 4), [
    { type: "startDocument" }, { type: "declaration", version: "1.0", encoding: "UTF-8", standalone: null },
    { type: "startElement", name: "r", attributes: [{ name: "xmlns:p", value: "urn:x" }], selfClosing: false },
    { type: "startElement", name: "p:a", attributes: [{ name: "k", value: "a&b" }], selfClosing: false },
  ]);
  assert.equal(events.slice(4, -7).map(event => { assert.ok(event.type === "text" && event.cdata); return event.value; }).join(""), payload);
  assert.deepEqual(events.slice(-7), [
    { type: "endElement", name: "p:a" }, { type: "comment", value: "keep" },
    { type: "processingInstruction", target: "record", data: "sentinel" },
    { type: "startElement", name: "empty", attributes: [], selfClosing: true },
    { type: "text", value: "tail\n" }, { type: "endElement", name: "r" }, { type: "endDocument" },
  ]);
  assert.equal(metrics.inputBytes, Buffer.byteLength(xml));
  assert.equal(metrics.maxReadChunkBytes, windowBytes);
  assert.ok(state.writes > 1);
  assert.equal(state.peak, 1);
  assert.equal(state.closes, 1);
  assert.equal(state.cancels, 0);
});

test("write rejection is propagated and retires the file reader without read-ahead", async () => {
  const primary = new Error("sink rejected first bounded write");
  const { runtime, state } = harness(`<r>${"<a>three</a>".repeat(50000)}</r>`, () => { throw primary; },
    { cancelError: new Error("secondary cancellation failed") });
  await assert.rejects(runXmlToNdjson(runtime), error => error === primary);
  assert.deepEqual(state, { pending: 0, peak: 1, closes: 1, cancels: 1, reads: 1, writes: 1, bytes: windowBytes });
});

test("an invalid DTD after real payload failure cannot flush the remaining buffer", async () => {
  const { runtime, state } = harness(`<r>${"<a>three</a>".repeat(8000)}<!DOCTYPE r [<!ENTITY leak SYSTEM 'file:///local'>]></r>`);
  await assert.rejects(runXmlToNdjson(runtime), /DTDs and custom or external entities/);
  assert.ok(state.writes > 0 && state.bytes === state.writes * windowBytes);
  assert.equal(state.closes, 1);
  assert.equal(state.cancels, 1);
});

test("cancellation observed as a write settles prevents further token output or reads", async () => {
  let cancelled = false;
  const primary = new DOMException("User cancelled", "AbortError");
  const { runtime, state } = harness(`<r>${"<a>three</a>".repeat(50000)}</r>`, async () => {
    await new Promise(resolve => setImmediate(resolve));
    cancelled = true;
  });
  runtime.assertActive = () => { if (cancelled) throw primary; };
  await assert.rejects(runXmlToNdjson(runtime), error => error === primary);
  assert.deepEqual(state, { pending: 0, peak: 1, closes: 1, cancels: 1, reads: 1, writes: 1, bytes: windowBytes });
});
