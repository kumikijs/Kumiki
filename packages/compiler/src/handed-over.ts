import type { EventPattern, NamedRef } from "./ast.ts";

/** The lifecycle events `app.http` raises for the status of a response. */
const STATUS_EVENT = /^app\.http-/;

/** What runs a reducer that a `confirm` names, by the answer it gets. */
export const ANSWER_EVENT = "confirm.answer";

/** What an event hands a reducer by position, which the reducer's trigger names. */
export type HandedOver = {
  /** The trigger without the names: `load.ok`, `app.http-401`. */
  readonly head: string;
  /** The names the trigger gives them, in order. `_` leaves one without a name. */
  readonly binds: readonly NamedRef[];
  /** The fields a test's `given.event` writes them as, in the same order. */
  readonly fields: readonly string[];
};

/**
 * What `on` hands over by position: an effect's result, the failure a status stands for, or the
 * value of the `confirm` that was answered.
 */
export function handedOver(on: EventPattern): HandedOver | undefined {
  if (on.kind === "EffectEvent") {
    const result = on.outcome === "err" ? "error" : "value";
    return { head: `${on.effect}.${on.outcome}`, binds: on.binds, fields: [result, "key"] };
  }
  if (on.kind !== "LifecycleEvent") return undefined;
  const { name: head, binds = [] } = on;
  if (STATUS_EVENT.test(head)) return { head, binds, fields: ["error", "effect"] };
  return head === ANSWER_EVENT ? { head, binds, fields: ["value"] } : undefined;
}

type LifecycleEvent = EventPattern & { kind: "LifecycleEvent" };

export function isStatusEvent(on: EventPattern): on is LifecycleEvent {
  return on.kind === "LifecycleEvent" && STATUS_EVENT.test(on.name);
}

export function isAnswerEvent(on: EventPattern): on is LifecycleEvent {
  return on.kind === "LifecycleEvent" && on.name === ANSWER_EVENT;
}

/** The trigger with a name for each value it hands over: `on=load.ok($value, $input)`. */
export function namingTrigger({ head, fields }: HandedOver): string {
  const names = fields.map((field) => `$${field === "key" ? "input" : field}`);
  return `on=${head}(${names.join(", ")})`;
}
