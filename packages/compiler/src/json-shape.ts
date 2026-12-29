import { perTable, type TypeEnv } from "./assignable.ts";
import type { TypeExpr } from "./ast.ts";
import {
  expandNamed,
  GENERIC_SELF_NESTING_LIMIT,
  LONGEST_TYPE_KEY,
  typeKey,
} from "./refinement-positions.ts";
import { unionTagReading } from "./stdlib-types.ts";

export type UnionType = TypeExpr & { kind: "TypeUnion" };

/** What a type is under its names, its `nominal`s and its `where`s, as JSON writes a value of it. */
export type JsonShape = {
  readonly shape: TypeExpr;
  /** The key the union's definition names for its tag, when it names one. */
  readonly tagKey: string | undefined;
};

export function jsonShape(t: TypeExpr, env: TypeEnv): JsonShape {
  const passed = new Map<string, number>();
  let shape = t;
  let tagKey: string | undefined;
  for (;;) {
    if (shape.kind === "TypeNominal" || shape.kind === "TypeRefinement") {
      shape = shape.inner;
      continue;
    }
    const body = expandNamed(shape, env);
    if (!body || (shape.kind !== "TypeRef" && shape.kind !== "TypeApp")) return { shape, tagKey };
    // A chain back to itself has no shape. It is reported where it is written.
    const times = passed.get(shape.name) ?? 0;
    if (times >= GENERIC_SELF_NESTING_LIMIT) return { shape, tagKey: undefined };
    passed.set(shape.name, times + 1);
    tagKey = tagKeyOf(shape, env);
    shape = body;
  }
}

/** Whether `t` names the union the HTTP handler sends a body by, whose values JSON holds none of. */
export const isHttpBody = (t: TypeExpr): boolean => t.kind === "TypeApp" && t.name === "HttpBody";

/** The key the definition `t` names gives its union's tag. */
export function tagKeyOf(t: TypeExpr, env: TypeEnv): string | undefined {
  if (t.kind !== "TypeRef" && t.kind !== "TypeApp") return undefined;
  return env.types.get(t.name)?.tag?.key;
}

/**
 * What the `Some` of a shape holds, for an `Option` and for a union a program spells as one: JSON
 * writes such a value as `null` or as what its `Some` holds.
 */
export function optionPayload({ shape, tagKey }: JsonShape): TypeExpr | undefined {
  if (shape.kind === "TypeApp") return shape.name === "Option" ? shape.args[0] : undefined;
  if (shape.kind !== "TypeUnion" || tagKey !== undefined) return undefined;
  const read = unionTagReading(shape.variants);
  return read?.name === "Option" ? read.args[0] : undefined;
}

/** The variants JSON writes as their name alone: those that carry nothing. */
export const bareVariants = (t: UnionType): string[] =>
  t.variants.filter((variant) => variant.payloads.length === 0).map((variant) => variant.name);

/** The variants of a `Map`'s keys or a `Set`'s members that JSON writes as their name alone. */
export function bareKeys(key: TypeExpr, env: TypeEnv): string[] {
  const json = jsonShape(key, env);
  return json.shape.kind === "TypeUnion" && !optionPayload(json) ? bareVariants(json.shape) : [];
}

/** The types a value of `shape` holds values of, the keys of a `Map` or a `Set` among them. */
export function heldTypes(shape: TypeExpr): readonly TypeExpr[] {
  switch (shape.kind) {
    case "TypeRecord":
      return shape.fields.map((f) => f.type);
    case "TypeUnion":
      return shape.variants.flatMap((v) => v.payloads);
    case "TypeApp":
      return shape.args;
    case "TypeNominal":
    case "TypeRefinement":
      return [shape.inner];
    default:
      return [];
  }
}

/**
 * Hands `visit` each shape a value of `t` is read through, a named type's by its body, the nearest
 * to `t` first, and goes on to the types it answers. A named type is entered once. A generic that
 * applies itself to a growing argument is a new type each time, so it is entered no more than the
 * limit's number of times in the whole walk, along one branch or several: the answer is the keys
 * (`typeKey`) of the types left out by that.
 */
