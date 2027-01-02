import { typeToString } from "../assignable.ts";
import type { Expr } from "../ast.ts";
import { checkAgainst } from "./against.ts";
import { readsCapitalisedName } from "./capitalised-names.ts";
import type { Ctx, KumikiError, SymbolTable } from "./context.ts";
import { fits, letInScope, pushMismatch } from "./expr.ts";
import { inferType, isReported, runReducerState } from "./infer.ts";
import { armScope, matchedType } from "./patterns.ts";
import { checkRouteSeed, RESERVED_SLOT_NAMES } from "./slot.ts";

const WHY =
  'a chained ".run-reducer" starts from its receiver, which has to be a whole state as "run-reducer" answers it';

/**
 * A chained `.run-reducer(name)` starts from its receiver's slots, and a slot the receiver lacks
 * would start at its declared default, so the receiver has to be a whole state.
 *
 * `reported` says whether checking the receiver already reported something, which is then the one
 * report about a receiver whose type is not decided.
 */
export function checkStepReceiver(
  receiver: Expr,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
  reported: boolean,
): void {
  switch (receiver.kind) {
    case "IfExpr":
      checkStepReceiver(receiver.consequent, sym, errors, ctx, reported);
      checkStepReceiver(receiver.alternate, sym, errors, ctx, reported);
      return;
    case "LetIn":
      checkStepReceiver(receiver.body, sym, errors, letInScope(receiver, sym, ctx), reported);
      return;
    case "MatchExpr": {
      const scrutType = matchedType(inferType(receiver.scrutinee, sym, ctx), receiver.arms, sym);
      for (const arm of receiver.arms) {
        const scope = armScope(arm, scrutType, sym, ctx);
        checkStepReceiver(arm.body, sym, errors, scope, reported);
      }
      return;
    }
    case "RecordLit": {
      const table = tableOf(receiver);
      if (table) {
        checkTable(receiver, table, sym, errors, ctx);
        return;
      }
      break;
    }
    case "MapLit":
      // `{}` is the empty Map, Set and record at once, so it has no type to report.
      if (receiver.entries.length > 0) break;
      pushMismatch(errors, "E0201", `Expected {slots: {…}} but got {}: ${WHY}`, receiver.pos);
      return;
    case "Variant":
      if (readsCapitalisedName(receiver, sym, ctx)) return;
      break;
    default:
      break;
  }
  const actual = inferType(receiver, sym, ctx);
  if (actual === null) {
    if (!reported && !isReported(receiver, sym, ctx)) {
      pushMismatch(
        errors,
        "E0201",
        `Expected {slots: {…}} but got a value whose type cannot be decided: ${WHY}`,
        receiver.pos,
      );
    }
    return;
  }
  if (fits(actual, runReducerState(sym, receiver.pos), receiver.pos, sym, errors)) return;
  pushMismatch(
    errors,
    "E0201",
    `Expected {slots: {…}} but got ${typeToString(actual)}: ${WHY}`,
    receiver.pos,
  );
}

type Table = { name: string; value: Expr }[];

/** The fields of the `{…}` a `{slots: {…}}` receiver writes, when that is all it writes. */
function tableOf(receiver: Expr & { kind: "RecordLit" }): Table | undefined {
  const [only, ...rest] = receiver.fields;
  if (only?.name !== "slots" || rest.length > 0) return;
  if (only.value.kind === "RecordLit") return only.value.fields;
  if (only.value.kind === "MapLit" && only.value.entries.length === 0) return [];
  return;
}

/**
 * One report for a table that leaves a slot out or names one the program does not declare, then
 * each slot's value checked as a `given.slots` seed's is: a list literal is a `Set`, and a `route`
 * names as many of its fields as the test needs, which the runtime completes from the empty route.
 */
function checkTable(
  receiver: Expr,
  table: Table,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const declared = [
    ...sym.slots.keys(),
    ...[...RESERVED_SLOT_NAMES.keys()].filter((name) => !sym.slots.has(name)),
  ];
  const written = new Set(table.map((f) => f.name));
  const missing = declared.filter((name) => !written.has(name));
  const extra = [...written].filter((name) => !declared.includes(name));
  if (missing.length > 0 || extra.length > 0) {
    const quoted = (names: string[]) => names.map((n) => `"${n}"`).join(", ");
    const parts = [
      missing.length > 0 ? `leaves out ${quoted(missing)}` : null,
      extra.length > 0 ? `${missing.length > 0 ? "and " : ""}also names ${quoted(extra)}` : null,
    ];
    pushMismatch(
      errors,
      "E0201",
      `Expected {slots: {…}} with exactly the declared slots and "route" but got a table that ${parts.filter(Boolean).join(" ")}: ${WHY}`,
      receiver.pos,
    );
  }
  for (const f of table) {
    const slot = sym.slots.get(f.name);
    if (slot) checkAgainst(f.value, slot.type, sym, errors, ctx);
    else if (RESERVED_SLOT_NAMES.has(f.name)) checkRouteSeed(f.value, sym, errors, ctx, "seed");
  }
}
