import type { Pos, Token } from "./ast.ts";
import { isDigit, isHexDigit, isIdentCont, isIdentStart, opensComment } from "./characters.ts";
import { COMMENT_FORM } from "./mistakes.ts";
import { FILE_MARK } from "./program-files.ts";
import { SourceError } from "./source-error.ts";
import { noteUnclosedStrings, unclosedIn, unclosedStringHint } from "./unclosed-string.ts";

const KEYWORDS = new Set([
  "type",
  "slot",
  "effect",
  "reducer",
  "tile",
  "fn",
  "app",
  "test",
  "nominal",
  "where",
  "when",
  "for",
  "in",
  "let",
  "if",
  "then",
  "else",
  "match",
  "with",
  "on",
  "do",
  "emit",
  "cap",
  "out",
  "policy",
  "retry",
  "true",
  "false",
  "fresh",
  "self",
  "now",
  "null",
]);

// Multi-character operators must be checked before single-character ones, longest first.
const MULTI_CHAR_OPS = ["->>", ":=", "==", "!=", "<=", ">=", "->", "||", "&&"];
const SINGLE_CHAR_OPS = new Set([
  "+",
  "-",
  "*",
  "/",
  "%",
  "<",
  ">",
  "=",
  "|",
  "&",
  "!",
  "(",
  ")",
  "{",
  "}",
  "[",
  "]",
  ",",
  ";",
  ":",
  ".",
  "#",
]);

const MAX_IDENT_LEN = 32;

/** Another comment of the form `//` on the lines right below one. */
const FOREIGN_COMMENT = /\s*\/\//y;

export class LexError extends SourceError {
  constructor(reason: string, pos: Pos) {
    super("Lex", reason, pos);
  }
}

export function lex(source: string): Token[] {
  const tokens: Token[] = [];
  try {
    readTokens(source, tokens);
  } catch (e) {
    noteUnclosedStrings(source, tokens, true);
    throw e instanceof LexError
      ? new LexError(e.reason + unclosedStringHint(tokens, e.pos), e.pos)
      : e;
  }
  noteUnclosedStrings(source, tokens, false);
  return tokens;
}

/**
 * The tokens of a source that `lex` or the parser refuses, with a `bad` one for each piece that is
 * none. What is wrong in a token or in a comment that reads as one all the same is in `errors`.
 */
export function lexAround(source: string): { tokens: Token[]; errors: LexError[] } {
  const tokens: Token[] = [];
  const errors: LexError[] = [];
  const unclosed = new Set(unclosedIn(source).map(startKey));
  readTokens(source, tokens, { errors, unclosed });
  return { tokens, errors };
}

const startKey = (at: { line: number; col: number }): string => `${at.line}:${at.col}`;

/** What is read past instead of refused: the errors so far, and the strings that end on their line. */
type Recovery = { errors: LexError[]; unclosed: ReadonlySet<string> };

/** What is written here for a character another language has. */
function foreignCharacter(
  source: string,
  at: number,
  before: readonly Token[],
): string | undefined {
  const c = source[at];
  if (c === "'") return 'A text is written between `"`';
  if (c === "`") return 'A text is written between `"`, and joined with `+`: `"Hi, " + name`';
  if (c !== "?") return undefined;
  if (source[at + 1] === "?") return "There is no `??`: write `.get-or(…)`";
  if (source[at + 1] === ".") return "There is no `?.`: write `.map(…)`, or a `match`";
  const last = before.at(-1);
  const attached = last?.kind === "ident" && isIdentCont(source[at - 1] ?? "");
  return attached
    ? `A value that may be absent is an \`Option\`, \`Some(x)\` or \`None\`, of the type \`Option(${/^[A-Z]/.test(last.value) ? last.value : "Text"})\``
    : "There is no `? :`: write `if … then … else …`";
}

