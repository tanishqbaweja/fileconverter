const MAX_COMMENT_PAGES = 8;
const MAX_COMMENT_FIELDS = 64;
const MAX_FIELD_PREFIX_BYTES = 23; // METADATA_BLOCK_PICTURE=
export const MAX_OGG_COMMENT_READ_BYTES = MAX_COMMENT_PAGES * (27 + 255) + 8 + 8 +
  MAX_COMMENT_FIELDS * (4 + MAX_FIELD_PREFIX_BYTES) + 1;

const commonText = new Set([
  "TITLE", "ARTIST", "ALBUM", "ALBUMARTIST", "ALBUM_ARTIST", "TRACKNUMBER", "DISCNUMBER",
  "DATE", "GENRE", "DESCRIPTION", "COMMENT", "COPYRIGHT", "COMPOSER", "PERFORMER",
]);
type Extent = { offset: number; length: number };

// The comment packet can cross pages. Keep only its bounded physical extents;
// skip vendor and field values by logical offset instead of reading the packet.
export async function inspectOggCommentDeclarations(file: Blob, codec: "Opus" | "Vorbis", first: {
  end: number; serial: number; sequence: number; flags: number; isolatedIdentification: boolean;
}) {
  let inspectedBytes = 0, commentEndPage: number | null = null;
  const result = (note: string | null, text = false, artwork = false) =>
    ({ note, text, artwork, inspectedBytes, commentEndPage });
  const malformed = () => result("Ogg comment declarations were not classified: invalid or unsupported packet framing.");
  const read = async (offset: number, length: number) => {
    const data = new Uint8Array(await file.slice(offset, offset + length).arrayBuffer());
    inspectedBytes += data.byteLength;
    return data;
  };
  if (!first.isolatedIdentification || first.flags !== 2) return malformed();
  const extents: Extent[] = [];
  let pageOffset = first.end, packetBytes = 0;
  for (let index = 0; index < MAX_COMMENT_PAGES; index++) {
    if (pageOffset + 27 > file.size) return malformed();
    const header = await read(pageOffset, 27);
    if (header.length !== 27) return malformed();
    const view = new DataView(header.buffer), flags = header[5], count = header[26];
    if (header[0] !== 79 || header[1] !== 103 || header[2] !== 103 || header[3] !== 83 || header[4] !== 0 ||
      (flags & ~5) !== 0 || (flags & 1) !== (index === 0 ? 0 : 1) || count === 0 ||
      view.getUint32(14, true) !== first.serial || view.getUint32(18, true) !== ((first.sequence + index + 1) >>> 0) ||
      pageOffset + 27 + count > file.size) return malformed();
    const segments = await read(pageOffset + 27, count);
    if (segments.length !== count) return malformed();
    const dataOffset = pageOffset + 27 + count;
    let fullPageLength = 0, commentLength = 0, endSegment = -1;
    for (const [segmentIndex, segment] of segments.entries()) {
      fullPageLength += segment;
      if (endSegment === -1) {
        commentLength += segment;
        if (segment < 255) endSegment = segmentIndex;
      }
    }
    pageOffset = dataOffset + fullPageLength;
    if (pageOffset > file.size || (codec === "Opus" && endSegment !== -1 && endSegment !== count - 1)) return malformed();
    if (commentLength > 0) extents.push({ offset: dataOffset, length: commentLength });
    packetBytes += commentLength;
    if (endSegment !== -1) { commentEndPage = pageOffset; break; }
    if (flags & 4) return malformed();
  }
  if (commentEndPage === null) return result("Ogg comment inspection stopped after eight pages; additional metadata may be present.");

  async function readPacket(offset: number, length: number) {
    if (offset < 0 || offset + length > packetBytes) return null;
    const bytes = new Uint8Array(length);
    let done = 0;
    for (const extent of extents) {
      if (offset >= extent.length) { offset -= extent.length; continue; }
      const size = Math.min(length - done, extent.length - offset);
      const chunk = await read(extent.offset + offset, size);
      if (chunk.byteLength !== size) return null;
      bytes.set(chunk, done);
      done += size;
      if (done === length) return bytes;
      offset = 0;
    }
    return null;
  }
  const signature = codec === "Opus" ? "OpusTags" : "\x03vorbis";
  const prefix = await readPacket(0, signature.length + 4);
  if (!prefix || String.fromCharCode(...prefix.subarray(0, signature.length)) !== signature) {
    // Do not restrict the duration scan based on the end of a different packet.
    commentEndPage = null;
    return malformed();
  }
  const vendorLength = new DataView(prefix.buffer).getUint32(signature.length, true);
  let position = prefix.length + vendorLength;
  const fieldCountBytes = await readPacket(position, 4);
  if (!fieldCountBytes) return malformed();
  const fieldCount = new DataView(fieldCountBytes.buffer).getUint32(0, true);
  position += 4;
  if (fieldCount > (packetBytes - position) / 4) return malformed();
  if (fieldCount > MAX_COMMENT_FIELDS) return result("Ogg comment inspection is limited to 64 fields; declarations were not classified.");
  let text = false, artwork = false;
  for (let index = 0; index < fieldCount; index++) {
    const size = await readPacket(position, 4);
    if (!size) return malformed();
    position += 4;
    const length = new DataView(size.buffer).getUint32(0, true);
    if (length > packetBytes - position) return malformed();
    if (length > 2) {
      const field = await readPacket(position, Math.min(length, MAX_FIELD_PREFIX_BYTES));
      if (!field) return malformed();
      const divider = field.indexOf(61);
      if (divider > 0 && divider + 1 < length && field.subarray(0, divider).every(byte => byte >= 32 && byte <= 125)) {
        const name = String.fromCharCode(...field.subarray(0, divider)).toUpperCase();
        text ||= commonText.has(name);
        artwork ||= name === "METADATA_BLOCK_PICTURE";
      }
    }
    position += length;
  }
  if (codec === "Vorbis") {
    const framing = await readPacket(position, 1);
    if (!framing || !(framing[0] & 1)) return malformed();
  }
  return result(null, text, artwork);
}
