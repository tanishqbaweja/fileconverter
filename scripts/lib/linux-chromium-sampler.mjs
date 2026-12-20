import { parentPort, workerData } from "node:worker_threads";
import { linuxTreeSample } from "./linux-chromium-memory.mjs";

// Separate from the UI driver and its event loop. A bounded backlog;
// stop rather than skipping data if the consumer is not keeping up.
const seen = new Set();
let sequence = 0, outstanding = 0;
const timer = setInterval(() => {
  if (outstanding >= 32 || sequence >= 3600) {
    clearInterval(timer);
    parentPort.postMessage({ failure: "Sampler capacity exceeded" });
    return;
  }
  outstanding++;
  parentPort.postMessage(linuxTreeSample(workerData, seen, ++sequence));
}, 100);
parentPort.on("message", () => { outstanding--; });
