import { type Expr, literalEntries } from "../ast.ts";
import type { KumikiError } from "./context.ts";

const NAVIGATIONS: ReadonlySet<string> = new Set(["navigate", "navigate-replace"]);

/**
 * Warns (W0223) on each `{name}` of a literal path that the literal `params` beside it leaves
 * unfilled: the app navigates to the path with the braces in it. A computed path or `params` is
 * known only when the reducer runs.
 */
export function checkPathParams(effect: string, input: Expr, errors: KumikiError[]): void {
  if (!NAVIGATIONS.has(effect) || input.kind !== "RecordLit") return;
  const path = input.fields.find((f) => f.name === "path")?.value;
  const params = input.fields.find((f) => f.name === "params")?.value;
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
      message: `${effect} goes to "${path.value}" with "{${name}}" left in it: params has no "${name}" (see docs/spec/routing.md)`,
      pos: path.pos,
    });
  }
}
