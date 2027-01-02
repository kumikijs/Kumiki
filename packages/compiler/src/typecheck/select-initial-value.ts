import { type Expr, numberLiteral, type TileExpr } from "../ast.ts";
import { type Ctx, type KumikiError, propOf, type SymbolTable } from "./context.ts";
import { forEachBranch } from "./tile-props.ts";

/** Tells the value of a literal from every other, or `null` for what is no literal. */
function literalKey(e: Expr): string | null {
  const number = numberLiteral(e);
  if (number) return String(number.value);
  switch (e.kind) {
    case "Str":
      return JSON.stringify(e.value);
    case "Bool":
      return String(e.value);
    case "Variant":
      return joined(`${e.name}(`, e.payload, ")");
    case "ListLit":
      return joined("[", e.items, "]");
    case "TupleLit":
      return joined("(", e.items, ")");
    case "RecordLit": {
      const fields = [...e.fields].sort((a, b) => (a.name < b.name ? -1 : 1));
      const values = fields.map(({ value }) => value);
      return joined(`{${fields.map(({ name }) => name).join()}:`, values, "}");
    }
    default:
      return null;
  }
}

function joined(before: string, parts: readonly Expr[], after: string): string | null {
  const keys = parts.map(literalKey);
  return keys.includes(null) ? null : `${before}${keys.join()}${after}`;
}

/** What the initial value of its slot has in the place that `bind` names, where that is written out. */
function initialAt(bind: Expr, sym: SymbolTable): Expr | undefined {
  if (bind.kind === "Ref") return sym.slots.get(bind.name)?.init;
  if (bind.kind !== "FieldAccess") return undefined;
  const base = initialAt(bind.base, sym);
  if (base?.kind === "RecordLit") return base.fields.find((f) => f.name === bind.field)?.value;
  const isPresent = base?.kind === "Variant" && (base.name === "Some" || base.name === "Ok");
  return isPresent && bind.field === "get" ? base.payload[0] : undefined;
}

/** The value of each option that `options` may offer, or `null` where one is not written out. */
function offeredBy(options: Expr, sym: SymbolTable, ctx: Ctx): Set<string> | null {
  const offered = new Set<string | null>();
  forEachBranch(options, sym, ctx, (list, scope) => {
    if (list.kind !== "ListLit") offered.add(null);
    else {
      for (const item of list.items) {
        forEachBranch(item, sym, scope, (option) => {
          const value =
            option.kind === "RecordLit" ? option.fields.find((f) => f.name === "value") : undefined;
          offered.add(value ? literalKey(value.value) : null);
        });
      }
    }
  });
  return offered.has(null) ? null : (offered as Set<string>);
}

/** Warns (W0240) of a `select` that starts out blank, as its slot starts with the value of no option. */
export function checkSelectInitialValue(
  t: TileExpr & { kind: "TileCall" },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  // An expected tile names only the props it checks, so a placeholder it leaves out may be there.
  if (t.name !== "select" || ctx.expectedTree || propOf(t, "placeholder", ctx)) return;
  const bind = propOf(t, "bind", ctx)?.value;
  const options = propOf(t, "options", ctx)?.value;
  const initial = bind && initialAt(bind, sym);
  const key = initial && literalKey(initial);
  if (!bind || !options || !key) return;
  const offered = offeredBy(options, sym, ctx);
  if (offered === null || offered.has(key)) return;
  errors.push({
    code: "W0240",
    kind: "select-starts-blank",
    severity: "warning",
    message:
      `No option of this select has the value its bind= starts with, so it is blank until one is ` +
      `chosen. Start the slot with the value of an option, or write placeholder="…" for what to ` +
      `show until then`,
    pos: bind.pos,
  });
}
