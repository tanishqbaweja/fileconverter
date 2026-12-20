// Supplemental, in-place comparison during independent validation. No source
// tag values leave this process. Bind this result to the primary receipt by
// identity and full SHA-256; an unbound result is not acceptable evidence.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, lstat, open, realpath, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { checkedOriginal } from "./lib/protected-mkv-mov.mjs";
import { assertOpfsOutputValidationBackingUnchanged } from "./lib/opfs-output-validation-backing.mjs";

const root = path.resolve(import.meta.dirname, "..");
const relative = process.argv[2];
assert.equal(process.argv.length, 3);
assert.match(relative, /^work\/mkv-static-delivery-[a-zA-Z0-9]{6}\/profile\/Default\/File System\/\d{3}\/t\/\d{2}\/\d{8}$/);
const file = path.join(root, relative), original = path.join(root, "test.mkv");
assert.equal(await realpath(file), file);
const info = await lstat(file, { bigint: true });
assert.ok(info.isFile() && info.size >= 2900000000n && info.size <= 3100000000n);
const physicalIdentity = Object.fromEntries(["dev", "ino", "size", "birthtimeNs", "mtimeNs"].map(k => [k, String(info[k])]));
const report = { startedAt: new Date().toISOString(), physicalFile: relative, physicalIdentity,
  originalBefore: await checkedOriginal(original), independentlyVerified: false };
const probe = async target => JSON.parse((await promisify(execFile)("ffprobe",
  ["-v", "error", "-show_streams", "-show_format", "-of", "json", target],
  { cwd: root, windowsHide: true, timeout: 30000, maxBuffer: 524288 })).stdout);
const [input, mov] = await Promise.all([probe(original), probe(file)]);
assert.equal(mov.format.tags.major_brand, "qt  ");
assert.deepEqual(mov.streams.map(s => s.codec_name), ["hevc", "aac"]);
const reader = await open(file, "r");
let readBytes = 0;
const read = async (at, length) => {
  assert.ok(length > 0 && length <= 4096 && at >= 0 && at + length <= Number(info.size));
  readBytes += length;
  assert.ok(readBytes <= 65536);
  const buf = Buffer.alloc(length);
  assert.equal((await reader.read(buf, 0, length, at)).bytesRead, length);
  return buf;
};
const list = async ({ start, end }, stop) => {
  const children = [];
  for (let offset = start; offset < end;) {
    assert.ok(children.length < 128 && end - offset >= 8);
    const buf = await read(offset, 8);
    const length = buf.readUInt32BE(), type = buf.toString("latin1", 4);
    assert.ok(length >= 8 && offset + length <= end);
    children.push({ type, start: offset + 8, end: offset + length });
    if (type === stop) break;
    offset += length;
  }
  return children;
};
const single = (items, type) => {
  const result = items.filter(s => s.type === type);
  assert.equal(result.length, 1);
  return result[0];
};
try {
  const movie = single(await list({ start: 0, end: Number(info.size) }, "moov"), "moov");
  const tracks = (await list(movie)).filter(b => b.type === "trak");
  assert.equal(tracks.length, 2);
  report.tracks = [];
  for (const [i, track] of tracks.entries()) {
    const fields = await list(single(await list(track), "udta"));
    const name = single(fields, "name");
    const expected = input.streams[i].tags.title;
    assert.ok(expected && Buffer.byteLength(expected) <= 4096);
    const data = await read(name.start, name.end - name.start);
    assert.ok(data.equals(Buffer.from(expected)), "Track name bytes differ");
    assert.ok(mov.streams[i].tags.name === expected, "Track name probe differs");
    const role = single(fields, "kind");
    assert.ok(mov.streams[i].disposition.forced === 1 && input.streams[i].disposition.forced === 1);
    report.tracks.push({ index: i, codec: mov.streams[i].codec_name, probedNameMatches: true,
      namePayloadMatches: true, kindBoxPresent: role.end > role.start, forcedMatches: true });
  }
  report.metadataBytesRead = readBytes;
} finally { await reader.close(); }
const hash = createHash("sha256");
for await (const chunk of createReadStream(file, { highWaterMark: 262144 })) hash.update(chunk);
report.outputSha256 = hash.digest("hex");
await assertOpfsOutputValidationBackingUnchanged({ file, proof: report });
report.originalAfter = await checkedOriginal(original);
assert.deepEqual(report.originalBefore, report.originalAfter);
report.independentlyVerified = true;
report.scriptSha256 = createHash("sha256").update(await readFile(new URL(import.meta.url))).digest("hex");
const destination = "evidence/" + report.startedAt.replaceAll(/[:.]/g, "-") + "-hevc-mov-names.json";
await writeFile(path.join(root, destination), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
console.log(JSON.stringify({ destination, metadataBytesRead: readBytes, tracks: report.tracks }));
