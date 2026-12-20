import type { EventPattern, Expr, ReducerDef, TestDef } from "../ast.ts";
import { BUILTIN_TILES } from "../builtins.ts";
import { BUILTIN_EFFECTS } from "../capabilities.ts";
import { HEAD_EVENTS } from "../event-names.ts";
import {
  type EventEffect,
  recordFieldsOf,
  reducersRunBy,
  targetNamed,
  testSections,
} from "../test-sections.ts";
import type { KumikiError, SymbolTable } from "./context.ts";

/**
 * An event as a test's `type` and a trigger both name it: its head (`ui`, `app`, `tile`, `route`,
 * `timer`, or an effect's name), the event under that head, and the argument that is part of its
 * name — a tile event's tile, a route event's pattern — where one is written.
 */
type NamedEvent = { head: string; name?: string; arg?: string };

/**
 * A test's `given.event.type` and `target` are held to the trigger of the reducer the test hands
 * the event to: the same event, and for a ui event the tile the trigger aims at. Neither reaches
 * the generated test, so the check is what keeps what the test says true of the reducer it runs.
 */
export function checkEventTrigger(t: TestDef, sym: SymbolTable, errors: KumikiError[]): void {
  const reducer = soleReducerRunOn(t, sym);
  if (reducer === undefined) return;
  const event = testSections(t, t.testKind, "given").find((f) => f.section === "event")?.value;
  const fields = recordFieldsOf(event);
  const type = fields.find((f) => f.name === "type")?.value;
  const written = type === undefined ? undefined : eventOfType(type, sym);
  if (type === undefined || written === undefined) return;
  const trigger = eventOfTrigger(reducer.on);
  if (!sameEvent(written, trigger)) {
    errors.push({
      code: "E0716",
      kind: "test-event-mismatch",
      message:
        `\`type: ${typeText(written)}\` is not the event reducer "${reducer.name}" runs on, ` +
        `\`${triggerText(reducer.on)}\`: write \`type: ${typeText(trigger)}\`, or leave \`type\` out`,
      pos: type.pos,
    });
    return;
  }
  // `ui.click(_)` is aimed at any tile.
  if (reducer.on.kind !== "UiEvent" || reducer.on.selector.tile === "_") return;
  const tile = targetNamed(fields.find((f) => f.name === "target")?.value);
  if (tile === undefined || !isTile(tile.name, sym) || tile.name === reducer.on.selector.tile) {
    return;
  }
  errors.push({
    code: "E0716",
    kind: "test-event-mismatch",
    message:
      `\`target: ${tile.name}\` is not the tile reducer "${reducer.name}" runs on, ` +
      `\`${triggerText(reducer.on)}\`: write \`target: ${reducer.on.selector.tile}\`, ` +
      "or leave `target` out",
    pos: tile.pos,
  });
}

/**
 * The one reducer a test hands its event to: a reducer-test's target, or the reducer a
 * property-test's invariant runs when it runs only one. An invariant that runs several, or none,
 * holds the event to no trigger.
 */
function soleReducerRunOn(t: TestDef, sym: SymbolTable): ReducerDef | undefined {
  if (t.testKind === "reducer-test") return sym.reducers.get(t.target ?? "");
  if (t.testKind !== "property-test") return undefined;
  const runs = reducersRunBy(t.invariant, (name) => sym.fns.has(name));
  const run = new Set(runs.flatMap(({ reducer }) => reducer ?? []));
  const [only] = run;
  return run.size === 1 && only !== undefined ? sym.reducers.get(only) : undefined;
}

/**
 * The event a `type` names, or `undefined` where it names none to hold: an expression that is no
 * event (`null`, a wildcard), and an event whose own names do not resolve, which is reported there.
 * A tile event's tile resolves only to a tile the program defines, as its trigger's does.
 */
function eventOfType(type: Expr, sym: SymbolTable): NamedEvent | undefined {
  // `timer` is the one event the parser reads as a bare name.
  if (type.kind === "Ref" && type.name === "timer") return { head: "timer" };
  if (type.kind === "FieldAccess" && type.base.kind === "Ref") {
    const event = { head: type.base.name, name: type.field };
    if (HEAD_EVENTS.has(event.head)) return event;
    const effect = { name: event.head, outcome: type.field, pos: type.base.pos };
    return eventEffectError(effect, sym) === undefined ? event : undefined;
  }
  if (type.kind !== "MethodCall" || type.receiver.kind !== "Ref") return undefined;
  const [arg] = type.args;
  if (type.receiver.name === "tile" && arg?.kind === "Ref") {
    return sym.tiles.has(arg.name) ? { head: "tile", name: type.method, arg: arg.name } : undefined;
  }
  if (type.receiver.name === "route" && arg?.kind === "Str") {
    return { head: "route", name: type.method, arg: JSON.stringify(arg.value) };
  }
  return undefined;
}

/**
 * Why an effect outcome's `type` is outside the trigger's vocabulary: an effect neither declared nor
 * standard, or an outcome other than `ok` / `err`.
 */
export function eventEffectError(effect: EventEffect, sym: SymbolTable): KumikiError | undefined {
  if (!sym.effects.has(effect.name) && !BUILTIN_EFFECTS.has(effect.name)) {
    return {
      code: "E0104",
      kind: "undef-effect",
      message: `Reference to undefined effect "${effect.name}"`,
      pos: effect.pos,
    };
  }
  if (effect.outcome === "ok" || effect.outcome === "err") return undefined;
  return {
    code: "E0108",
    kind: "undef-member",
    message:
      `Effect "${effect.name}" has no outcome "${effect.outcome}": its result is ` +
      `${effect.name}.ok or ${effect.name}.err`,
    pos: effect.pos,
  };
}

/** A tile a ui event's `target` may name: one the program defines, or a built-in one. */
function isTile(name: string, sym: SymbolTable): boolean {
  return sym.tiles.has(name) || BUILTIN_TILES.has(name);
}

function eventOfTrigger(on: EventPattern): NamedEvent {
  switch (on.kind) {
    case "UiEvent":
      return { head: "ui", name: on.ev };
    case "EffectEvent":
      return { head: on.effect, name: on.outcome };
    case "TimerEvent":
      return { head: "timer" };
    case "LifecycleEvent": {
      if (on.tileTarget) {
        return { head: "tile", name: afterDot(on.tileTarget.event), arg: on.tileTarget.name };
      }
      if (on.routePattern) {
        const { event, pattern } = on.routePattern;
        return { head: "route", name: afterDot(event), arg: JSON.stringify(pattern) };
      }
      const [head = on.name, ...name] = on.name.split(".");
      return { head, name: name.join(".") };
    }
  }
}

function afterDot(event: string): string {
  return event.slice(event.indexOf(".") + 1);
}

/** The same event, where an argument the test leaves out matches any the trigger names. */
function sameEvent(written: NamedEvent, trigger: NamedEvent): boolean {
  return (
    written.head === trigger.head &&
    written.name === trigger.name &&
    (written.arg === undefined || written.arg === trigger.arg)
  );
}

/** The event as a test's `type` writes it. */
function typeText(e: NamedEvent): string {
  const named = e.name === undefined ? e.head : `${e.head}.${e.name}`;
  return e.arg === undefined ? named : `${named}(${e.arg})`;
}

/** The trigger as `on=` writes it, without an effect outcome's binds or a timer's arguments. */
function triggerText(on: EventPattern): string {
  if (on.kind !== "UiEvent") return typeText(eventOfTrigger(on));
  const id = on.selector.id === undefined ? "" : `#${on.selector.id}`;
  return `ui.${on.ev}(${on.selector.tile}${id})`;
}