export function walkShapes(
  t: TypeExpr,
  env: TypeEnv,
  visit: (json: JsonShape) => readonly TypeExpr[],
): ReadonlySet<string> {
  type At = { t: TypeExpr; tagKey?: string | undefined; sizes: ReadonlyMap<string, number> };
  type Named = TypeExpr & { kind: "TypeRef" | "TypeApp" };
  const entered = new Set<string>();
  const cut = new Set<string>();
  const entries = new Map<string, number>();
  const enter = (t: Named, body: TypeExpr, sizes: At["sizes"]): At | undefined => {
    const key = typeKey(t);
    if (entered.has(key)) return undefined;
    const outer = sizes.get(t.name);
    if (outer !== undefined && key.length > outer) {
      const times = entries.get(t.name) ?? 1;
      if (times >= GENERIC_SELF_NESTING_LIMIT || key.length > LONGEST_TYPE_KEY) {
        cut.add(key);
        return undefined;
      }
      entries.set(t.name, times + 1);
    }
    entered.add(key);
    cut.delete(key);
    const within = t.kind === "TypeApp" ? new Map(sizes).set(t.name, key.length) : sizes;
    return { t: body, tagKey: tagKeyOf(t, env), sizes: within };
  };
  let level: At[] = [{ t, sizes: new Map() }];
  while (level.length > 0) {
    const below: At[] = [];
    for (const at of level) {
      const { t: shape, tagKey, sizes } = at;
      const body = expandNamed(shape, env);
      if (body && (shape.kind === "TypeRef" || shape.kind === "TypeApp")) {
        const inside = enter(shape, body, sizes);
        if (inside) below.push(inside);
      } else for (const part of visit({ shape, tagKey })) below.push({ t: part, sizes });
    }
    level = below;
  }
  return cut;
}

/** The keys (`typeKey`) of the types inside `t` that no JSON check or conversion goes into. */
export const growthCuts = (t: TypeExpr, env: TypeEnv): ReadonlySet<string> =>
  walkShapes(t, env, ({ shape }) => heldTypes(shape));

/** The payloads of each variant of `shape`, a `Result` read as the union it is. */
function variantsIn(shape: TypeExpr): ReadonlyMap<string, readonly TypeExpr[]> | undefined {
  if (shape.kind === "TypeUnion") return new Map(shape.variants.map((v) => [v.name, v.payloads]));
  if (shape.kind !== "TypeApp" || shape.name !== "Result") return undefined;
  const [ok, err] = shape.args;
  return new Map([
    ["Ok", ok ? [ok] : []],
    ["Err", err ? [err] : []],
  ]);
}

/** Whether a definition names the key for its union's tag, without which types alike have one JSON. */
export const hasTagKeys = perTable((env): boolean =>
  [...env.types.values()].some((def) => def.tag !== undefined),
);

/**
 * Whether JSON writes a value that is an `a` and a `b` in one form, whichever it is taken for. A
 * type the checker leaves undecided is written by what the value holds, so it differs from none.
 */
export function sameJson(a: TypeExpr, b: TypeExpr, env: TypeEnv): boolean {
  const cuts = new Set([...growthCuts(a, env), ...growthCuts(b, env)]);
  const seen = new Set<string>();
  const todo: (readonly [TypeExpr | undefined, TypeExpr | undefined])[] = [[a, b]];
  for (let pair = todo.pop(); pair !== undefined; pair = todo.pop()) {
    const [x, y] = pair;
    if (!x || !y || x === y) continue;
    const [keyX, keyY] = [typeKey(x), typeKey(y)];
    if (cuts.has(keyX) || cuts.has(keyY) || seen.has(`${keyX} ${keyY}`)) continue;
    seen.add(`${keyX} ${keyY}`);
    const [jsonX, jsonY] = [jsonShape(x, env), jsonShape(y, env)];
    const [shapeX, shapeY] = [jsonX.shape, jsonY.shape];
    if (shapeX.kind === "TypeRef" || shapeY.kind === "TypeRef") continue;
    const [someX, someY] = [optionPayload(jsonX), optionPayload(jsonY)];
    if (someX || someY) {
      if (!someX || !someY) return false;
      todo.push([someX, someY]);
      continue;
    }
    if (jsonX.tagKey !== jsonY.tagKey) return false;
    const [variantsX, variantsY] = [variantsIn(shapeX), variantsIn(shapeY)];
    if (variantsX && variantsY) {
      for (const [name, payloads] of variantsX) {
        const there = variantsY.get(name);
        if (there) for (const [i, p] of payloads.entries()) todo.push([p, there[i]]);
      }
    } else if (shapeX.kind === "TypeRecord" && shapeY.kind === "TypeRecord") {
      for (const f of shapeX.fields) {
        todo.push([f.type, shapeY.fields.find((g) => g.name === f.name)?.type]);
      }
    } else if (shapeX.kind === "TypeApp" && shapeY.kind === "TypeApp") {
      for (const [i, arg] of shapeX.args.entries()) todo.push([arg, shapeY.args[i]]);
    }
  }
  return true;
}
