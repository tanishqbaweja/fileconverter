import { MAX_TEXT_COLUMNS, MAX_TEXT_RECORD } from "./delimited-record-parser.ts";
import { isJsonWhitespace } from "./json-reframing.ts";

const whitespace = /[\t\r\n ]+/y;
const stringSpecial = /["\\]/g;
const nestedSpecial = /["{}\[\]\t\r\n ]/g;
const primitive = /[^,}\t\r\n ]+/y;
const MAX_COMPACT_PROBE = 1024;

function skipWhitespace(text: string, at: number): number {
  if (!isJsonWhitespace(text[at])) return at;
  whitespace.lastIndex = at;
  whitespace.exec(text);
  return whitespace.lastIndex;
}

function stringEnd(text: string, at: number): number {
  stringSpecial.lastIndex = at + 1;
  for (let match = stringSpecial.exec(text); match; match = stringSpecial.exec(text)) {
    if (match[0] === '"') return stringSpecial.lastIndex;
    stringSpecial.lastIndex++; // Skip an escaped quote or backslash.
  }
  throw new Error("Unterminated JSON string.");
}

function decodeString(text: string, start: number, end: number): string {
  const raw = text.slice(start + 1, end - 1);
  return raw.includes("\\") ? JSON.parse(text.slice(start, end)) : raw;
}

/** A nested table cell is compact JSON, not a serialization of native numbers. */
function nestedCell(text: string, start: number): { end: number; cell: string } {
  let depth = 1, copyFrom = start, compact = "";
  nestedSpecial.lastIndex = start + 1;
  for (let match = nestedSpecial.exec(text); match; match = nestedSpecial.exec(text)) {
    const token = match[0];
    if (token === '"') {
      nestedSpecial.lastIndex = stringEnd(text, match.index);
    } else if (token === "[" || token === "{") {
      depth++;
    } else if (token === "]" || token === "}") {
      if (--depth === 0) {
        const end = nestedSpecial.lastIndex;
        return { end, cell: compact + text.slice(copyFrom, end) };
      }
    } else {
      compact += text.slice(copyFrom, match.index);
      copyFrom = skipWhitespace(text, match.index);
      nestedSpecial.lastIndex = copyFrom;
    }
  }
  throw new Error("Unterminated nested JSON value.");
}

/** Decode a single bounded object for a fixed-column CSV or TSV row. */
export function projectJsonTableRow(text: string, source: "JSON" | "NDJSON"): Record<string, string> | null {
  if (text.length > MAX_TEXT_RECORD) throw new Error("A JSON record exceeds the 1 MiB safety limit.");
  let at = skipWhitespace(text, 0);
  if (at === text.length && source === "NDJSON") return null;
  // Delegate strict grammar validation to the browser. Never use its rounded
  // numbers or collapsed objects as the source of table cell values.
  const parsed = JSON.parse(text);
  if (text[at] !== "{") {
    throw new Error(source === "NDJSON" ? "Each NDJSON line must contain one JSON object."
      : "Each JSON array element must be an object for delimited output.");
  }
  const row: Record<string, string> = Object.create(null);
  // For small compact rows, byte-for-byte identity with native serialization
  // proves no number, escape, name, or nested member would be lost. Even a
  // single difference (including an equivalent number) takes the lexical path.
  // The short length guard bounds both the probe allocation and recursion.
  if (text.length <= MAX_COMPACT_PROBE && at === 0 && text.endsWith("}") && JSON.stringify(parsed) === text) {
    for (const key of Object.keys(parsed)) {
      const cell = parsed[key];
      row[key] = cell === null ? "" : typeof cell === "object" ? JSON.stringify(cell) : String(cell);
    }
    return row;
  }
  let count = 0;
  at = skipWhitespace(text, at + 1);
  while (text[at] !== "}") {
    if (++count > MAX_TEXT_COLUMNS) {
      throw new Error(`${source === "NDJSON" ? "An" : "A"} ${source} object exceeds the 4,096-field safety limit.`);
    }
    const end = stringEnd(text, at);
    const key = decodeString(text, at, end);
    if (row[key] !== undefined) {
      throw new Error(`A ${source} table row contains a duplicate top-level key; one column cannot represent both values.`);
    }
    at = skipWhitespace(text, skipWhitespace(text, end) + 1); // Colon.
    let cell: string;
    const token = text[at];
    if (token === '"') {
      const end = stringEnd(text, at);
      cell = decodeString(text, at, end);
      at = end;
    } else if (token === "[" || token === "{") {
      const nested = nestedCell(text, at);
      cell = nested.cell;
      at = nested.end;
    } else {
      primitive.lastIndex = at;
      const match = primitive.exec(text)!; // Validated number, true, false, or null.
      cell = token === "n" ? "" : match[0];
      at = primitive.lastIndex;
    }
    row[key] = cell;
    at = skipWhitespace(text, at);
    if (text[at] === ",") at = skipWhitespace(text, at + 1);
  }
  return row;
}
