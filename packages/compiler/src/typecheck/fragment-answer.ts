import { paramSubstitution, substituteType, unknownType } from "../assignable.ts";
import type { TypeExpr } from "../ast.ts";
import { TYPE_ARGUMENT_OF } from "../stdlib-members.ts";
import type { SymbolTable } from "./context.ts";
import { container, prim } from "./infer.ts";
import { fragmentRow, unionAsTagReceiver } from "./members.ts";

/**
 * The type `recv.method`'s fragment is checked against, from its row's `answer`, or `null`. A
 * `self-any-T` keeps every type argument but `T`: `Option(?)` over an `Option(T)`, and
 * `Result(?, E)` over a `Result(T, E)`. A program's own union has the row of the `Option` or
 * `Result` it reads as, but its `self-any-T` is the union itself ({@link unionAnswer}).
 */
export function fragmentAnswerType(
  recv: TypeExpr | null,
  method: string,
  sym: SymbolTable,
): TypeExpr | null {
  const own = fragmentRow(recv, method, sym);
  const found = own ?? fragmentRow(unionAsTagReceiver(recv, sym), method, sym);
  if (found === null) return null;
  const { app } = found;
  switch (found.fragment.answer) {
    case null:
      return null;
    case "Bool":
      return prim("Bool", app.pos);
    case "self-any-T":
      if (own === null && recv !== null) return unionAnswer(recv, sym);
      return withAnyT(app);
  }
}

/** `app` with its `T` left a `?`: a `List(?)` for a `List(Int)`. */
export function withAnyT(app: Extract<TypeExpr, { kind: "TypeApp" }>): TypeExpr {
  const args = app.args.map((a, i) => (i === TYPE_ARGUMENT_OF.T ? unknownType(a.pos) : a));
  return container(app.name, args, app.pos);
}

/**
 * What a `flat-map` fragment over a program's own union answers: the union itself, since its
 * `None` / `Err` is handed back as it is. A type argument only the `Some` / `Ok` payload holds is
 * left to the fragment, as `T` is over an `Option(T)`.
 */
function unionAnswer(recv: TypeExpr, sym: SymbolTable): TypeExpr {
  const found = unionApplication(recv, sym);
  if (found === null) return recv;
  const { at, params, variants } = found;
  const holds = (param: string, v: (typeof variants)[number]) =>
    v.payloads.some((p) => mentions(p, param));
  const open = (param: string | undefined) =>
    param !== undefined &&
    variants.every((v) => holds(param, v) === (v.name === "Some" || v.name === "Ok"));
  const args = at.args.map((a, i) => (open(params[i]) ? unknownType(a.pos) : a));
  return args.some((a, i) => a !== at.args[i]) ? { ...at, args } : recv;
}

type UnionApplication = {
  at: Extract<TypeExpr, { kind: "TypeApp" }>;
  params: string[];
  variants: Extract<TypeExpr, { kind: "TypeUnion" }>["variants"];
};

/**
 * The application of a generic union that `t` is, through aliases and `nominal`s with their
 * arguments in place of their parameters (`Maybe(Int)` for a `type Score = Maybe(Int)`), or `null`.
 */
function unionApplication(t: TypeExpr, sym: SymbolTable): UnionApplication | null {
  const seen = new Set<string>();
  let cur = t;
  for (;;) {
    if (cur.kind === "TypeNominal") {
      cur = cur.inner;
      continue;
    }
    if (cur.kind !== "TypeRef" && cur.kind !== "TypeApp") return null;
    const def = sym.types.get(cur.name);
    if (def === undefined || seen.has(cur.name)) return null;
    seen.add(cur.name);
    if (def.body.kind === "TypeUnion") {
      return cur.kind === "TypeApp"
        ? { at: cur, params: def.params, variants: def.body.variants }
        : null;
    }
    cur =
      cur.kind === "TypeRef"
        ? def.body
        : substituteType(def.body, paramSubstitution(def.params, cur.args));
  }
}

function mentions(t: TypeExpr, name: string): boolean {
  switch (t.kind) {
    case "TypePrim":
      return false;
    case "TypeRef":
      return t.name === name;
    case "TypeApp":
      return t.args.some((a) => mentions(a, name));
    case "TypeRecord":
      return t.fields.some((f) => mentions(f.type, name));
    case "TypeUnion":
      return t.variants.some((v) => v.payloads.some((p) => mentions(p, name)));
    case "TypeNominal":
    case "TypeRefinement":
      return mentions(t.inner, name);
  }
}
