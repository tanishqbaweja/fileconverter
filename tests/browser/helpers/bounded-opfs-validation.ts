import { expect, type Page } from "@playwright/test";
import { mkdir, open } from "node:fs/promises";
import path from "node:path";

export async function copyAndDeleteSmallBrowserOutput(
  page: Page,
  entryName: string,
  outputPath: string,
): Promise<void> {
  // Independent validation only: pull one bounded slice after the preceding
  // disk write has settled. Keep the File in its original browser realm.
  const file = await page.evaluateHandle(async (name) => {
    const root = await navigator.storage.getDirectory();
    return (await root.getFileHandle(name)).getFile();
  }, entryName);
  try {
    const size = await file.evaluate(f => f.size);
    expect(size).toBeGreaterThan(0);
    await mkdir(path.dirname(outputPath), { recursive: true });
    const output = await open(outputPath, "w");
    try {
      for (let offset = 0; offset < size; offset += 65536) {
        const bytes = await file.evaluate(async (f, start) =>
          Array.from(new Uint8Array(await f.slice(start, start + 65536).arrayBuffer())), offset);
        expect(bytes.length).toBe(Math.min(size - offset, 65536));
        const chunk = Buffer.from(bytes);
        let used = 0;
        while (used < chunk.length) {
          const { bytesWritten } = await output.write(chunk, used, chunk.length - used);
          if (!bytesWritten) throw new Error("Validation write made no progress");
          used += bytesWritten;
        }
      }
      expect((await output.stat()).size).toBe(size);
    } finally { await output.close(); }
  } finally {
    try { await file.dispose(); }
    finally { await page.evaluate(async name => (await navigator.storage.getDirectory()).removeEntry(name), entryName); }
  }
}
