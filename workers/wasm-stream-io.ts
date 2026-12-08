interface FixedHeapCodec {
  _malloc(bytes: number): number;
  _free(pointer: number): void;
}

/** Own partial setup too: a Wasm allocator may return zero or throw. */
export function openWasmStreamIo(
  codec: FixedHeapCodec,
  create: () => number,
  destroy: (handle: number) => void,
  inputBytes: number,
  outputBytes: number,
  handleError: string,
  bufferError: string,
) {
  let handle = 0, inputPointer = 0, outputPointer = 0;
  const close = () => {
    const releaseHandle = handle, releaseInput = inputPointer, releaseOutput = outputPointer;
    handle = inputPointer = outputPointer = 0;
    // A native cleanup trap must not skip the other owned resources.
    try {
      if (releaseOutput) codec._free(releaseOutput);
    } finally {
      try {
        if (releaseInput) codec._free(releaseInput);
      } finally {
        if (releaseHandle) destroy(releaseHandle);
      }
    }
  };
  try {
    handle = create();
    if (!handle) throw new Error(handleError);
    inputPointer = codec._malloc(inputBytes);
    if (!inputPointer) throw new Error(bufferError);
    outputPointer = codec._malloc(outputBytes);
    if (!outputPointer) throw new Error(bufferError);
    return { handle, inputPointer, outputPointer, close };
  } catch (cause) {
    try { close(); }
    catch (cleanupError) {
      throw new AggregateError([cause, cleanupError], cause instanceof Error ? cause.message : bufferError, { cause });
    }
    throw cause;
  }
}

export async function cancelWasmStreamReader(
  reader: ReadableStreamBYOBReader | ReadableStreamDefaultReader | null,
): Promise<void> {
  if (!reader) return;
  try { await reader.cancel(); }
  catch { /* The source may have errored or already been cancelled. */ }
  finally { reader.releaseLock(); }
}
