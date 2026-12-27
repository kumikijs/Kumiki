import type { Program, Token } from "./ast.ts";
import { Parser } from "./parser/definitions.ts";
import { valueNames } from "./symbols.ts";

export { MAX_NESTING_DEPTH, ParseError } from "./parser/token-stream.ts";

/**
 * `Red.show()` is a member of the value `Red` where `Red` is a tag, and a call on the type `Red`
 * where it is one, which is known once every type is read. So a program that calls a member on a
 * tag's name is read a second time.
 */
export function parse(tokens: Token[]): Program {
  const parser = new Parser(tokens);
  const program = parser.parseProgram();
  if (parser.calledNames.size === 0) return program;
  const values = valueNames(program);
  if (![...parser.calledNames].some((name) => values.has(name))) return program;
  return new Parser(tokens, values).parseProgram();
}
