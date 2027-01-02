import type { EventPattern, Program, ReducerDef } from "../ast.ts";
import { type HandedOver, handedOver, isAnswerEvent, namingTrigger } from "../handed-over.ts";
import type { DefIndex } from "../references.ts";
import { referencesIn } from "../references.ts";
import { RESERVED_BIND_NAMES } from "../reserved-binds.ts";
import { statusHandlersOf } from "../status-handlers.ts";
import type { SymbolTable, UnfilledBind } from "./context.ts";
import { triggerText } from "./test-event-trigger.ts";
import { collectHandlerReducers } from "./tile-collect.ts";

/** The names a reducer body may read off the payload it is called with. */
type PayloadBind = "$el" | "$event" | "$route";

/** The names each trigger's payload carries. */
export function triggerBinds(on: EventPattern): ReadonlySet<PayloadBind> {
  switch (on.kind) {
    case "UiEvent":
      return new Set(["$el", "$event"]);
    case "EffectEvent":
    case "TimerEvent":
      return new Set();
    case "LifecycleEvent":
      if (on.name === "app.error") return new Set(["$event"]);
      if (on.name.startsWith("route.error(")) return new Set(["$event", "$route"]);
      return new Set(on.name.startsWith("route.") ? ["$route"] : []);
  }
}

/** The reducers something other than their trigger calls. A link's prefetch targets are apart. */
export type ReducerCallers = {
  /** Named by a tile's handler prop, which hands over `$el` and `$event`. */
  readonly handler: ReadonlySet<string>;
  /** Named by a `confirm`'s `onYes` / `onNo`, which hands over the value of the `confirm` alone. */
  readonly confirm: ReadonlySet<string>;
  /** Named by `app.http` for a status. */
  readonly status: ReadonlySet<string>;
};

export function reducerCallers(program: Program, index: DefIndex): ReducerCallers {
  const handler = new Set<string>();
  const confirm = new Set<string>();
  const status = new Set<string>();
  for (const def of program.defs) {
    if (def.kind === "TileDef") collectHandlerReducers(def.body, handler);
    if (def.kind !== "ReducerDef" && def.kind !== "AppDef") continue;
    // The handlers of `app.http` are held to the call they get where the app names them.
    const handlers = statusHandlersOf(def.kind === "AppDef" ? def.http : undefined);
    const elsewhere = new Set(handlers.map(({ named }) => named.name));
    for (const { layer, name } of referencesIn(def, index)) {
      if (layer === "reducer") (elsewhere.has(name) ? status : confirm).add(name);
    }
  }
  return { handler, confirm, status };
}

/**
 * The names `r`'s body cannot rely on, each with the first caller that hands it none. A reducer a
 * link prefetches may read `$route` whatever its trigger, so `$route` is not held to that trigger.
 */
export function unfilledBinds(r: ReducerDef, sym: SymbolTable): ReadonlyMap<string, UnfilledBind> {
  const own = triggerBinds(r.on);
  const prefetched = sym.prefetchTargets.has(r.name);
  const handled = sym.reducerCallers.handler.has(r.name);
  const confirmed = sym.reducerCallers.confirm.has(r.name);
  const unfilled = new Map<string, UnfilledBind>();
  for (const name of ["$el", "$event"] as const) {
    if (!own.has(name)) unfilled.set(name, { message: ownTriggerMessage(name, r.on) });
    else if (confirmed) unfilled.set(name, { message: callerMessage(name, CONFIRM) });
    else if (prefetched) unfilled.set(name, { message: callerMessage(name, PREFETCH) });
  }
  if (!own.has("$route") && !prefetched) {
    unfilled.set("$route", { message: ROUTE_OUT_OF_SCOPE });
  } else if (handled || confirmed) {
    const said = callerMessage("$route", handled ? HANDLER : CONFIRM);
    unfilled.set(
      "$route",
      prefetched
        ? { message: `${said}. ${GIVE_IT_ITS_OWN}`, prefetched }
        : { message: `${said}. ${READ_THE_SLOT}` },
    );
  }
  return unfilled;
}

/** The names `r`'s trigger gives what it hands over that a caller of `r` by its name leaves empty. */
export function unfilledValues(r: ReducerDef, sym: SymbolTable): ReadonlyMap<string, UnfilledBind> {
  const handed = handedOver(r.on);
  const caller = callerWithout(r, sym);
  if (handed === undefined || caller === undefined) return new Map();
  const named = handed.binds.filter(({ name }) => name !== "_" && !RESERVED_BIND_NAMES.has(name));
  return new Map(
    named.map(({ name }) => [name, { message: valueMessage(name, handed, caller) }] as const),
  );
}

/** What calls `r` by its name and hands it none of what its trigger hands over by position. */
function callerWithout({ name, on }: ReducerDef, sym: SymbolTable): string | undefined {
  const { handler, confirm, status } = sym.reducerCallers;
  if (handler.has(name)) return HANDLER;
  if (sym.prefetchTargets.has(name)) return PREFETCH;
  // A confirm hands over the value of an answer, and a status the failure that a result holds.
  if (isAnswerEvent(on)) return status.has(name) ? STATUS : undefined;
  return confirm.has(name) ? CONFIRM : undefined;
}

const HANDLER = "a tile's handler prop";
const CONFIRM = "a `confirm` that names it";
const PREFETCH = "a link's `prefetch`";
const STATUS = "`app.http`";

const GIVE_IT_ITS_OWN =
  "Name a reducer of its own there: a link prefetches this one too, with the route the link " +
  'goes to, which the "route" slot does not hold until the visitor is on it';

const READ_THE_SLOT = `Read the "route" slot instead — it holds the current route and is in scope everywhere`;

const ROUTE_OUT_OF_SCOPE =
  `"$route" is only bound in a route.enter / route.leave / route.error reducer ` +
  `and in a link's prefetch target; nothing binds one here, so every field off ` +
  `it reads undefined. ${READ_THE_SLOT}`;

const CARRIED = {
  $el: "the props of the tile a ui event fired on",
  $event: "the payload of a ui event, an app.error or a route.error",
  $route: "the route of a route event",
} as const;

function ownTriggerMessage(name: "$el" | "$event", on: EventPattern): string {
  const handed = handedOver(on);
  const remedy = handed
    ? `Name what it hands over in the trigger: ${namingTrigger(handed)}`
    : "Read a slot instead";
  return (
    `"${name}" is ${CARRIED[name]}, and \`${triggerText(on)}\` carries none, ` +
    `so every field off it reads undefined. ${remedy}`
  );
}

function valueMessage(name: string, { head }: HandedOver, caller: string): string {
  return (
    `"${name}" is what \`${head}\` hands over, and ${caller} calls this reducer without it, ` +
    "so it then reads undefined. Name a reducer of its own there"
  );
}

function callerMessage(name: PayloadBind, caller: string): string {
  return (
    `"${name}" is ${CARRIED[name]}, and ${caller} calls this reducer without one, ` +
    "so every field off it then reads undefined"
  );
}
