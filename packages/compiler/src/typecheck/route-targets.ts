import type { Expr, Pos } from "../ast.ts";
import type { RouteMapEntry } from "../redirects.ts";
import { redirectPath, unreached, type WrittenPath } from "../route-reach.ts";
import type { KumikiError, SymbolTable } from "./context.ts";

/** Warns (W0233) of each path `target` may be that no route of the app matches. */
export function checkRouteTarget(
  target: Expr | undefined,
  external: Expr | undefined,
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  // The browser takes an external target, which a server may answer.
  if (target === undefined || (external !== undefined && !isFalse(external))) return;
  for (const { path, pos } of writtenPaths(target)) {
    const shown = JSON.stringify(path.text);
    checkReached(path, path.open ? `a path that begins with ${shown}` : shown, pos, sym, errors);
  }
}

/** Warns (W0233) of each redirect whose target no route of the app matches. */
export function checkRedirectTargets(
  entries: readonly RouteMapEntry[],
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  for (const { path, tile, pathPos } of entries) {
    if (path === "/404" || !tile.startsWith(">>")) continue;
    const target = tile.slice(2);
    // The visitor's URL is the start of a target that begins with what its source binds.
    if (/^[:*]/.test(target)) continue;
    checkReached(redirectPath(target, path), JSON.stringify(target), pathPos, sym, errors);
  }
}

function checkReached(
  path: WrittenPath,
  shown: string,
  pos: Pos,
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  const routes = sym.app?.routes ?? [];
  if (routes.length === 0) return;
  const missed = unreached(
    path,
    routes.map((r) => r.path),
  );
  if (missed === null) return;
  const hint = missed.nearest === null ? "" : `; did you mean "${missed.nearest}"?`;
  errors.push({
    code: "W0233",
    kind: "unmatched-path",
    severity: "warning",
    message: `No route matches ${shown}${hint} (see docs/spec/routing.md)`,
    pos,
  });
}

const isFalse = (e: Expr): boolean => e.kind === "Bool" && !e.value;

/** The paths `e` may be, each as far as it is written, and where. None for one that is computed whole. */
function writtenPaths(e: Expr): { path: WrittenPath; pos: Pos }[] {
  switch (e.kind) {
    case "Str":
      return [{ path: { text: e.value, open: false }, pos: e.pos }];
    case "BinOp":
      return e.op === "+" ? joinedPaths(e.lhs, e.rhs) : [];
    case "Call": {
      const [template] = e.args;
      if (e.callee !== "fmt" || template?.kind !== "Str") return [];
      const text = template.value.replace(/\{\d+\}.*$/s, "");
      return [{ path: { text, open: text !== template.value }, pos: template.pos }];
    }
    case "IfExpr":
      return [...writtenPaths(e.consequent), ...writtenPaths(e.alternate)];
    case "MatchExpr":
      return e.arms.flatMap((arm) => writtenPaths(arm.body));
    case "LetIn":
      return writtenPaths(e.body);
    default:
      return [];
  }
}

function joinedPaths(lhs: Expr, rhs: Expr): { path: WrittenPath; pos: Pos }[] {
  return writtenPaths(lhs).map(({ path, pos }) => {
    if (path.open) return { path, pos };
    const [next, ...others] = writtenPaths(rhs);
    // A right side that is one of several texts is as open as one that is computed.
    if (next === undefined || others.length > 0) return { path: { ...path, open: true }, pos };
    return { path: { text: path.text + next.path.text, open: next.path.open }, pos };
  });
}
