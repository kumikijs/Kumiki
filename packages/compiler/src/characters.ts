/** What the lexer takes each character for, where more than the lexer has to agree on it. */

export function isDigit(c: string): boolean {
  return c >= "0" && c <= "9";
}

export function isHexDigit(c: string): boolean {
  return isDigit(c) || (c >= "a" && c <= "f") || (c >= "A" && c <= "F");
}

export function isIdentStart(c: string): boolean {
  return (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_";
}

export function isIdentCont(c: string): boolean {
  return isIdentStart(c) || isDigit(c) || c === "-";
}

/** Whether the `#` at `at` of `text` opens a comment, rather than an id as in `Button#save`. */
export function opensComment(text: string, at: number): boolean {
  const prev = text[at - 1];
  const next = text[at + 1];
  const attaches =
    prev !== undefined &&
    (isIdentCont(prev) || prev === ")" || prev === "]" || prev === "}") &&
    next !== undefined &&
    isIdentStart(next);
  return !attaches;
}
