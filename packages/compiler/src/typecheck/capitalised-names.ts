import { isKnownTypeName } from "../assignable.ts";
import { type Expr, isNameAlone, type Pos } from "../ast.ts";
import { QUALIFIED_CALL_NAMESPACES } from "../builtin-calls.ts";
import { isPrimTypeName } from "../stdlib-types.ts";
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
  const [read, readAt] = what === "fn" ? ["a call to it", "called"] : ["a read of it", "read"];
  errors.push({
    code: "E0130",
    kind: "capitalised-bind",
    message:
      `"${name}" starts with a capital letter, so ${read} is the variant "${name}" and not the ` +
      `${what}. Start the name with a lowercase letter, here and where it is ${readAt}`,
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

/**
 * A call the parser reads as qualified, `Name.member(…)`, as the member of such a name that it is;
 * `null` where `Name` is a type or a builtin's namespace, or nothing declares it.
 */
export function memberOfCapitalisedName(
  e: Expr & { kind: "Call" },
  sym: SymbolTable,
  ctx: Ctx,
): (Expr & { kind: "MethodCall" }) | null {
  const dot = e.callee.indexOf(".");
  if (dot <= 0) return null;
  const name = e.callee.slice(0, dot);
  if (isPrimTypeName(name) || isKnownTypeName(name, sym)) return null;
  if (QUALIFIED_CALL_NAMESPACES.has(name)) return null;
  const receiver = { kind: "Variant" as const, name, payload: [], pos: e.pos };
  if (!isCapitalised(name) || !readsCapitalisedName(receiver, sym, ctx)) return null;
  const method = e.callee.slice(dot + 1);
  return { kind: "MethodCall", receiver, method, args: e.args, pos: e.pos };
}
