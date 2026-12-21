// Read-only supplement for an already completed MP4 while full decoding
// runs. Bind the receipt to that exact output. Never log private tag values.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { lstat, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { checkedOriginal } from "./lib/protected-mkv-mov.mjs";
import { hashLocalFile } from "./lib/linux-mkv-scale.mjs";
import { assertOpfsOutputValidationBackingUnchanged } from "./lib/opfs-output-validation-backing.mjs";
import { mkvProtectedCopy } from "./lib/mkv-protected-copy-contract.mjs";

const root = path.resolve(import.meta.dirname, "..");
const relative = process.argv[2];
assert.equal(process.argv.length, 3);
assert.match(relative, /^work\/mkv-static-delivery-[A-Za-z0-9]{6}\/profile\/Default\/File System\/\d{3}\/t\/\d{2}\/\d{8}$/);
const original = path.join(root, "test.mkv"), file = path.join(root, relative);
const stat = await lstat(file, { bigint: true });
assert.ok(stat.size >= mkvProtectedCopy.minOutputBytes && stat.size <= mkvProtectedCopy.maxOutputBytes);
const physicalIdentity = Object.fromEntries(["dev","ino","size","birthtimeNs","mtimeNs"].map(k => [k,String(stat[k])]));
const proof = { startedAt: new Date().toISOString(), physicalFile: relative, physicalIdentity };
await assertOpfsOutputValidationBackingUnchanged({ file, proof });
proof.originalBefore = await checkedOriginal(original);
const probe = async target => JSON.parse((await promisify(execFile)("ffprobe",
  ["-v","error","-show_entries","stream=codec_name:stream_tags=title,name:format_tags","-of","json",target],
  { cwd: root, windowsHide: true, timeout: 30000, maxBuffer: 524288 })).stdout);
const [input, result] = await Promise.all([probe(original),probe(file)]);
assert.equal(result.format.tags.major_brand, "iso5");
assert.deepEqual(result.streams.map(s => s.codec_name), ["hevc","aac"]);
proof.names = result.streams.map((s, i) => {
  const expected = input.streams[i].tags.title;
  assert.ok(expected && Buffer.byteLength(expected) <= 4096 && expected === s.tags.name);
  return { index: i, codec: s.codec_name, titlePreservedAsName: true };
});
const website = Object.entries(input.format.tags).find(([k]) => k.toLowerCase() === "website")?.[1];
assert.ok(website);
proof.websiteValueInContainerTags = Object.values(result.format.tags).includes(website);
proof.outputSha256 = await hashLocalFile(file);
await assertOpfsOutputValidationBackingUnchanged({ file, proof });
proof.originalAfter = await checkedOriginal(original);
assert.deepEqual(proof.originalBefore, proof.originalAfter);
proof.scriptSha256 = createHash("sha256").update(await readFile(new URL(import.meta.url))).digest("hex");
proof.finishedAt = new Date().toISOString();
const report = "evidence/" + proof.startedAt.replaceAll(/[:.]/g, "-") + "-hevc-mp4-names.json";
await writeFile(path.join(root, report), JSON.stringify(proof,null,2) + "\n", { flag: "wx" });
console.log(JSON.stringify({ report, names: proof.names, websiteValueInContainerTags: proof.websiteValueInContainerTags }));
