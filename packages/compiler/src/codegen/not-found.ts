import type { TileDef } from "../ast.ts";
import { lex } from "../lexer.ts";
import { parse } from "../parser.ts";
import { type GenCtx, makeEvalCtx } from "./context.ts";
import { tileExprJs } from "./emit-tile.ts";

const PAGE = `tile NotFound = page(heading("Not found"), link(to="/", text="Home"))`;

/**
 * The `/404` entry of an app that declares none. It carries no tile's name, so a program's own
 * `NotFound`, and a reducer on it, have nothing to do with it.
 */
export function builtInNotFoundJs(gen: GenCtx): string {
  const [page] = parse(lex(PAGE)).defs as [TileDef];
  return `{ pattern: "/404", tile: () => ${tileExprJs(page.body, gen, makeEvalCtx(gen, []))} }`;
}
