import { typeToString } from "../assignable.ts";
import type { Expr, SlotDef } from "../ast.ts";
import { type DefIndex, referencesIn } from "../references.ts";
import { fieldLeftOut, ROUTE_TYPE } from "../stdlib-types.ts";
import { checkAgainst, leavesOut } from "./against.ts";
import { checkValueName } from "./capitalised-names.ts";
import type { Ctx, KumikiError, SymbolTable } from "./context.ts";
import { checkExpr } from "./expr.ts";
import { declareFolds } from "./fold-place.ts";
import { nestedScopes } from "./nested-scopes.ts";
import {
  type RouteChainResolver,
  routeInSlotInitMessage,
  routeReachedThroughCalls,
  routeReadsIn,
} from "./route-chain.ts";
import { checkNestedLowering, resolveType } from "./types.ts";

export const RESERVED_SLOT_NAMES: ReadonlyMap<string, string> = new Map([
  ["route", "the router-maintained route slot"],
]);

export function isTestSlot(name: string, sym: SymbolTable): boolean {
  return sym.slots.has(name) || RESERVED_SLOT_NAMES.has(name);
}

export const ROUTE_SLOT_FIELDS: ReadonlySet<string> = new Set(ROUTE_TYPE.fields.map((f) => f.name));

const NEEDED_ROUTE_FIELDS = [...ROUTE_SLOT_FIELDS].filter((f) => f !== fieldLeftOut(ROUTE_TYPE));

const quotedFields = (names: readonly string[]): string => names.map((f) => `"${f}"`).join(" / ");

/**
 * Fields are checked against `ROUTE_TYPE`, the record the runtime keeps in the slot. A `"seed"` may
 * leave fields out, since the harness completes it from the empty route; an `"expected"` value is
 * compared on every field, so it has to write all that no other says.
 */
export function checkRouteSeed(
  value: Expr,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
  role: "seed" | "expected",
): void {
  if (value.kind !== "RecordLit") {
    errors.push({
      code: "E0201",
      kind: "type-mismatch",
      message:
        role === "seed"
          ? `The "route" slot takes a record of ${quotedFields([...ROUTE_SLOT_FIELDS])}, naming as many of them as the test needs`
          : `The "route" slot takes a record of ${quotedFields(NEEDED_ROUTE_FIELDS)}, naming every one of them`,
      pos: value.pos,
    });
    return;
  }
  if (role === "expected") {
    const written = new Set(value.fields.map((f) => f.name));
    for (const field of ROUTE_TYPE.fields) {
      if (written.has(field.name) || leavesOut(value, ROUTE_TYPE, field.name)) continue;
      errors.push({
        code: "E0214",
        kind: "missing-record-field",
        message:
          `Record literal is missing field "${field.name}" of type ${typeToString(field.type)}` +
          ' — an expected "route" is matched on every field, unlike a seed',
        pos: value.pos,
      });
    }
  }
  for (const f of value.fields) {
    const field = ROUTE_TYPE.fields.find((d) => d.name === f.name);
    if (field) {
      checkAgainst(f.value, field.type, sym, errors, ctx);
      continue;
    }
    errors.push({
      code: "E0108",
      kind: "undef-member",
      message:
        `The "route" slot has no field "${f.name}" ` + `(${quotedFields([...ROUTE_SLOT_FIELDS])})`,
      pos: f.pos,
    });
  }
}

export function checkSlot(
  slot: SlotDef,
  sym: SymbolTable,
  errors: KumikiError[],
  index: DefIndex,
  routeChain: RouteChainResolver,
): void {
  const reserved = RESERVED_SLOT_NAMES.get(slot.name);
  if (reserved !== undefined) {
    errors.push({
      code: "E0115",
      kind: "reserved-slot-name",
      message: `Slot "${slot.name}" collides with ${reserved}; reads of it never see this slot`,
      pos: slot.pos,
    });
  }
  checkValueName(slot.name, "slot", slot.pos, errors);
  resolveType(slot.type, sym, errors);
  checkNestedLowering(slot.type, `slot "${slot.name}"`, slot.pos, sym, errors);
  for (const ref of referencesIn(slot, index)) {
    if (ref.layer !== "slot") continue;
    errors.push({
      code: "E0304",
      kind: "derived-slot",
      message: `Slot "${slot.name}" reads slot "${ref.name}" in its initial value; derived slots are prohibited — compute it in a fn instead`,
      pos: ref.pos ?? slot.pos,
    });
  }
  for (const read of routeReadsIn(slot.init, sym)) {
    if (read.name !== "route") continue;
    errors.push({
      code: "E0304",
      kind: "derived-slot",
      message: routeInSlotInitMessage(slot.name, read.name),
      pos: read.pos,
    });
  }
  for (const hop of routeReachedThroughCalls(slot.init, sym, routeChain)) {
    errors.push({
      code: "E0304",
      kind: "derived-slot",
      message: routeInSlotInitMessage(slot.name, hop.name, hop.chain),
      pos: hop.pos,
    });
  }
  const ctx: Ctx = {
    kind: "slot-init",
    localBinds: new Set(),
    localTypes: new Map(),
    localBinders: new Map(),
    endedScopes: new Map(),
    nestedScopes: nestedScopes(slot.init),
  };
  declareFolds(slot.init, slot.type, sym);
  checkExpr(slot.init, sym, errors, ctx);
  checkAgainst(slot.init, slot.type, sym, errors, ctx);
}
