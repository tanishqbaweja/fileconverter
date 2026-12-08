import path from "node:path";
import { auditReleaseWasmMemories } from "./lib/release-wasm-memory.mjs";

const staticRoot = "dist/client";
try {
  const { wasmBytes, modules } = await auditReleaseWasmMemories(path.resolve(import.meta.dirname, "..", staticRoot));
  console.log(JSON.stringify({ staticRoot, wasmFiles: modules.length, wasmBytes, modules }));
} catch (error) {
  console.error(`Release Wasm memory audit failed: ${error.message}`);
  process.exitCode = 1;
}
