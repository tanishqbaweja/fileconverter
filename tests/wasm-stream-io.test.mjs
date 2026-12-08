import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { cancelWasmStreamReader, openWasmStreamIo } from "../workers/wasm-stream-io.ts";

const open = (codec, create, destroy) => openWasmStreamIo(codec, create, destroy, 256 * 1024, 64 * 1024,
  "Cannot allocate codec handle", "Cannot allocate I/O buffers");

for (const [engine, prefix] of [["bzip2", "bzip2"], ["xz", "xz"], ["xz-decoder", "xz"]]) {
  test(`${engine}: pinned allocator can trap; partial setup is rolled back`, async () => {
    const base = new URL(`../public/engines/${engine}/within-${engine}`, import.meta.url);
    const binary = await WebAssembly.compile(await readFile(new URL(`${base.href}.wasm`)));
    const { default: factory } = await import(`${base.href}.mjs`);
    const instance = await factory({
      instantiateWasm(imports, receive) { receive(new WebAssembly.Instance(binary, imports)); },
      printErr: () => {},
    });
    const before = instance.HEAPU8.byteLength;
    const events = [];
    let handle, input, allocation = 0;
    const create = () => (handle = instance[`_within_${prefix}_create`](1));
    const destroy = value => { events.push(["destroy", value]); instance[`_within_${prefix}_destroy`](value); };
    const setup = {
      _malloc(size) {
        if (++allocation === 1) return (input = instance._malloc(size));
        // Request a whole heap, after genuine context and input allocations.
        // The shipped Emscripten allocator, not a synthetic JS throw, traps.
        return instance._malloc(before);
      },
      _free(value) { events.push(["free", value]); instance._free(value); },
    };
    assert.throws(() => open(setup, create, destroy), { name: "RuntimeError", message: /Aborted\(OOM\)/ });
    assert.ok(handle > 0 && input > 0);
    assert.deepEqual(events, [["free", input], ["destroy", handle]]);
    assert.equal(instance.HEAPU8.byteLength, before);
    const retry = open(instance, create, destroy);
    assert.equal(retry.inputPointer, input, "the released input allocation is reusable in the same heap");
    retry.close();
  });
}

test("zero first allocation skips the second allocation and releases only the context", () => {
  const events = [];
  assert.throws(() => open({ _malloc: bytes => { events.push(["malloc", bytes]); return 0; },
    _free: value => events.push(["free", value]) }, () => 3, handle => events.push(["destroy", handle])),
  /Cannot allocate I\/O buffers/);
  assert.deepEqual(events, [["malloc", 256 * 1024], ["destroy", 3]]);
});

test("release is idempotent and attempts all resources even when one cleanup traps", () => {
  const events = [];
  let pointer = 10;
  const session = open({ _malloc: () => pointer++, _free: value => {
    events.push(["free", value]); if (value === 11) throw new Error("cleanup fault");
  } }, () => 9, handle => events.push(["destroy", handle]));
  assert.throws(session.close, /cleanup fault/);
  session.close();
  assert.deepEqual(events, [["free", 11], ["free", 10], ["destroy", 9]]);
});

test("rollback failure does not hide the allocator error", () => {
  const original = new WebAssembly.RuntimeError("allocator trap");
  const rollback = new Error("rollback trap");
  assert.throws(() => open({ _malloc: () => { throw original; }, _free: () => assert.fail("no allocation") },
    () => 9, () => { throw rollback; }), error => {
    assert.equal(error.cause, original);
    assert.deepEqual(error.errors, [original, rollback]);
    return true;
  });
});

test("cancelling an already errored input still releases the stream lock", async () => {
  const stream = new ReadableStream({ start: controller => controller.error(new Error("input fault")) });
  const reader = stream.getReader();
  assert.equal(stream.locked, true);
  await cancelWasmStreamReader(reader);
  assert.equal(stream.locked, false);
});
