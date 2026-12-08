import assert from "node:assert/strict";
import test from "node:test";
import { createDelimitedRecordParser, MAX_TEXT_COLUMNS, MAX_TEXT_RECORD } from "../workers/delimited-record-parser.ts";

function parse(delimiter, chunks) {
  const parser = createDelimitedRecordParser(delimiter);
  const result = chunks.flatMap(chunk => [...parser.consume(chunk)]);
  const final = parser.finish();
  if (final) result.push(final);
  return result;
}

test("CSV and TSV preserve escaped quotes, unicode, CRLF and multiline fields at every split", () => {
  for (const separator of [",", "\t"]) {
    const text = `header${separator}next\r\n"one${separator}two\r\nα 😀"${separator}"a""b"\r${separator}tail\n""${separator}`;
    const rows = [["header", "next"], [`one${separator}two\r\nα 😀`, 'a"b'], ["", "tail"], ["", ""]];
    for (let index = 0; index <= text.length; index++) {
      assert.deepEqual(parse(separator, [text.slice(0, index), text.slice(index)]), rows);
    }
    assert.deepEqual(parse(separator, [...text]), rows);
  }
});

test("EOF retains a quoted empty field but does not invent a record after CRLF", () => {
  assert.deepEqual(parse(",", ['"', '"']), [[""]]);
  assert.deepEqual(parse(",", ['""\r', "\n"]), [[""]]);
  assert.deepEqual(parse(",", ["", ""]), []);
  assert.deepEqual(parse(",", [","]), [["", ""]]);
});

test("malformed quoting still fails at split boundaries", () => {
  for (const [chunks, message] of [[['"opened', "\r\n"], /not closed/], [["unquo", 'ted"'], /begins inside/],
    [['"closed"', "x"], /follows a closing quote/]]) {
    assert.throws(() => parse(",", chunks), message);
  }
});

test("column and aggregate character ceilings remain exact across spans and escaped quotes", () => {
  const atColumns = ",".repeat(MAX_TEXT_COLUMNS - 1);
  assert.equal(parse(",", [atColumns, "\n"])[0].length, MAX_TEXT_COLUMNS);
  assert.throws(() => parse(",", [atColumns, ","]), /4,096-column safety limit/);
  const half = "a".repeat(MAX_TEXT_RECORD / 2);
  assert.deepEqual(parse(",", [half, ",", half, "\r\n"])[0].map(part => part.length), [half.length, half.length]);
  assert.throws(() => parse(",", [half, ",", half, "x"]), /1 MiB safety limit/);
  const escaped = '""'.repeat(MAX_TEXT_RECORD);
  assert.throws(() => parse(",", ['"', escaped, '""', '"']), /1 MiB safety limit/);
});
