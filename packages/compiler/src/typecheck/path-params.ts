import { type Expr, literalEntries, type TileExpr, writtenProp } from "../ast.ts";
import type { KumikiError } from "./context.ts";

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

const NAVIGATIONS: ReadonlySet<string> = new Set(["navigate", "navigate-replace"]);

/** The path an `emit` of a navigation goes to. */
export function checkNavigationParams(effect: string, input: Expr, errors: KumikiError[]): void {
  if (!NAVIGATIONS.has(effect) || input.kind !== "RecordLit") return;
  const path = fieldValue(input.fields, "path");
  const params = fieldValue(input.fields, "params");
  checkFilled({ goes: `${effect} goes to`, path, params, spec: "routing" }, errors);
}

/** The url a request on an `http.*` capability is sent to. */
export function checkRequestParams(
  effect: string,
  cap: string,
  request: readonly Field[],
  errors: KumikiError[],
): void {
  if (!cap.startsWith("http.")) return;
  const path = fieldValue(request, "url");
  const params = fieldValue(request, "params");
  checkFilled({ goes: `effect "${effect}" requests`, path, params, spec: "http" }, errors);
}

/** The path a `link` leads to. */
export function checkLinkParams(
  link: TileExpr & { kind: "TileCall" },
  errors: KumikiError[],
): void {
  if (link.name !== "link") return;
  const path = writtenProp(link, "to")?.value;
  const params = writtenProp(link, "params")?.value;
  checkFilled({ goes: "link leads to", path, params, spec: "routing" }, errors);
}
