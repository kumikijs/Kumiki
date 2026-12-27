import { type Expr, isNameAlone, type Pos } from "../ast.ts";
import type { Ctx, KumikiError, SymbolTable } from "./context.ts";

export const isCapitalised = (name: string): boolean => /^[A-Z]/.test(name);

/**
 * E0130 for a payload bind spelled like a variant: the position only binds, so it takes any
 * payload, and a read of the name gives the variant. `binds` are all the binds of `head`, the
 * variant or the effect's outcome. The hint writes its other capitalised ones as `_`, since
 * nothing can read them.
 */
export function capitalisedBindError(
  name: string,
  head: string,
  binds: readonly string[],
  pos: Pos,
): KumikiError {
  const lowercase = binds.includes("c") ? "payload" : "c";
  const at = binds.indexOf(name);
  const renamed = binds.map((b, i) => (i === at ? lowercase : isCapitalised(b) ? "_" : b));
  return {
    code: "E0130",
    kind: "capitalised-bind",
    message:
      `"${name}" is a bind here, not a variant: it takes any payload, and a read of "${name}" ` +
      `is the variant, not what it took. Bind a lowercase name, and match that name to tell its ` +
      `variants apart: \`${head}(${renamed.join(", ")})\`, then \`match ${lowercase} with | … -> …\``,
    pos,
  };
}

type DeclaredValue = "slot" | "fn" | "parameter" | "`let`" | "`for` variable" | "`for-all` name";

/** E0130 for a value declared under a name every expression reads as a variant. */
export function checkValueName(
  name: string,
  what: DeclaredValue,
  pos: Pos,
  errors: KumikiError[],
): void {
  if (!isCapitalised(name)) return;
  const read = what === "fn" ? "a call to it" : "a read of it";
  errors.push({
    code: "E0130",
    kind: "capitalised-bind",
    message:
      `"${name}" starts with a capital letter, so ${read} is the variant "${name}" and not the ` +
      `${what}. Start the name with a lowercase letter`,
    pos,
  });
}

/**
 * Whether `e` is written as a capitalised name declared where it is read. E0130 reports the name at
 * its declaration, so a read of it is neither reported nor given a type.
 */
export function readsCapitalisedName(
  e: Expr & { kind: "Variant" },
  sym: SymbolTable,
  ctx: Ctx,
): boolean {
  if (sym.fns.has(e.name)) return true;
  return isNameAlone(e) && (ctx.localBinds.has(e.name) || sym.slots.has(e.name));
}
