import { isKeyChord, mayTake, pressOf, readKeyChord } from "@kumikijs/runtime/key-chord";
import type { EventPattern, Expr, Pos, ReducerDef, TestDef } from "../ast.ts";
import { BUILTIN_TILES } from "../builtins.ts";
import { HEAD_EVENTS } from "../event-names.ts";
import {
  type EventEffect,
  recordFieldsOf,
  reducersRunBy,
  targetNamed,
  testSections,
} from "../test-sections.ts";
import type { KumikiError, SymbolTable } from "./context.ts";
import { isEffect } from "./effect.ts";
import { wiresReducer } from "./tile-collect.ts";
import { undefinedTile } from "./undefined-name.ts";

/**
 * An event as a test's `type` and a trigger both name it: its head (`ui`, `app`, `tile`, `route`,
 * `timer`, or an effect's name), the event under that head, and the argument that is part of its
 * name — a tile event's tile, a route event's pattern — where one is written.
 */
type NamedEvent = { head: string; name?: string; arg?: string };

/**
 * A test's `given.event.type` and `target` are held to the triggers of the reducers the test hands
 * the event to: `type` to one of their events, and `target`, where one reducer runs on the event, to
 * what its trigger aims at. Neither field reaches the generated test, so the check is what keeps
 * what the test says true of the reducers it runs.
 */
export function checkEventTrigger(t: TestDef, sym: SymbolTable, errors: KumikiError[]): void {
  const reducers = reducersHandedEvent(t, sym);
  const event = testSections(t, t.testKind, "given").find((f) => f.section === "event")?.value;
  const fields = recordFieldsOf(event);
  const type = fields.find((f) => f.name === "type")?.value;
  let runOn = reducers;
  if (type !== undefined) {
    const written = eventOfType(type, sym);
    if (written === undefined) return;
    runOn = reducers.filter((r) => sameEvent(written, eventOfTrigger(r.on)));
    if (runOn.length === 0 && reducers.length > 0) {
      errors.push(typeMismatch(written, reducers, type.pos));
      return;
    }
  }
  const [reducer, ...others] = runOn;
  if (reducer === undefined || others.length > 0) return;
  const target = targetNamed(fields.find((f) => f.name === "target")?.value);
  const wrong = [
    target && targetError(reducer, target, type === undefined, sym),
    keyError(reducer, new Map(fields.map((f) => [f.name, f.value]))),
  ];
  errors.push(...wrong.filter((error) => error !== undefined));
}

const NO_MODIFIERS = { shift: false, ctrl: false, alt: false, meta: false };

/** A key handed to `reducer` that is none of those its trigger takes, where the test writes it out. */
function keyError(reducer: ReducerDef, fields: ReadonlyMap<string, Expr>): KumikiError | undefined {
  const { on } = reducer;
  const key = fields.get("key");
  if (on.kind !== "UiEvent" || on.keys === undefined || key?.kind !== "Str") return undefined;
  const chords = on.keys.map(({ text }) => readKeyChord(text)).filter(isKeyChord);
  const [first] = chords;
  if (first === undefined) return undefined;
  const press = { ...NO_MODIFIERS, code: "", key: key.value };
  for (const [name, value] of fields) {
    if (!Object.hasOwn(press, name)) continue;
    if (value.kind !== "Str" && value.kind !== "Bool") return undefined;
    Object.assign(press, { [name]: value.value });
  }
  if (mayTake(chords, press)) return undefined;
  const taken = pressOf(first, false);
  const write = [
    `key: ${JSON.stringify(taken.key)}`,
    ...Object.entries(taken).flatMap(([name, value]) => (value === true ? [`${name}: true`] : [])),
  ].join(", ");
  return {
    code: "E0716",
    kind: "test-event-mismatch",
    message:
      `The key this event has is not one that reducer "${reducer.name}" runs on, ` +
      `\`${triggerText(on)}\`: write \`${write}\`${chords.length > 1 ? ", or another of them" : ""}`,
    pos: key.pos,
  };
}

