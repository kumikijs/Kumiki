import { type TypeEnv, unaliasType } from "./assignable.ts";
import type { EffectDef, TypeExpr } from "./ast.ts";
import { STREAM } from "./stdlib-types.ts";

/** What the `out=` of an effect says it answers. */
export type DeclaredAnswer = {
  /** Whether it is a `Stream`, whose items come before the one result that ends any effect. */
  readonly streams: boolean;
  /** What each `.item` of a stream is handed, and the `.ok` of any other effect. */
  readonly gives: TypeExpr;
  /** What `.err` is handed, where `out=` says that the effect may fail. */
  readonly fails?: TypeExpr;
};

/** What `out` declares, through any alias; `undefined` for a `Result` or a `Stream` of too few types or too many. */
export function declaredAnswer(out: TypeExpr | null, env: TypeEnv): DeclaredAnswer | undefined {
  // A `Stream` is written in `out` itself, and through an alias it is refused.
  const streams = out?.kind === "TypeApp" && out.name === STREAM;
  const declared = streams ? out : unaliasType(out, env);
  if (out === null || declared === null) return undefined;
  if (declared.kind !== "TypeApp" || !(streams || declared.name === "Result")) {
    return { streams: false, gives: out };
  }
  const [gives, fails, ...more] = declared.args;
  if (!gives || !fails || more.length > 0) return undefined;
  return { streams, gives, fails };
}

/** Whether `eff` answers an emit with any number of items, and not with one result alone. */
export const isStream = (eff: EffectDef, env: TypeEnv): boolean =>
  declaredAnswer(eff.outType, env)?.streams === true;
