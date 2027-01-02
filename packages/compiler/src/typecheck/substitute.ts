import type { Expr } from "../ast.ts";
import { fragmentArgument } from "../stdlib-members.ts";
import { childExprs } from "./expr-walk.ts";
import { patternBinds } from "./nested-scopes.ts";

/** The names a fragment reads what it is handed by. */
export const POSITIONALS: readonly string[] = ["$1", "$2"];

/**
 * `e` with each expression it is directly made of replaced by what `f` answers for it and the names
 * `e` binds there.
 */
function mapChildren(
  e: Expr,
  f: (child: Expr, binds: readonly string[]) => Expr | null,
): Expr | null {
  let whole = true;
  const read = (child: Expr, binds: readonly string[] = []): Expr => {
    const mapped = f(child, binds);
    if (mapped === null) whole = false;
    return mapped ?? child;
  };
  const mapped = ((): Expr => {
    switch (e.kind) {
      case "BinOp":
        return { ...e, lhs: read(e.lhs), rhs: read(e.rhs) };
      case "UnaryOp":
        return { ...e, rhs: read(e.rhs) };
      case "FieldAccess":
        return { ...e, base: read(e.base) };
      case "Index":
        return { ...e, base: read(e.base), index: read(e.index) };
      case "Call":
      case "EmitExpr":
        return { ...e, args: e.args.map((a) => read(a)) };
      case "MethodCall": {
        const fragment = fragmentArgument(e.method)?.index;
        return {
          ...e,
          receiver: read(e.receiver),
          args: e.args.map((a, i) => read(a, i === fragment ? POSITIONALS : [])),
        };
      }
      case "RecordLit":
        return { ...e, fields: e.fields.map((f) => ({ ...f, value: read(f.value) })) };
      case "ListLit":
        return { ...e, items: e.items.map((i) => read(i)) };
      case "TupleLit": {
        const [first, second, ...rest] = e.items;
        return { ...e, items: [read(first), read(second), ...rest.map((i) => read(i))] };
      }
      case "MapLit":
        return {
          ...e,
          entries: e.entries.map(({ key, value }) => ({ key: read(key), value: read(value) })),
        };
      case "MatchExpr":
        return {
          ...e,
          scrutinee: read(e.scrutinee),
          arms: e.arms.map((arm) => ({
            ...arm,
            body: read(
              arm.body,
              patternBinds(arm.pattern).map((b) => b.name),
            ),
          })),
        };
      case "IfExpr":
        return {
          ...e,
          cond: read(e.cond),
          consequent: read(e.consequent),
          alternate: read(e.alternate),
        };
      case "LetIn":
        return { ...e, value: read(e.value), body: read(e.body, [e.name]) };
      case "Variant":
        return { ...e, payload: e.payload.map((p) => read(p)) };
      default:
        return e;
    }
  })();
  return whole ? mapped : null;
}

/** The names `e` reads that it does not bind itself. */
export function freeNames(e: Expr): ReadonlySet<string> {
  const names = new Set<string>();
  const visit = (e: Expr, bound: ReadonlySet<string>): void => {
    if (e.kind === "Ref" && !bound.has(e.name)) names.add(e.name);
    mapChildren(e, (child, binds) => {
      visit(child, binds.length === 0 ? bound : new Set([...bound, ...binds]));
      return child;
    });
  };
  visit(e, new Set());
  return names;
}

/**
 * `e` with each name `values` has written as the value it stands for. `null` where that value is
 * not known, or reads a name that `e` binds to something else where it would be written.
 */
export function substitute(e: Expr, values: ReadonlyMap<string, Expr | null>): Expr | null {
  if (values.size === 0) return e;
  const inside = (e: Expr, bound: ReadonlySet<string>): Expr | null => {
    if (e.kind === "Ref" && !bound.has(e.name) && values.has(e.name)) {
      const value = values.get(e.name) ?? null;
      if (value === null || bound.size === 0) return value;
      const free = freeNames(value);
      return [...bound].some((name) => free.has(name)) ? null : value;
    }
    return mapChildren(e, (child, binds) =>
      inside(child, binds.length === 0 ? bound : new Set([...bound, ...binds])),
    );
  };
  return inside(e, new Set());
}

/**
 * A text two expressions share when they are the same one written twice, wherever they stand.
 * `null` for one it does not tell apart from another: a `match`, a `let`, an `emit` and the like.
 */
export function expressionKey(e: Expr): string | null {
  const head = headOf(e);
  if (head === null) return null;
  const parts = childExprs(e).map(expressionKey);
  return parts.includes(null) ? null : `${head}(${parts.join(",")})`;
}

function headOf(e: Expr): string | null {
  switch (e.kind) {
    case "Num":
      return e.raw;
    case "Str":
      return JSON.stringify(e.value);
    case "Bool":
      return String(e.value);
    case "Unit":
    case "TupleLit":
    case "ListLit":
    case "IfExpr":
    case "Index":
      return e.kind;
    case "Ref":
      return e.name;
    case "BinOp":
    case "UnaryOp":
      return e.op;
    // A member that takes nothing may be written with its parentheses or without.
    case "FieldAccess":
      return `.${e.field}`;
    case "MethodCall":
      return `.${e.method}`;
    case "Call":
      return `call ${e.callee}`;
    case "Variant":
      return `variant ${e.name}`;
    case "RecordLit":
      return `record ${e.fields.map((f) => f.name).join(" ")}`;
    default:
      return null;
  }
}
