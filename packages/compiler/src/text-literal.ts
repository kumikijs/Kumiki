const SHORT_ESCAPES: Record<string, string> = {
  '"': '\\"',
  "\\": "\\\\",
  "\n": "\\n",
  "\t": "\\t",
  "\r": "\\r",
};

/** A C0 or C1 control, or delete: a character a message would show as nothing. */
const isControl = (code: number): boolean => code < 0x20 || (code >= 0x7f && code <= 0x9f);

/**
 * `text` as a Kumiki text literal, for a message to quote: the lexer reads it back to `text`, so
 * it can be pasted into a program. A control character is written as an escape, so it shows.
 */
export function textLiteral(text: string): string {
  let out = "";
  for (const c of text) {
    const code = c.codePointAt(0) ?? 0;
    out += SHORT_ESCAPES[c] ?? (isControl(code) ? `\\u{${code.toString(16)}}` : c);
  }
  return `"${out}"`;
}
