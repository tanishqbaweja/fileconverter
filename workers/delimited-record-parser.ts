export const MAX_TEXT_RECORD = 1024 * 1024;
export const MAX_TEXT_COLUMNS = 4_096;

/** Incremental RFC-style quoting with one bounded record and no row buffering. */
export function createDelimitedRecordParser(delimiter: "," | "\t") {
  // Sticky matches skip plain text, but never skip across a delimiter, quote,
  // or record boundary. In a quoted field only a quote is structural.
  const plain = delimiter === "," ? /[^,"\r\n]+/y : /[^\t"\r\n]+/y;
  const quoted = /[^"]+/y;
  let fields: string[] = [], field = "", recordCharacters = 0;
  let inQuotes = false, afterQuote = false, skipLf = false, recordStarted = false;

  function append(value: string) {
    recordCharacters += value.length;
    if (recordCharacters > MAX_TEXT_RECORD) throw new Error("A delimited record exceeds the 1 MiB safety limit.");
    field += value;
  }

  function* consume(text: string): Generator<string[]> {
    for (let index = 0; index < text.length;) {
      const char = text[index];
      if (skipLf) {
        skipLf = false;
        if (char === "\n") { index += 1; continue; }
      }
      recordStarted = true;
      if (inQuotes && afterQuote) {
        if (char === '"') {
          append('"');
          afterQuote = false;
          index += 1;
          continue;
        }
        inQuotes = afterQuote = false;
        if (char !== delimiter && char !== "\n" && char !== "\r") {
          throw new Error("Invalid delimited file: unexpected data follows a closing quote.");
        }
      }
      if (inQuotes && char === '"') {
        afterQuote = true;
      } else if (!inQuotes && char === '"') {
        if (field.length) throw new Error("Invalid delimited file: a quote begins inside an unquoted field.");
        inQuotes = true;
      } else if (!inQuotes && char === delimiter) {
        if (fields.length >= MAX_TEXT_COLUMNS - 1) {
          throw new Error(`A delimited record exceeds the ${MAX_TEXT_COLUMNS.toLocaleString("en-US")}-column safety limit.`);
        }
        fields.push(field);
        field = "";
      } else if (!inQuotes && (char === "\r" || char === "\n")) {
        fields.push(field);
        const record = fields;
        fields = [];
        field = "";
        recordCharacters = 0;
        recordStarted = false;
        skipLf = char === "\r";
        yield record;
      } else {
        const scanner = inQuotes ? quoted : plain;
        scanner.lastIndex = index;
        const span = scanner.exec(text)![0];
        append(span);
        index += span.length;
        continue;
      }
      index += 1;
    }
  }

  function finish(): string[] | null {
    if (inQuotes && !afterQuote) throw new Error("Invalid delimited file: a quoted field is not closed.");
    if (!recordStarted) return null;
    fields.push(field);
    const record = fields;
    fields = [];
    field = "";
    recordStarted = false;
    return record;
  }

  return { consume, finish };
}
