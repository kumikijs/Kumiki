import type { TypeEnv } from "./assignable.ts";
import type { TypeExpr } from "./ast.ts";
import { expandNamed } from "./refinement-positions.ts";
import { unionTagReading } from "./stdlib-types.ts";

export type UnionType = TypeExpr & { kind: "TypeUnion" };

/** What a type is under its names, its `nominal`s and its `where`s, as JSON writes a value of it. */
export type JsonShape = {
  readonly shape: TypeExpr;
  /** The key the union's definition names for its tag, when it names one. */
  readonly tagKey: string | undefined;
};

export function jsonShape(t: TypeExpr, env: TypeEnv): JsonShape {
  let shape = t;
  let tagKey: string | undefined;
  for (;;) {
    if (shape.kind === "TypeNominal" || shape.kind === "TypeRefinement") {
      shape = shape.inner;
      continue;
    }
    const body = expandNamed(shape, env);
    if (!body) return { shape, tagKey };
    tagKey = tagKeyOf(shape, env);
    shape = body;
  }
}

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
