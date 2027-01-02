import type { EffectOutcome } from "@kumikijs/runtime";

export const UI_EVENTS = [
  "click",
  "submit",
  "change",
  "input",
  "focus",
  "blur",
  "key",
  "hover",
] as const;

export type UiEventKind = (typeof UI_EVENTS)[number];

export const APP_EVENTS = [
  "start",
  "stop",
  "error",
  "visible",
  "hidden",
  "online",
  "offline",
  "http-401",
  "http-403",
  "http-5xx",
] as const;

export const TILE_EVENTS = ["mount", "unmount"] as const;

export const ROUTE_EVENTS = ["enter", "leave", "error"] as const;

/** What an effect hands a reducer: each item of a stream, and the result that ends any effect. */
export const EFFECT_OUTCOMES: readonly EffectOutcome[] = ["item", "ok", "err"];

export function isOneOf<T extends string>(names: readonly T[], name: string): name is T {
  return (names as readonly string[]).includes(name);
}

/** The events one head names, and how `on=` refuses a name the head does not have. */
type HeadEvents = { readonly names: readonly string[]; readonly unknown: (name: string) => string };

/**
 * The events a trigger names under a head of its own: `ui.click`, `app.start`, `tile.mount`,
 * `route.enter`. `on=` and a test's `given.event.type` read them alike. A name under any other head
 * is an effect's outcome.
 */
export const HEAD_EVENTS: ReadonlyMap<string, HeadEvents> = new Map([
  ["ui", { names: UI_EVENTS, unknown: (name: string) => `Unknown ui event "${name}"` }],
  [
    "app",
    { names: APP_EVENTS, unknown: (name: string) => `Unknown app lifecycle event "app.${name}"` },
  ],
  [
    "tile",
    {
      names: TILE_EVENTS,
      unknown: (name: string) => `Unknown tile lifecycle event "tile.${name}"`,
    },
  ],
  [
    "route",
    {
      names: ROUTE_EVENTS,
      unknown: (name: string) => `Unknown route lifecycle event "route.${name}"`,
    },
  ],
]);
