const onlyJsonWhitespace = /^[\t\r\n ]*$/u;

export function isJsonWhitespace(char: string): boolean {
  return char === " " || char === "\t" || char === "\r" || char === "\n";
}

/** Validate a bounded value without serializing the lossy JavaScript result. */
export function validatedJsonValueText(text: string, singleLine: boolean): string | null {
  if (text.length === 0 || (isJsonWhitespace(text[0]) && onlyJsonWhitespace.test(text))) return null;
  JSON.parse(text);
  // Parse first: native validation rejects raw CR/LF inside JSON strings, so
  // removing these characters after validation affects only outer whitespace.
  const trimmed = text.trim();
  return singleLine ? trimmed.replace(/[\r\n]/gu, "") : trimmed;
}
