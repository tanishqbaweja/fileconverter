import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";

const { outputFiles: [worker] } = await build({
  entryPoints: ["workers/direct-file-writer.worker.ts"],
  bundle: true,
  format: "iife",
  write: false,
});

function start(handle, onResponse = () => {}) {
  let respond;
  const response = new Promise(resolve => { respond = resolve; });
  const scope = {
    postMessage(message) {
      onResponse(message);
      respond({ ...message });
    },
  };
  runInNewContext(worker.text, { self: scope, TextEncoder, Error, DOMException });
  scope.onmessage({ data: {
    type: "init",
    handle,
    controlBuffer: new SharedArrayBuffer(32),
    payloadBuffer: new SharedArrayBuffer(64),
    errorBuffer: new SharedArrayBuffer(128),
  } });
  return response;
}

test("failed initial truncate aborts the destination transaction before the parent can terminate the worker", async () => {
  const rejection = new DOMException("Permission changed during truncate", "NotAllowedError");
  let releaseAbort;
  const abortMayFinish = new Promise(resolve => { releaseAbort = resolve; });
  let markAbortStarted;
  const abortStarted = new Promise(resolve => { markAbortStarted = resolve; });
  let reacted = false;
  const trace = [];
  const response = start({ async createWritable({ keepExistingData }) {
    assert.equal(keepExistingData, false);
    trace.push("open");
    return {
      async truncate(bytes) {
        assert.equal(bytes, 0);
        trace.push("truncate");
        throw rejection;
      },
      async abort(reason) {
        assert.equal(reason, rejection);
        trace.push("abort");
        markAbortStarted();
        await abortMayFinish;
        trace.push("abort settled");
      },
      getWriter() { assert.fail("a rejected setup must not acquire a writer"); },
      close() { assert.fail("a rejected setup must not commit output"); },
    };
  } }, () => { reacted = true; trace.push("reply"); });
  const first = await Promise.race([abortStarted.then(() => "abort"), response.then(() => "reply")]);
  releaseAbort();
  assert.equal(first, "abort");
  assert.equal(reacted, false);
  assert.deepEqual(await response, { type: "init-error", message: "NotAllowedError: Permission changed during truncate" });
  assert.deepEqual(trace, ["open", "truncate", "abort", "abort settled", "reply"]);
});

test("failed abort preserves the original startup error, while a fresh successful open is not aborted", async () => {
  const trace = [];
  const rejection = new Error("could not acquire writer");
  const handle = () => ({ async createWritable() {
    return {
      async truncate() { trace.push("truncate"); },
      async abort(reason) {
        assert.equal(reason, rejection);
        trace.push("abort");
        throw new Error("stream already errored");
      },
      getWriter() {
        trace.push("getWriter");
        if (trace.length === 2) throw rejection;
        return {};
      },
    };
  } });
  assert.deepEqual(await start(handle()), { type: "init-error", message: "Error: could not acquire writer" });
  assert.deepEqual(await start(handle()), { type: "ready" });
  assert.deepEqual(trace, ["truncate", "getWriter", "abort", "truncate", "getWriter"]);
});
