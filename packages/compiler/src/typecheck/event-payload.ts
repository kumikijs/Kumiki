import { isOpaque, unknownType } from "../assignable.ts";
import type { EventPattern, Pos, ReducerDef, TileExpr, TypeExpr, UiEventKind } from "../ast.ts";
import { didYouMean, type Meant, meantBy } from "../other-names.ts";
import { placeOf } from "../program-files.ts";
import { liftForHandler } from "../ui-lifts.ts";
import { type Ctx, type KumikiError, propOf, type SymbolTable } from "./context.ts";
import { commonType, container, inferType, isPrimNamed, prim } from "./infer.ts";
import { triggerText } from "./test-event-trigger.ts";
import type { ElValues, TileElement } from "./tile-elements.ts";
import { optionValueTypes } from "./tile-props.ts";

type Call = TileExpr & { kind: "TileCall" };

/** What a `ui.*` event hands a reducer, as `$el` and as `$event` alike. */
export type UiPayload = {
  /** The fields every element the event may come from hands over. */
  readonly type: TypeExpr & { kind: "TypeRecord" };
  /** The fields only some of them hand over, each with an element that does not. */
  readonly partial: ReadonlyMap<string, { readonly type: TypeExpr; readonly lacking: Call }>;
};

/** A `ui.*` trigger, with what it hands over. */
export type UiEvent = { readonly on: EventPattern; readonly payload: UiPayload };

/** An element an event may come from. `ev` is `undefined` for a handler no `ui.*` event has. */
type Source = { readonly element: TileElement; readonly ev: UiEventKind | undefined };

type HandedOver = ReadonlyMap<string, { readonly type: TypeExpr | null; readonly always: boolean }>;

/**
 * What the reducer's `ui.*` trigger and the handler props that name it hand over, or `null` where
 * no element does or the elements are not known.
 */
export function uiPayload(r: ReducerDef, sym: SymbolTable): UiPayload | null {
  if (r.on.kind !== "UiEvent") return null;
  const { ev, selector } = r.on;
  const subscribed = selector.tile === "_" ? [] : sym.elements.subscribed(selector.tile, ev);
  if (subscribed === undefined) return null;
  const sources: Source[] = [
    ...subscribed.map((element) => ({ element, ev })),
    ...sym.elements.wired(r.name).map(({ element, handler }) => ({
      element,
      ev: liftForHandler(handler)?.ev,
    })),
  ];
  const handed = sources.flatMap(({ element, ev }) => {
    const fields = handedOver(element, ev, selector.id, sym);
    return fields === null ? [] : [{ call: element.call, fields }];
  });
  if (handed.length === 0) return null;
  const fields: { name: string; type: TypeExpr; pos: Pos }[] = [];
  const partial = new Map<string, { type: TypeExpr; lacking: Call }>();
  for (const name of new Set(handed.flatMap(({ fields }) => [...fields.keys()]))) {
    const given = handed.flatMap(({ fields }) => fields.get(name) ?? []);
    const common = commonType(
      given.map((f) => f.type),
      sym,
    );
    const type = common ?? unknownType(r.on.pos);
    const lacking = handed.find(({ fields }) => fields.get(name)?.always !== true);
    if (lacking === undefined) fields.push({ name, type, pos: r.on.pos });
    else partial.set(name, { type, lacking: lacking.call });
  }
  return { type: { kind: "TypeRecord", fields, pos: r.on.pos }, partial };
}

/** What `element` hands over on `ev`, or `null` where the selector's `id` is not one of its own. */
function handedOver(
  element: TileElement,
  ev: UiEventKind | undefined,
  id: string | undefined,
  sym: SymbolTable,
): HandedOver | null {
  const ways = [...element.written].flatMap(([writtenId, fields]) =>
    id === undefined || writtenId === null || writtenId === id ? [fields] : [],
  );
  if (ways.length === 0) return null;
  const out = new Map<string, { type: TypeExpr | null; always: boolean }>();
  for (const name of new Set(ways.flatMap((fields) => [...fields.keys()]))) {
    const written = ways.flatMap((fields) => fields.get(name) ?? []);
    out.set(name, {
      type: commonType(
        written.map((w) => writtenType(w, sym)),
        sym,
      ),
      always: written.length === ways.length && written.every((w) => w.always),
    });
  }
  // What the event says replaces what the tile is written with.
  for (const [name, type] of ev === undefined ? [] : eventFields(ev, element.call, sym)) {
    out.set(name, { type, always: true });
  }
  return out;
}

