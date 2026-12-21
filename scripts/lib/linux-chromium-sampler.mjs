import { parentPort, workerData } from "node:worker_threads";
import { linuxBurstTick, scheduledRollups, census } from "./linux-chromium-memory.mjs";

// Separate from the UI driver and its event loop. A bounded backlog;
// stop rather than skipping data if the consumer is not keeping up.
const seen = new Set();
const reader = workerData.scheduled ? scheduledRollups(undefined, workerData.backing) : undefined;
if (workerData.faults) Object.assign(reader, { faults: true, scan: () => census(true) });
let sequence = 0, outstanding = 0;
async function sample() {
  if (outstanding >= 32 || sequence >= 9600) {
    parentPort.postMessage({ failure: "Sampler capacity exceeded" });
    return;
  }
  outstanding++;
  const started = performance.now();
  const row = await linuxBurstTick(workerData.root, seen, ++sequence, reader);
  if (reader) row.scheduledReadMs = performance.now() - started;
  parentPort.postMessage(row);
  setTimeout(sample, Math.max(0, 100 - (performance.now() - started)));
}
setTimeout(sample, 100);
parentPort.on("message", () => { outstanding--; });
