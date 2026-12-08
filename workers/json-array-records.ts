import { MAX_TEXT_RECORD } from "./delimited-record-parser.ts";
import { isJsonWhitespace } from "./json-reframing.ts";

/** Frame one array element at a time; the consumer validates each element's grammar. */
export function createJsonArrayRecords() {
  const whitespace = /[ \t\r\n]+/y;
  const inStringToken = /["\\]/g;
  const outsideToken = /["{},\[\]]/g;
  let started = false, ended = false, active = false, afterComma = false;
  let quoted = false, escaped = false, depth = 0, carry = "";

  function checkSize(size: number) {
    if (size > MAX_TEXT_RECORD) throw new Error("A JSON array element exceeds the 1 MiB safety limit.");
  }

  function* consume(text: string): Generator<string> {
    let at = 0, begin = 0;
    while (at < text.length) {
      if (!active) {
        if (isJsonWhitespace(text[at])) {
          whitespace.lastIndex = at;
          whitespace.exec(text);
          at = whitespace.lastIndex;
          if (at === text.length) break;
        }
        const token = text[at];
        if (!started) {
          if (token !== "[") throw new Error("JSON input must contain one top-level array.");
          started = true;
          at++;
          continue;
        }
        if (ended) throw new Error("Unexpected data follows the JSON array.");
        if (token === "]") {
          if (afterComma) throw new Error("JSON array cannot end with a trailing comma.");
          ended = true;
          at++;
          continue;
        }
        if (token === ",") throw new Error("JSON array contains an empty element.");
        active = true;
        afterComma = false;
        begin = at;
      }

      if (quoted) {
        if (escaped) {
          escaped = false;
          if (++at === text.length) break;
        }
        inStringToken.lastIndex = at;
        const match = inStringToken.exec(text);
        if (!match) break;
        at = match.index + 1;
        if (match[0] === "\\") {
          if (at === text.length) escaped = true;
          else at++;
        } else quoted = false;
        continue;
      }

      outsideToken.lastIndex = at;
      const match = outsideToken.exec(text);
      if (!match) break;
      at = match.index + 1;
      const token = match[0];
      if (depth === 0 && (token === "," || token === "]")) {
        checkSize(carry.length + match.index - begin);
        const record = carry + text.slice(begin, match.index);
        carry = "";
        active = false;
        afterComma = token === ",";
        ended = token === "]";
        yield record;
      } else if (token === '"') quoted = true;
      else if (token === "{" || token === "[") depth++;
      else if (token === "]" || token === "}") {
        if (--depth < 0) throw new Error("JSON array contains unbalanced object syntax.");
      }
    }
    if (active) {
      checkSize(carry.length + text.length - begin);
      carry += text.slice(begin);
    }
  }

  function finish() {
    if (!ended || active || quoted || depth !== 0) throw new Error("JSON array is incomplete or malformed.");
  }

  return { consume, finish };
}
