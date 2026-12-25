import type { AppDef, TileDef } from "../ast.ts";
import { lex } from "../lexer.ts";
import { parse } from "../parser.ts";
import { matchesEveryPathOf } from "../route-rank.ts";
import { type GenCtx, makeEvalCtx } from "./context.ts";
import { tileExprJs } from "./emit-tile.ts";

const HEADING = `heading("Not found")`;
const HOME = `link(to="/", text="Home")`;

/**
 * The `/404` entry of an app that declares none. It carries no tile's name, so a program's own
 * `NotFound`, and a reducer on it, have nothing to do with it. An app with nothing at `/` gets no
 * link there, which would lead back to this page.
 */
export function builtInNotFoundJs(routes: AppDef["routes"], gen: GenCtx): string {
  const hasHome = routes.some((r) => matchesEveryPathOf(r.path, "/"));
  const parts = hasHome ? [HEADING, HOME] : [HEADING];
  const [page] = parse(lex(`tile NotFound = page(${parts.join(", ")})`)).defs as [TileDef];
  return `{ pattern: "/404", tile: () => ${tileExprJs(page.body, gen, makeEvalCtx(gen, []))} }`;
}
