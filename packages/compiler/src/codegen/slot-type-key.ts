import type { TypeEnv } from "../assignable.ts";
import { assertNever, type TypeExpr } from "../ast.ts";
import { expandNamed, GENERIC_SELF_NESTING_LIMIT } from "../refinement-positions.ts";

type Open = readonly { name: string; applied: string }[];

/**
 * A key of the values a slot of type `t` holds: two programs give a slot the same key when its
 * type, with every type name in it expanded, is the same. A refinement and `nominal` are left out,
 * since neither changes what a value is, and so are the order of a record's fields and of a
 * union's variants, which a value does not carry.
 */
export function slotTypeKey(t: TypeExpr, env: TypeEnv): string {
  return shapeOf(t, env, []);
}

// A named type met again while it is being expanded is named instead, so a recursive type ends;
// so is a generic applied that many times, each time to a bigger argument.
function shapeOf(t: TypeExpr, env: TypeEnv, open: Open): string {
  switch (t.kind) {
    case "TypePrim":
      return t.name;
    case "TypeRef":
    case "TypeApp": {
      const args = t.kind === "TypeApp" ? t.args.map((a) => shapeOf(a, env, open)) : [];
      const applied = args.length === 0 ? t.name : `${t.name}(${args.join(",")})`;
      const body = expandNamed(t, env);
      if (body === undefined) return applied;
      const entered = open.filter((o) => o.name === t.name);
      if (
        entered.some((o) => o.applied === applied) ||
        entered.length >= GENERIC_SELF_NESTING_LIMIT
      ) {
        return `@${applied}`;
      }
      return shapeOf(body, env, [...open, { name: t.name, applied }]);
    }
    case "TypeRecord":
      return `{${t.fields
        .map((f) => `${f.name}:${shapeOf(f.type, env, open)}`)
        .sort()
        .join(",")}}`;
    case "TypeUnion":
      return `<${t.variants
        .map((v) =>
          v.payloads.length === 0
            ? v.name
            : `${v.name}(${v.payloads.map((p) => shapeOf(p, env, open)).join(",")})`,
        )
        .sort()
        .join("|")}>`;
    case "TypeNominal":
    case "TypeRefinement":
      return shapeOf(t.inner, env, open);
    default:
      assertNever(t);
      return "";
  }
}
