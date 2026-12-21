import { parentPort, workerData } from "node:worker_threads";
import { linuxBurstTick } from "./linux-chromium-memory.mjs";

// Separate from the UI driver and its event loop. A bounded backlog;
// stop rather than skipping data if the consumer is not keeping up.
const seen = new Set();
let sequence = 0, outstanding = 0;
async function sample() {
  if (outstanding >= 32 || sequence >= 9600) {
    parentPort.postMessage({ failure: "Sampler capacity exceeded" });
    return;
  }
  outstanding++;
  const started = performance.now();
  parentPort.postMessage(await linuxBurstTick(workerData, seen, ++sequence));
  setTimeout(sample, Math.max(0, 100 - (performance.now() - started)));
}
setTimeout(sample, 100);
parentPort.on("message", () => { outstanding--; });
