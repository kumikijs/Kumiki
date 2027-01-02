import { type Expr, literalEntries, type TileExpr, writtenProp } from "../ast.ts";
import { BUILTIN_EFFECTS } from "../capabilities.ts";
import type { KumikiError, SymbolTable } from "./context.ts";
import { checkRouteTarget } from "./route-targets.ts";

/** A target a program writes, and the `params` beside it. */
type Target = {
  /** What goes to it, as the message begins. */
  readonly goes: string;
  readonly path: Expr | undefined;
  readonly params: Expr | undefined;
  readonly spec: "routing" | "http";
};

/**
 * Warns (W0223) on each `{name}` of a literal target that the literal `params` beside it leaves
 * unfilled: the braces stay in the path. A computed target or `params` is known only when it runs.
 */
function checkFilled({ goes, path, params, spec }: Target, errors: KumikiError[]): void {
  const written = params === undefined ? [] : literalEntries(params);
  if (path?.kind !== "Str" || written === null) return;
  const filled = new Set(written.map((entry) => entry.name));
  const named = new Set([...path.value.matchAll(/\{([^{}]+)\}/g)].map(([, name]) => name ?? ""));
  for (const name of named) {
    if (filled.has(name)) continue;
    errors.push({
      code: "W0223",
      kind: "unfilled-path-param",
      severity: "warning",
      message: `${goes} "${path.value}" with "{${name}}" left in it: params has no "${name}" (see docs/spec/${spec}.md)`,
      pos: path.pos,
    });
  }
}

type Field = { readonly name: string; readonly value: Expr };

const fieldValue = (fields: readonly Field[], name: string): Expr | undefined =>
  fields.find((f) => f.name === name)?.value;

const MOVES: ReadonlySet<string> = new Set(["nav.push", "nav.replace"]);

/** The url a request on an `http.*` capability is sent to, or the path one on `nav.*` goes to. */
export function checkRequestTarget(
  effect: string,
  cap: string,
  request: readonly Field[],
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  const params = fieldValue(request, "params");
  if (cap.startsWith("http.")) {
    const path = fieldValue(request, "url");
    checkFilled({ goes: `effect "${effect}" requests`, path, params, spec: "http" }, errors);
  } else if (MOVES.has(cap)) {
    const path = fieldValue(request, "path");
    const goes = `${BUILTIN_EFFECTS.has(effect) ? effect : `effect "${effect}"`} goes to`;
    checkFilled({ goes, path, params, spec: "routing" }, errors);
    checkRouteTarget(path, fieldValue(request, "external"), sym, errors);
  }
}

/** The path a `link` leads to. */
export function checkLinkTarget(
  link: TileExpr & { kind: "TileCall" },
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  if (link.name !== "link") return;
  const path = writtenProp(link, "to")?.value;
  const params = writtenProp(link, "params")?.value;
  checkFilled({ goes: "link leads to", path, params, spec: "routing" }, errors);
  checkRouteTarget(path, writtenProp(link, "external")?.value, sym, errors);
}