/**
 * The reducers a test hands its event to: a reducer-test's target, or each reducer a property-test's
 * invariant runs, in the order the invariant names them.
 */
function reducersHandedEvent(t: TestDef, sym: SymbolTable): ReducerDef[] {
  if (t.testKind === "reducer-test") {
    const reducer = sym.reducers.get(t.target ?? "");
    return reducer === undefined ? [] : [reducer];
  }
  if (t.testKind !== "property-test") return [];
  const runs = reducersRunBy(t.invariant, (name) => sym.fns.has(name));
  const named = runs.flatMap(({ reducer, args: [arg] }) =>
    reducer === undefined || arg === undefined ? [] : [{ reducer, at: arg.pos }],
  );
  // A chained `run-reducer(a).run-reducer(b)` is walked from `b`, the call around `a`.
  named.sort((x, y) => x.at.line - y.at.line || x.at.col - y.at.col);
  const names = new Set(named.map(({ reducer }) => reducer));
  return [...names].flatMap((name) => sym.reducers.get(name) ?? []);
}

function typeMismatch(written: NamedEvent, reducers: ReducerDef[], pos: Pos): KumikiError {
  const [only, ...others] = reducers;
  const message =
    only !== undefined && others.length === 0
      ? `\`type: ${typeText(written)}\` is not the event reducer "${only.name}" runs on, ` +
        `\`${triggerText(only.on)}\`: write \`type: ${typeText(eventOfTrigger(only.on))}\`, ` +
        "or leave `type` out"
      : `\`type: ${typeText(written)}\` matches none of the events the invariant's reducers run ` +
        `on (${reducers.map((r) => `"${r.name}" on \`${triggerText(r.on)}\``).join(", ")}): ` +
        "write one of them, or leave `type` out";
  return { code: "E0716", kind: "test-event-mismatch", message, pos };
}

/**
 * What is wrong with the `target` handed to `reducer`, if anything. A ui trigger takes the tile it
 * aims at, any tile for `_`, and a tile wired to run the reducer; a timer takes its `name=`. A tile
 * the program does not have is E0105 where a ui `type` reads `target` as one, so here only where
 * the test leaves `type` out.
 */
function targetError(
  reducer: ReducerDef,
  target: { name: string; pos: Pos },
  untyped: boolean,
  sym: SymbolTable,
): KumikiError | undefined {
  const { on } = reducer;
  const mismatch = (message: string): KumikiError => ({
    code: "E0716",
    kind: "test-event-mismatch",
    message,
    pos: target.pos,
  });
  if (on.kind === "UiEvent") {
    const aimed = on.selector.tile;
    if (!isTile(target.name, sym)) {
      return untyped ? undefinedTile(target.name, target.pos, sym, "any") : undefined;
    }
    if (aimed === "_" || aimed === target.name) return undefined;
    if (wiresReducer(target.name, on.ev, reducer.name, sym)) return undefined;
    return mismatch(
      `\`target: ${target.name}\` is not the tile reducer "${reducer.name}" runs on, ` +
        `\`${triggerText(on)}\`: write \`target: ${aimed}\`, or leave \`target\` out`,
    );
  }
  if (on.kind !== "TimerEvent" || on.name === target.name) return undefined;
  return mismatch(
    on.name === undefined
      ? `\`target: ${target.name}\` is not the timer reducer "${reducer.name}" runs on, ` +
          "which has no `name=`: leave `target` out"
      : `\`target: ${target.name}\` is not the timer reducer "${reducer.name}" runs on: ` +
          `write \`target: ${on.name}\`, or leave \`target\` out`,
  );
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
  if (!isEffect(effect.name, sym)) {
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
export function triggerText(on: EventPattern): string {
  if (on.kind !== "UiEvent") return typeText(eventOfTrigger(on));
  const id = on.selector.id === undefined ? "" : `#${on.selector.id}`;
  const keys = (on.keys ?? []).map(({ text }) => `, ${JSON.stringify(text)}`);
  return `ui.${on.ev}(${on.selector.tile}${id}${keys.join("")})`;
}
