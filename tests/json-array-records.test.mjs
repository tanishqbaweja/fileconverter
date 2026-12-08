import assert from "node:assert/strict";
import test from "node:test";
import { createJsonArrayRecords } from "../workers/json-array-records.ts";
import { MAX_TEXT_RECORD } from "../workers/delimited-record-parser.ts";
import { validatedJsonValueText } from "../workers/json-reframing.ts";

function parse(chunks) {
  const framer = createJsonArrayRecords();
  const values = [];
  for (const chunk of chunks) {
    for (const record of framer.consume(chunk)) values.push(validatedJsonValueText(record, false));
  }
  framer.finish();
  return values;
}

test("array framer preserves exact records and escape state at every split", () => {
  const records = [String.raw`{"x":[1e400, -0, "😀 ] , { \" then \\", {"d":1,"d":2}]}`,
    String.raw`"quote \" then \\ slash and \u0061"`, "null", "true", "-0.12e+3", "[[],\r\n{}]"];
  const source = `\t[\r\n${records.join(" \t,\r\n")} \t]\r\n`;
  const parsed = JSON.parse(source);
  assert.equal(parsed.length, records.length);
  for (let at = 0; at <= source.length; at++) assert.deepEqual(parse([source.slice(0, at), source.slice(at)]), records);
  assert.deepEqual(parse(source.split("")), records);
  assert.deepEqual(parse(["[", "\r\n", "]"]), []);
});

test("framing and strict element validation reject malformed arrays at all splits", () => {
  for (const source of ["", "[", "{}", "[1,]", "[1,,2]", "[,1]", "[[1}", "[}]", "[1]x", "[1\u00a0]", '["bad\nline"]', '["\\', "[0 1]", "[[0,]]", "[1,\u00a0]", "[\uFEFF]", "[[1}]]"]) {
    for (let at = 0; at <= source.length; at++) assert.throws(() => parse([source.slice(0, at), source.slice(at)]), undefined, source);
  }
});

test("bounded carry counts complete and partial values without treating the array brackets as record bytes", () => {
  const exact = '"' + "x".repeat(MAX_TEXT_RECORD - 2) + '"';
  assert.deepEqual(parse(["[", exact.slice(0, 262144), exact.slice(262144), "]"]), [exact]);
  assert.throws(() => parse(["[" + exact, " ", "]"]), /1 MiB safety limit/);
  assert.throws(() => parse(["[" + exact + " ]"]), /1 MiB safety limit/);
});
