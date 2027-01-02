import type { Expr } from "../ast.ts";
import { BUILTIN_EFFECTS, declaresNoInput } from "../capabilities.ts";
import { runningRead } from "../effect-member.ts";
import { didYouMean, meantBy } from "../other-names.ts";
import { checkAgainst, effectInput } from "./against.ts";
import type { Ctx, KumikiError, SymbolTable } from "./context.ts";
import { isEffect } from "./effect.ts";
import { currentFnName } from "./fn.ts";
import { declareFolds } from "./fold-place.ts";
import { laterDeclaration } from "./nested-scopes.ts";

type RunningRead = NonNullable<ReturnType<typeof runningRead>>;

const isValue = (name: string, sym: SymbolTable, ctx: Ctx): boolean =>
  ctx.localBinds.has(name) || sym.slots.has(name);

/** The question `e` asks about an effect, or null where it is about a value, or about nothing. */
export function asksRunning(e: Expr, sym: SymbolTable, ctx: Ctx): RunningRead | null {
  const read = runningRead(e);
  return read !== null && !isValue(read.name, sym, ctx) && isEffect(read.name, sym) ? read : null;
}

/** Checks the question `read`, but for what its arguments name. */
export function checkRunning(
  { name, pos, args }: RunningRead,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  if (ctx.kind === "fn") {
    errors.push({
      code: "E0305",
      kind: "fn-impurity",
      message: `fn "${currentFnName(ctx)}" must not ask whether effect "${name}" is running`,
      pos,
    });
  }
  if (ctx.kind === "slot-init") {
    errors.push({
      code: "E0304",
      kind: "derived-slot",
      message: `An initial value is computed once, before any effect runs, so it cannot ask whether effect "${name}" is running; read "${name}.running" where the answer is used`,
      pos,
    });
  }
  const input = effectInput(name, sym);
  if (!input) return;
  const { inType, omittable } = input;
  const [arg] = args;
  const most = declaresNoInput(inType, sym) ? 0 : 1;
  if (args.length > most) {
    const got = `but got ${args.length}`;
    errors.push({
      code: "E0213",
      kind: "call-arity-mismatch",
      message:
        most === 0
          ? `"${name}.running" takes no argument, as effect "${name}" declares in=Unit, ${got}`
          : `"${name}.running" takes the one input it asks about, or none, ${got} arguments`,
      pos,
    });
  } else if (arg) {
    declareFolds(arg, inType, sym);
    checkAgainst(arg, inType, sym, errors, ctx, { omittable });
  }
}

/** E0103 for a question about a name that nothing has, close to one that can be asked about. */
export function misspeltRunning(e: Expr, sym: SymbolTable, ctx: Ctx): KumikiError | null {
  const read = runningRead(e);
  if (read === null) return null;
  const { name, pos } = read;
  const known =
    name.startsWith("$") ||
    ctx.localBinds.has(name) ||
    ctx.endedScopes.has(name) ||
    ctx.unfilledBinds?.has(name) ||
    laterDeclaration(ctx.nestedScopes, name, pos) !== undefined ||
    sym.definedNames.has(name) ||
    sym.qualifiers.has(name) ||
    sym.constructorTags.has(name) ||
    BUILTIN_EFFECTS.has(name) ||
    name === "route";
  if (known) return null;
  const asked = [...sym.effects.keys(), ...BUILTIN_EFFECTS.keys()];
  const meant = meantBy(name, "value", [...asked, ...sym.slots.keys(), ...ctx.localBinds]);
  if (meant.names.length === 0) return null;
  return {
    code: "E0103",
    kind: "undef-ref",
    message: `Reference to undefined name "${name}"${didYouMean(meant)}`,
    pos,
    didYouMean: meant.names,
  };
}

/** What a message about a name that only an effect has says of it. */
export const effectNotValue = (name: string, sym: SymbolTable): string =>
  isEffect(name, sym)
    ? ` — it is an effect, of which an expression reads only "${name}.running"`
    : "";

/** Says of each of `errors` from `start` on that the value `e` asks hides an effect of its name. */
export function noteHiddenEffect(
  e: Expr,
  sym: SymbolTable,
  ctx: Ctx,
  errors: KumikiError[],
  start: number,
): void {
  const read = errors.length > start ? runningRead(e) : null;
  if (read === null || !isValue(read.name, sym, ctx) || !isEffect(read.name, sym)) return;
  for (const [i, error] of errors.entries()) {
    if (i < start || (error.code !== "E0108" && error.code !== "E0801")) continue;
    errors[i] = {
      ...error,
      message: `${error.message} — the name "${read.name}" is a value here, which hides the effect`,
    };
  }
}
