import assert from "node:assert/strict";
import test from "node:test";
import { inspectOggCommentDeclarations, MAX_OGG_COMMENT_READ_BYTES } from "../lib/ogg-comment-inspection.ts";

const serial = 0x11223344;
const begin = { end: 0, serial, sequence: 0, flags: 2, isolatedIdentification: true };
const le32 = value => { const bytes = Buffer.alloc(4); bytes.writeUInt32LE(value); return bytes; };
const field = bytes => Buffer.concat([le32(bytes.length), Buffer.from(bytes)]);
const opusTags = (comments, vendor = Buffer.alloc(0)) => Buffer.concat([
  Buffer.from("OpusTags"), field(vendor), le32(comments.length), ...comments.map(field),
]);
function pages(packet, { lacesPerPage = 255, nextPageIsWrong = false } = {}) {
  const laces = Array(Math.floor(packet.length / 255)).fill(255).concat(packet.length % 255);
  let offset = 0;
  const output = [];
  for (let start = 0; start < laces.length; start += lacesPerPage) {
    const segments = laces.slice(start, start + lacesPerPage);
    const sequence = output.length + 1;
    const header = Buffer.alloc(27);
    header.write("OggS");
    header[5] = sequence === 1 ? 0 : 1;
    header.writeUInt32LE(sequence > 1 && nextPageIsWrong ? serial + 1 : serial, 14);
    header.writeUInt32LE(sequence, 18);
    header[26] = segments.length;
    const count = segments.reduce((sum, value) => sum + value, 0);
    output.push(Buffer.concat([header, Buffer.from(segments), packet.subarray(offset, offset + count)]));
    offset += count;
  }
  return output;
}
function tracked(pages) {
  const blob = new Blob(pages), reads = [];
  return { size: blob.size, reads, slice(start, end) { reads.push([start, end]); return blob.slice(start, end); } };
}

test("one 90,000-byte cover tag and subsequent title are recognized without reading the picture value", async () => {
  const picture = Buffer.concat([Buffer.from("metadata_block_picture="), Buffer.alloc(90_000, 65)]);
  const data = opusTags([picture, Buffer.from("tItLe=undisclosed title")]);
  const extents = pages(data);
  const source = tracked(extents);
  const r = await inspectOggCommentDeclarations(source, "Opus", begin);
  assert.deepEqual({ text: r.text, artwork: r.artwork, note: r.note }, { text: true, artwork: true, note: null });
  assert.equal(r.commentEndPage, source.size);
  assert.equal(extents.length, 2);
  assert.ok(r.inspectedBytes < 600);
  const body1 = 27 + extents[0][26], body2 = extents[0].length + 27 + extents[1][26];
  const logicalValueStart = 16 + 4 + 23, valueEnd = logicalValueStart + 90_000;
  assert.ok(source.reads.every(([start, end]) => end <= body1 + logicalValueStart ||
    start >= extents[0].length && end <= body2 || start >= body2 + valueEnd - 255 * 255));
});

test("a size word crossing a continuation is reconstructed; wrong serial, bad length, framing and caps fail closed", async () => {
  const valid = opusTags([Buffer.from("TITLE=x")], Buffer.alloc(237, 86));
  const split = pages(valid, { lacesPerPage: 1 });
  const source = tracked(split);
  assert.equal((await inspectOggCommentDeclarations(source, "Opus", begin)).text, true);
  assert.ok(source.reads.some(([start, end]) => start === 28 + 253 && end === 28 + 255));
  const wrongLength = Buffer.concat([Buffer.from("OpusTags"), le32(0), le32(2), field("TITLE=x"), le32(0xffff_ffff)]);
  const tooManyFields = opusTags(Array.from({ length: 65 }, () => Buffer.from("TITLE=x")));
  const tooManyPages = opusTags([Buffer.alloc(255 * 9, 0x61)]);
  const vorbis = Buffer.concat([Buffer.from("\x03vorbis"), le32(0), le32(1), field("TITLE=x"), Buffer.from([0])]);
  for (const [codec, input, note] of [
    ["Opus", pages(valid, { lacesPerPage: 1, nextPageIsWrong: true }), /packet framing/],
    ["Opus", pages(wrongLength), /packet framing/],
    ["Opus", pages(tooManyFields), /64 fields/],
    ["Opus", pages(tooManyPages, { lacesPerPage: 1 }), /eight pages/],
    ["Vorbis", pages(vorbis), /packet framing/],
  ]) {
    const inspected = await inspectOggCommentDeclarations(tracked(input), codec, begin);
    assert.match(inspected.note, note);
    assert.equal(inspected.text || inspected.artwork, false);
    assert.ok(inspected.inspectedBytes <= MAX_OGG_COMMENT_READ_BYTES);
  }
});
