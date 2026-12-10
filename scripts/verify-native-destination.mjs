// Read-only independent check for the human-led Windows Save dialog protocol.
// It makes no requests, launches no browser and never opens a writable handle.
import { createHash } from "node:crypto";
import { lstat, open, opendir, realpath } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const sampleSha = "6a30e8f50200e6b591a94141cf4755799e7d9eef4ada016d9727286c560d4f13";
const sentinel = Buffer.from("state\tmarker\nkeep\tnative-picker-cancel-sentinel\n");
// Hand-authored oracle, not obtained by running the project's CSV encoder.
const tsv = Buffer.from("name\tnote\tcount\r\n" +
  "alpha\t\"comma, quote \"\"and\"\" newline\ninside\"\t2\r\n" +
  "βeta\tUnicode survives\t3\r\n");
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const phases = new Map([
  ["before", ["keep-existing.tsv"]],
  ["after", ["keep-existing.tsv", "retry.tsv", "sample.tsv"]],
  ["empty", []],
]);
const normalize = value => process.platform === "win32" ? value.toLowerCase() : value;
const samePath = (a, b) => normalize(a) === normalize(b);
const inside = (base, target) => {
  const relative = path.relative(normalize(base), normalize(target));
  return relative !== "" && relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
};
class VerificationError extends Error {}
function requireProof(proof, message) { if (!proof) throw new VerificationError(message); }
const sameIdentity = (a, b) => a.dev === b.dev && a.ino === b.ino && a.birthtimeNs === b.birthtimeNs;
const sameFile = (a, b) => sameIdentity(a, b) && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;

async function readPinnedBytes(file, length, expectedSha, role) {
  requireProof(Number.isSafeInteger(length) && length > 0 && length <= 512, "Only bounded protocol files can be read");
  const initial = await lstat(file, { bigint: true });
  requireProof(initial.isFile() && !initial.isSymbolicLink() && initial.nlink === 1n, role + " is not a single regular file");
  requireProof(initial.size === BigInt(length), role + " has an unexpected size");
  const handle = await open(file, "r");
  try {
    requireProof(sameFile(initial, await handle.stat({ bigint: true })), role + " changed before validation");
    const bytes = Buffer.alloc(length);
    for (let at = 0; at < bytes.length;) {
      const { bytesRead } = await handle.read(bytes, at, bytes.length - at, at);
      requireProof(bytesRead > 0, role + " was truncated");
      at += bytesRead;
    }
    requireProof(sameFile(initial, await handle.stat({ bigint: true })) &&
      sameFile(initial, await lstat(file, { bigint: true })), role + " changed during validation");
    requireProof(digest(bytes) === expectedSha, role + " bytes differ from the expected bytes");
    return { bytes: length, sha256: expectedSha };
  } finally { await handle.close(); }
}

async function checkNames(directory, expected) {
  const wanted = new Set(expected);
  for await (const entry of await opendir(directory, { bufferSize: 4 })) {
    requireProof(entry.isFile() && !entry.isSymbolicLink() && wanted.delete(entry.name),
      "The test directory contains an unexpected entry; no other files were opened");
  }
  requireProof(wanted.size === 0, "The test directory is missing one or more required files for this phase");
}

export async function verifyNativeDestination({ phase, location, directory, repositoryRoot = path.resolve(import.meta.dirname, "..") }) {
  requireProof(phases.has(phase) && (location === "project" || location === "second"),
    "Use phase before|after|empty and location project|second");
  requireProof(typeof directory === "string" && directory.length <= 4096 && path.isAbsolute(directory),
    "Supply the absolute path to the chosen disposable folder");
  requireProof(!/^[/\\]{2}/.test(directory), "Use a local folder, not a UNC or device path");
  const expected = phases.get(phase);
  const root = await realpath(repositoryRoot);
  const supplied = path.resolve(directory), verified = await realpath(supplied);
  requireProof(samePath(supplied, verified), "Use a real folder, not a redirected path");
  requireProof(!samePath(verified, path.parse(verified).root), "A drive or share root is not a disposable folder");
  const identity = await lstat(verified, { bigint: true });
  requireProof(identity.isDirectory() && !identity.isSymbolicLink() && identity.ino > 0n,
    "The disposable folder does not have a usable physical identity");
  if (location === "project") {
    const work = path.join(root, "work");
    requireProof(samePath(await realpath(work), work) && inside(work, verified), "Use a new folder strictly inside the repository work directory");
  } else {
    requireProof(!samePath(root, verified) && !inside(root, verified), "The second location has to be outside the repository");
  }
  await checkNames(verified, expected);
  const source = await readPinnedBytes(path.join(root, "fixtures/data/sample.csv"), 87, sampleSha, "Tracked CSV fixture");
  const results = {};
  if (phase !== "empty") results.sentinel = await readPinnedBytes(path.join(verified, "keep-existing.tsv"),
    sentinel.length, digest(sentinel), "Cancellation sentinel");
  if (phase === "after") {
    results.firstSave = await readPinnedBytes(path.join(verified, "sample.tsv"), tsv.length, digest(tsv), "First native save output");
    results.retrySave = await readPinnedBytes(path.join(verified, "retry.tsv"), tsv.length, digest(tsv), "Retry native save output");
  }
  await checkNames(verified, expected);
  requireProof(sameIdentity(identity, await lstat(verified, { bigint: true })) && samePath(await realpath(verified), verified),
    "The disposable folder changed during validation");
  return {
    schemaVersion: 1, phase, location, source, results,
    folderIdentity: digest(`native-picker-v1:${identity.dev}:${identity.ino}:${identity.birthtimeNs}`),
    differentPathRootFromRepository: !samePath(path.parse(root).root, path.parse(verified).root),
    readOnlyVerification: true,
    nativeDialogActionsVerifiedByTool: false,
  };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    requireProof(process.argv.length === 5, "Usage: node scripts/verify-native-destination.mjs before|after|empty project|second <absolute folder>");
    const [phase, location, directory] = process.argv.slice(2);
    console.log(JSON.stringify(await verifyNativeDestination({ phase, location, directory }), null, 2));
  } catch (error) {
    // Filesystem errors can contain personal paths. Only print controlled
    // protocol diagnostics or a generic failure for the requested directory.
    console.error(error instanceof VerificationError ? error.message : "Could not read the selected test folder or fixture");
    process.exitCode = 1;
  }
}
