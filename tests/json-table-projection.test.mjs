import assert from "node:assert/strict";
import test from "node:test";
import { MAX_TEXT_COLUMNS, MAX_TEXT_RECORD } from "../workers/delimited-record-parser.ts";
import { projectJsonTableRow } from "../workers/json-table-projection.ts";

test("JSON table cells retain exact numeric lexemes, including nested duplicates", () => {
  const source = String.raw` { "large":9007199254740993, "e":1e400, "zero":-0, "dec":1.2300e-45, "nested": {"dup" : 1e400, "dup": -0, "a": [ 0.1234567890123456789, "x y\u0061 \" ] \\" ]}, "str":"line\n世界", "bool":false, "nil":null } `;
  assert.deepEqual({ ...projectJsonTableRow(source, "JSON") }, {
    large: "9007199254740993", e: "1e400", zero: "-0", dec: "1.2300e-45",
    nested: String.raw`{"dup":1e400,"dup":-0,"a":[0.1234567890123456789,"x y\u0061 \" ] \\"]}`,
    str: "line\n世界", bool: "false", nil: "",
  });
});

test("columns stay ordered and lookups never fall through to prototype members", () => {
  const first = projectJsonTableRow('{"name":"a","10":10,"2":2,"__proto__":null,"constructor":true,"toString":"own"}', "NDJSON");
  const next = projectJsonTableRow('{"name":"b"}', "NDJSON");
  assert.deepEqual(Object.keys(first), ["2", "10", "name", "__proto__", "constructor", "toString"]);
  assert.equal(first.__proto__, "");
  for (const key of ["__proto__", "constructor", "toString"]) assert.equal(next[key], undefined);
});

test("compact native identity is not assumed for equivalent numbers, escaped names or nested values", () => {
  const native = '{"n":0.125,"obj":{"n":[1,true,null,"a"]},"__proto__":"literal"}';
  const unusual = String.raw`{"\u006e":0.12500,"obj":{"n":[1e0,true,null,"\u0061"]},"__proto__":"literal"}`;
  assert.deepEqual({ ...projectJsonTableRow(native, "NDJSON") }, { n: "0.125", obj: '{"n":[1,true,null,"a"]}', ["__proto__"]: "literal" });
  assert.deepEqual({ ...projectJsonTableRow(unusual, "NDJSON") }, { n: "0.12500", obj: String.raw`{"n":[1e0,true,null,"\u0061"]}`, ["__proto__"]: "literal" });
});

test("duplicate decoded column names, invalid syntax and non-object rows fail closed", () => {
  for (const source of ["JSON", "NDJSON"]) {
    for (const record of [String.raw`{"a":null,"\u0061":1}`, '{"__proto__":0,"__proto__":1}']) {
      assert.throws(() => projectJsonTableRow(record, source), /duplicate top-level key/);
    }
    for (const record of ['{"n":01}', '{"n":NaN}', '{"n":1,}', '\u00a0', '{"nested":[1,]}']) {
      assert.throws(() => projectJsonTableRow(record, source), SyntaxError);
    }
    for (const record of ["1", "null", "[]", "true"]) assert.throws(() => projectJsonTableRow(record, source), /object/);
  }
  assert.equal(projectJsonTableRow(" \r\n\t", "NDJSON"), null);
  assert.deepEqual(Object.keys(projectJsonTableRow("{\n}", "JSON")), []);
});

test("exact field and record ceilings, and nested parsing without call-stack growth", () => {
  const fields = Array.from({ length: MAX_TEXT_COLUMNS }, (_, index) => `"k${index}":-0`);
  assert.equal(Object.keys(projectJsonTableRow(`{${fields}}`, "JSON")).length, MAX_TEXT_COLUMNS);
  assert.throws(() => projectJsonTableRow(`{${fields},"more":2}`, "JSON"), /4,096-field/);
  const record = '{"x":"' + "q".repeat(MAX_TEXT_RECORD - 8) + '"}';
  assert.equal(projectJsonTableRow(record, "JSON").x.length, MAX_TEXT_RECORD - 8);
  assert.throws(() => projectJsonTableRow(record + " ", "JSON"), /1 MiB/);
  const nested = "[".repeat(16000) + " -0 " + "]".repeat(16000);
  assert.equal(projectJsonTableRow(`{"n":${nested}}`, "JSON").n, nested.replaceAll(" ", ""));
});
