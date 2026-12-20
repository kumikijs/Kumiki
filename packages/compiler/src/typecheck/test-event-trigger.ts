import type { EventPattern, Expr, ReducerDef, TestDef } from "../ast.ts";
import { RUN_REDUCER } from "../builtin-calls.ts";
import { BUILTIN_TILES } from "../builtins.ts";
import { BUILTIN_EFFECTS } from "../capabilities.ts";
import { recordFieldsOf, testSections } from "../test-sections.ts";
import { isBuiltinCall, type KumikiError, type SymbolTable } from "./context.ts";
import { walkExpr } from "./expr-walk.ts";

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
  if (reducer.on.kind !== "UiEvent") return;
  const target = fields.find((f) => f.name === "target")?.value;
  const tile = target === undefined ? undefined : tileNamed(target, sym);
  if (target === undefined || tile === undefined || tile === reducer.on.selector.tile) return;
  errors.push({
    code: "E0716",
    kind: "test-event-mismatch",
    message:
      `\`target: ${tile}\` is not the tile reducer "${reducer.name}" runs on, ` +
      `\`${triggerText(reducer.on)}\`: write \`target: ${reducer.on.selector.tile}\`, ` +
      "or leave `target` out",
    pos: target.pos,
  });
}

/**
 * The one reducer a test hands its event to: a reducer-test's target, or the reducer a
 * property-test's invariant runs when it runs only one. An invariant that runs several, or none,
 * holds the event to no trigger.
 */
function soleReducerRunOn(t: TestDef, sym: SymbolTable): ReducerDef | undefined {
  if (t.testKind === "reducer-test") return sym.reducers.get(t.target ?? "");
  if (t.testKind !== "property-test" || !isBuiltinCall(RUN_REDUCER, sym)) return undefined;
  const run = new Set<string>();
  walkExpr(t.invariant, (n) => {
    const runs =
      (n.kind === "Call" && n.callee === RUN_REDUCER) ||
      (n.kind === "MethodCall" && n.method === RUN_REDUCER);
    const arg = runs && n.args.length === 1 ? n.args[0] : undefined;
    if (arg?.kind === "Ref" || arg?.kind === "Variant") run.add(arg.name);
  });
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
  if (type.kind === "Ref") return { head: "timer" };
  if (type.kind === "FieldAccess" && type.base.kind === "Ref") {
    const head = type.base.name;
    if (isEventHead(head)) return { head, name: type.field };
    const resolves = sym.effects.has(head) || BUILTIN_EFFECTS.has(head);
    return resolves && (type.field === "ok" || type.field === "err")
      ? { head, name: type.field }
      : undefined;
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

function isEventHead(head: string): boolean {
  return head === "ui" || head === "app" || head === "tile" || head === "route";
}

/** The tile a ui event's `target` names: one the program defines, or a built-in one. */
function tileNamed(e: Expr, sym: SymbolTable): string | undefined {
  if (e.kind !== "Ref" && e.kind !== "Variant") return undefined;
  return sym.tiles.has(e.name) || BUILTIN_TILES.has(e.name) ? e.name : undefined;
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

/** The trigger as `on=` writes it, without the binds an effect's outcome or a timer's interval. */
function triggerText(on: EventPattern): string {
  if (on.kind !== "UiEvent") return typeText(eventOfTrigger(on));
  const id = on.selector.id === undefined ? "" : `#${on.selector.id}`;
  return `ui.${on.ev}(${on.selector.tile}${id})`;
}