function readTokens(source: string, tokens: Token[], recovery?: Recovery): void {
  let i = 0;
  let line = 1;
  let col = 1;
  const several = source.startsWith(FILE_MARK);
  /** The file being read, and the line its mark is on. */
  let file: { path: string; markLine: number } | undefined;

  const advance = (n = 1): void => {
    for (let k = 0; k < n; k++) {
      if (source[i] === "\n") {
        line++;
        col = 1;
      } else {
        col++;
      }
      i++;
    }
  };

  const pos = (): Pos =>
    file === undefined
      ? { line, col }
      : { line, col, file: { path: file.path, line: line - file.markLine } };

  /** Refuses what is at `at`, which the rest of its token does not depend on. */
  const refuse = (reason: string, at: Pos): void => {
    const error = new LexError(reason, at);
    if (recovery === undefined) throw error;
    recovery.errors.push(error);
  };

  /** Refuses the text from `start` to here as no token. */
  const refuseToken = (reason: string, start: number, at: Pos): void => {
    const error = new LexError(reason, at);
    if (recovery === undefined) throw error;
    tokens.push({ kind: "bad", value: source.slice(start, i), error, pos: at });
  };

  /** Skips the comment of another language that starts here, and those on the lines right below. */
  const skipForeignComment = (): void => {
    const block = source[i + 1] === "*";
    const end = source.indexOf(block ? "*/" : "\n", i);
    advance((end === -1 ? source.length : end + (block ? 2 : 0)) - i);
    FOREIGN_COMMENT.lastIndex = i;
    if (block || !FOREIGN_COMMENT.test(source)) return;
    advance(FOREIGN_COMMENT.lastIndex - 2 - i);
    skipForeignComment();
  };

  const readIdentBody = (): string => {
    let raw = "";
    while (i < source.length && isIdentCont(source[i] as string)) {
      if (source[i] === "-" && !isIdentCont(source[i + 1] ?? "")) break;
      raw += source[i];
      advance();
    }
    return raw;
  };

  while (i < source.length) {
    const c = source[i] as string;

    // Each file ends in an `eof` of its own, so no definition runs on into the next one.
    if (several && c === "\n" && source[i + 1] === FILE_MARK) {
      tokens.push({ kind: "eof", pos: pos() });
      advance();
      continue;
    }
    if (several && c === FILE_MARK) {
      const end = source.indexOf("\n", i);
      if (end === -1) {
        const [start, at] = [i, pos()];
        advance();
        refuseToken(`Unexpected character "${c}"`, start, at);
        continue;
      }
      const path = source.slice(i + 1, end);
      file = path === "" ? undefined : { path, markLine: line };
      advance(end + 1 - i);
      continue;
    }

    if (c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\uFEFF") {
      advance();
      continue;
    }

    if (c === "#") {
      if (!opensComment(source, i)) {
        tokens.push({ kind: "op", value: "#", pos: pos() });
        advance();
        continue;
      }
      while (i < source.length && source[i] !== "\n") advance();
      continue;
    }

    const startPos = pos();

    if (c === "/" && (source[i + 1] === "/" || source[i + 1] === "*")) {
      refuse(COMMENT_FORM, startPos);
      skipForeignComment();
      continue;
    }

    if (c === '"') {
      const start = { i, line, col };
      const unclosed = (): void => {
        ({ i, line, col } = start);
        while (i < source.length && source[i] !== "\n" && source[i] !== "\r") advance();
        refuseToken("Unterminated string", start.i, startPos);
      };
      if (recovery?.unclosed.has(startKey(startPos))) {
        unclosed();
        continue;
      }
      let value = "";
      advance(); // skip opening quote
      while (i < source.length && source[i] !== '"') {
        const ch = source[i] as string;
        if (several && ch === FILE_MARK) break;
        if (ch === "\\") {
          advance();
          const esc = source[i] as string | undefined;
          if (esc === undefined) break;
          if (esc === "n") value += "\n";
          else if (esc === "t") value += "\t";
          else if (esc === "r") value += "\r";
          else if (esc === '"') value += '"';
          else if (esc === "\\") value += "\\";
          else if (esc === "u") {
            const escPos = pos();
            advance();
            if (source[i] !== "{") {
              refuse("\\u must be written \\u{hex}", escPos);
              continue;
            }
            advance();
            let hex = "";
            while (i < source.length && isHexDigit(source[i] as string)) {
              hex += source[i];
              advance();
            }
            if (hex.length === 0 || source[i] !== "}") {
              refuse(`\\u{${hex}…} is not a hex escape`, escPos);
              continue;
            }
            const code = Number.parseInt(hex, 16);
            if (code > 0x10ffff) refuse(`\\u{${hex}} is past the last code point`, escPos);
            else if (code >= 0xd800 && code <= 0xdfff) {
              refuse(`\\u{${hex}} is half of a surrogate pair`, escPos);
            } else value += String.fromCodePoint(code);
          } else refuse(`Unknown escape \\${esc}`, pos());
          advance();
        } else {
          value += ch;
          advance();
        }
      }
      if (source[i] !== '"') {
        unclosed();
        continue;
      }
      advance(); // closing quote
      tokens.push({ kind: "str", value, pos: startPos });
      continue;
    }

    // Unary minus is the parser's: here a number never carries a sign.
    if (isDigit(c)) {
      let raw = "";
      while (i < source.length && isDigit(source[i] as string)) {
        raw += source[i];
        advance();
      }
      if (source[i] === "." && isDigit(source[i + 1] as string)) {
        raw += ".";
        advance();
        while (i < source.length && isDigit(source[i] as string)) {
          raw += source[i];
          advance();
        }
      }
      tokens.push({ kind: "num", value: Number(raw), raw, pos: startPos });
      continue;
    }

    if (c === "@") {
      tokens.push({ kind: "op", value: "@", pos: startPos });
      advance();
      continue;
    }

    if (c === "$") {
      const start = i;
      advance();
      const raw = `$${readIdentBody()}`;
      if (raw.length === 1) {
        refuseToken(`Bare "$" is not a token`, start, startPos);
        continue;
      }
      tokens.push({ kind: "ident", value: raw, pos: startPos });
      continue;
    }

    if (isIdentStart(c)) {
      const raw = readIdentBody();
      if (raw.length > MAX_IDENT_LEN) {
        refuse(`Identifier too long (max ${MAX_IDENT_LEN}): "${raw}"`, startPos);
      }
      if (KEYWORDS.has(raw)) {
        tokens.push({ kind: "kw", value: raw, pos: startPos });
      } else {
        tokens.push({ kind: "ident", value: raw, pos: startPos });
      }
      continue;
    }

    let matched: string | undefined;
    for (const op of MULTI_CHAR_OPS) {
      if (source.startsWith(op, i)) {
        matched = op;
        break;
      }
    }
    if (matched !== undefined) {
      tokens.push({ kind: "op", value: matched, pos: startPos });
      advance(matched.length);
      continue;
    }

    if (SINGLE_CHAR_OPS.has(c)) {
      tokens.push({ kind: "op", value: c, pos: startPos });
      advance();
      continue;
    }

    const reason = foreignCharacter(source, i, tokens) ?? `Unexpected character "${c}"`;
    const start = i;
    advance(String.fromCodePoint(source.codePointAt(i)!).length);
    refuseToken(reason, start, startPos);
  }

  tokens.push({ kind: "eof", pos: pos() });
}