function writtenType(written: ElValues, sym: SymbolTable): TypeExpr | null {
  const types = [...written.values].map(([value, call]) => {
    const scope = sym.callScopes.get(call);
    return scope === undefined ? null : inferType(value, sym, scope);
  });
  return commonType(types, sym);
}

/** What `ev` adds to the props of the builtin `call` it fires on. */
function eventFields(
  ev: UiEventKind,
  call: Call,
  sym: SymbolTable,
): readonly (readonly [name: string, type: TypeExpr | null])[] {
  const { pos } = call;
  const scope = sym.callScopes.get(call);
  if (ev === "key")
    return [
      ["key", prim("Text", pos)],
      ["code", prim("Text", pos)],
    ] as const;
  if (ev === "input") return [["value", prim("Text", pos)]];
  if (ev !== "change") return [];
  switch (call.name) {
    case "check":
    case "radio":
    case "switch":
      return [["checked", prim("Bool", pos)]];
    case "select":
      return [["value", scope ? selectedType(call, sym, scope) : null]];
    case "slider":
      return [["value", scope ? slidType(call, sym, scope) : null]];
    case "input":
      return scope ? inputChange(call, scope) : [["value", null]];
    default:
      return [["value", prim("Text", pos)]];
  }
}

function inputChange(call: Call, scope: Ctx): readonly (readonly [string, TypeExpr | null])[] {
  const type = propOf(call, "type", scope)?.value;
  const files = container("List", [prim("File", call.pos)], call.pos);
  if (type?.kind === "Str" && type.value === "file") return [["files", files]];
  if (type === undefined || type.kind === "Str") return [["value", prim("Text", call.pos)]];
  // A field whose kind is computed hands over one or the other.
  return [
    ["value", null],
    ["files", null],
  ];
}

/** The value of the option chosen, which is what a `bind=` takes as well. */
function selectedType(call: Call, sym: SymbolTable, scope: Ctx): TypeExpr | null {
  const options = propOf(call, "options", scope)?.value;
  const types = options ? optionValueTypes(options, sym, scope) : [];
  const bind = propOf(call, "bind", scope)?.value;
  return commonType(types, sym) ?? (bind ? inferType(bind, sym, scope) : null);
}

/** A slider moves from its `min` by its `step`, so it is at an `Int` only where both are. */
function slidType(call: Call, sym: SymbolTable, scope: Ctx): TypeExpr | null {
  const scale = ["min", "step"].flatMap((name) => {
    const value = propOf(call, name, scope)?.value;
    return value === undefined ? [] : [inferType(value, sym, scope)];
  });
  if (scale.some((type) => isOpaque(type, sym))) return null;
  const whole = scale.every((type) => isPrimNamed(type, sym, "Int"));
  return prim(whole ? "Int" : "Float", call.pos);
}

/** E0108 for a field the event does not hand over, or hands over from some of its elements only. */
export function payloadFieldError(
  bind: string,
  field: string,
  { on, payload }: UiEvent,
  pos: Pos,
  namePos: Pos | undefined,
): KumikiError {
  const head = { code: "E0108", kind: "undef-member", pos };
  const partial = payload.partial.get(field);
  if (partial !== undefined) {
    const message =
      `"${bind}" has no field "${field}" where the event comes from the ${partial.lacking.name} at ` +
      `${placeOf(partial.lacking.pos)}, which writes none: write "${field}" on it as well, or ` +
      "subscribe to a tile whose every element does";
    return { ...head, message };
  }
  const { names } = meantField(field, payload);
  return {
    ...head,
    message: `"${bind}" has no field "${field}"${handsOver(field, on, payload)}`,
    ...(names.length > 0
      ? { didYouMean: names, ...(namePos === undefined ? {} : { namePos }) }
      : {}),
  };
}

const meantField = (field: string, payload: UiPayload): Meant =>
  meantBy(
    field,
    "member",
    everyField(payload).map((f) => f.name),
  );

/** The end of a message that `field` is none of the fields the event hands over: the nearest, and all of them. */
export function handsOver(field: string, on: EventPattern, payload: UiPayload): string {
  const hint = didYouMean(meantField(field, payload)) || ".";
  const names = payload.type.fields.map((f) => `"${f.name}"`);
  const all =
    names.length < 2
      ? (names[0] ?? "no field")
      : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${hint} \`${triggerText(on)}\` hands over ${all} (see docs/spec/stdlib.md)`;
}

/** Every field some element of the event hands over. */
export function everyField(payload: UiPayload): (TypeExpr & { kind: "TypeRecord" })["fields"] {
  const { fields, pos } = payload.type;
  return [...fields, ...[...payload.partial].map(([name, { type }]) => ({ name, type, pos }))];
}
