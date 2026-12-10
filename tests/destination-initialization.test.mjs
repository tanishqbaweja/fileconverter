import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";

const {outputFiles: [module]} = await build({
  entryPoints: ["workers/random-access-destination.ts"],
  bundle: true,
  format: "esm",
  write: false,
});
const {openEmptyFileStream, openEmptyOpfsAccess} = await import(
  "data:text/javascript;base64," + Buffer.from(module.contents).toString("base64")
);

test("selected asynchronous destination aborts an uncommitted transaction on startup failure", async () => {
  const failure = new DOMException("Destination is out of quota", "QuotaExceededError");
  const {promise: started, resolve: abortStarted} = Promise.withResolvers();
  const {promise: allowed, resolve: releaseAbort} = Promise.withResolvers();
  const steps = [];
  const open = openEmptyFileStream({ async createWritable(options) {
    assert.deepEqual(options, { keepExistingData: false });
    return {
      async truncate(size) { assert.equal(size, 0); steps.push("truncate"); throw failure; },
      async abort(reason) {
        assert.equal(reason, failure);
        steps.push("abort started");
        abortStarted();
        await allowed;
        steps.push("abort settled");
        throw new Error("the stream is already errored");
      },
      close() { assert.fail("Startup failures must not commit"); },
    };
  } });
  const reported = assert.rejects(open, error => error === failure).then(() => steps.push("ready to report"));
  const first = await Promise.race([started.then(() => "abort"), reported.then(() => "report")]);
  releaseAbort();
  assert.equal(first, "abort");
  await reported;
  assert.deepEqual(steps, ["truncate", "abort started", "abort settled", "ready to report"]);
});

test("an OPFS truncate failure releases the exclusive handle before the stage owner handles the error", async () => {
  const failure = new Error("store stopped accepting writes");
  const steps = [];
  await assert.rejects(openEmptyOpfsAccess({ async createSyncAccessHandle() {
    return {
      truncate(size) { assert.equal(size, 0); steps.push("truncate"); throw failure; },
      close() { steps.push("close"); throw new Error("already closed"); },
    };
  } }), error => error === failure);
  steps.push("stage owner may now remove the entry");
  assert.deepEqual(steps, ["truncate", "close", "stage owner may now remove the entry"]);
});

test("successful startup returns the live destination without aborting or closing it", async () => {
  const calls = [];
  const stream = { async truncate(size) { calls.push(size); }, abort() { assert.fail("not opened"); } };
  const lock = { truncate(size) { calls.push(size); }, close() { assert.fail("not opened"); } };
  assert.equal(await openEmptyFileStream({ async createWritable() { return stream; } }), stream);
  assert.equal(await openEmptyOpfsAccess({ async createSyncAccessHandle() { return lock; } }), lock);
  assert.deepEqual(calls, [0, 0]);
});
