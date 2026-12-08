import assert from "node:assert/strict";
import test from "node:test";
import { isJsonWhitespace, validatedJsonValueText } from "../workers/json-reframing.ts";

test("JSON reframing retains numeric lexemes, member order, duplicate keys and escapes", () => {
  const literal = String.raw`{"int":9007199254740993,"power":1e400,"neg0":-0,"decimal":0.123456789123456789,"dup":1,"dup":2,"10":null,"2":false,"text":"a\nb \uD800"}`;
  assert.equal(validatedJsonValueText(`\t${literal}  `, false), literal);
  assert.equal(validatedJsonValueText(literal, true), literal);
  assert.notEqual(JSON.stringify(JSON.parse(literal)), literal);
});

test("a pretty value is made one line without touching escape spelling or interior spaces", () => {
  const text = '[\r\n { "str": "tw o\\n\\r", "n": -0.25e+7 },\n [1, 2]\r\n]';
  assert.equal(validatedJsonValueText(text, true), '[ { "str": "tw o\\n\\r", "n": -0.25e+7 }, [1, 2]]');
  assert.deepEqual(JSON.parse(validatedJsonValueText(text, true)), JSON.parse(text));
  assert.equal(validatedJsonValueText("\u0020\t\r\n", false), null);
  assert.equal(validatedJsonValueText("null", false), "null");
});

test("validation precedes framing; raw string line breaks, split numbers, and non-JSON whitespace fail", () => {
  for (const text of ['"bad\nline"', "1\n2", "\u00a01", "\u00a0", '{"a":01}', '{"a":NaN}', "[1,]", "true false"]) {
    assert.throws(() => validatedJsonValueText(text, true), SyntaxError);
  }
  assert.equal(isJsonWhitespace("\n"), true);
  assert.equal(isJsonWhitespace("\ufeff"), false);
  assert.equal(isJsonWhitespace("\u2028"), false);
});
