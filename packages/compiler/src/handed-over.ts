import type { EventPattern, NamedRef } from "./ast.ts";

/** The lifecycle events `app.http` raises for the status of a response. */
const STATUS_EVENT = /^app\.http-/;

/** What an event hands a reducer by position, which the reducer's trigger names. */
export type HandedOver = {
  /** The trigger without the names: `load.ok`, `app.http-401`. */
  readonly head: string;
  /** The names the trigger gives them, in order. `_` leaves one without a name. */
  readonly binds: readonly NamedRef[];
  /** The fields a test's `given.event` writes them as, in the same order. */
  readonly fields: readonly [string, string];
};

/** What `on` hands over by position: an effect's result, or the failure a status stands for. */
export function handedOver(on: EventPattern): HandedOver | undefined {
  if (on.kind === "EffectEvent") {
    const result = on.outcome === "err" ? "error" : "value";
    return { head: `${on.effect}.${on.outcome}`, binds: on.binds, fields: [result, "key"] };
  }
  if (!isStatusEvent(on)) return undefined;
  return { head: on.name, binds: on.binds ?? [], fields: ["error", "effect"] };
}

type LifecycleEvent = EventPattern & { kind: "LifecycleEvent" };

export function isStatusEvent(on: EventPattern): on is LifecycleEvent {
  return on.kind === "LifecycleEvent" && STATUS_EVENT.test(on.name);
}

/** The trigger with a name for each value it hands over: `on=load.ok($value, $input)`. */
export function namingTrigger({ head, fields: [first, second] }: HandedOver): string {
  return `on=${head}($${first}, $${second === "key" ? "input" : second})`;
}
