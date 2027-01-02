import type { Program, Token } from "./ast.ts";
import { mistakeAt } from "./mistakes.ts";
import { Parser } from "./parser/definitions.ts";
import { ParseError } from "./parser/token-stream.ts";
import { valueNames } from "./symbols.ts";
import { unclosedStringHint } from "./unclosed-string.ts";

export { MAX_NESTING_DEPTH } from "./parser/token-stream.ts";
export { ParseError };

export function parse(tokens: Token[]): Program {
  try {
    return readProgram(tokens);
  } catch (e) {
    throw e instanceof ParseError ? described(e, tokens) : e;
  }
}

/**
 * `e` with the mistake behind it named. A string that lacks its quote makes words of other strings,
 * so where one may, nothing is read into the tokens.
 */
export function described(e: ParseError, tokens: readonly Token[]): ParseError {
  const hint = unclosedStringHint(tokens, e.pos);
  if (hint !== "") return new ParseError(e.reason + hint, e.pos);
  const mistake = mistakeAt(tokens, e.pos, e.expected);
  return mistake === undefined ? e : new ParseError(mistake.said, mistake.pos);
}

/**
 * `Red.show()` is a member of the value `Red` where `Red` is a tag, and a call on the type `Red`
 * where it is one, which is known once every type is read. So a program that calls a member on a
 * tag's name is read a second time.
 */
function readProgram(tokens: Token[]): Program {
  const parser = new Parser(tokens);
  const program = parser.parseProgram();
  if (parser.calledNames.size === 0) return program;
  const values = valueNames(program);
  if (![...parser.calledNames].some((name) => values.has(name))) return program;
  return new Parser(tokens, values).parseProgram();
}
