import type { Expr, TileExpr, UiEventKind } from "./ast.ts";
import { CHILD_RENDERING_BUILTINS } from "./builtins.ts";

export type UiLift = {
  readonly ev: UiEventKind;
  readonly handler: string;
  readonly tiles: ReadonlySet<string> | null;
  /**
   * Kinds left out of `tiles` whose element fires `ev` but whose renderer never calls `handler`,
   * each mapped to the verb phrase W0212 and W0213 print after "its renderer". A kind named
   * neither here nor in `WRAPPED_KIND` gets no clause of its own unless the row sets
   * `everyElementFires`, bar a `route-outlet` a route fills, of which W0212 says what the outlet
   * shows. Where no kind gets a clause, W0212 says no descendant fires `ev`.
   */
  readonly firesUnheard?: Readonly<Record<string, string>>;
  /**
   * Every element fires `ev`, so a kind left out of `tiles` is left out only because its renderer
   * never calls `handler`.
   */
  readonly everyElementFires?: true;
};

const FOCUSABLE_ROOT = [
  "input",
  "textarea",
  "button",
  "select",
  "slider",
  "editable",
  "link",
  "video",
] as const;

// The runtime's listeners sit on `wrapper`, which is the `focused` element itself only for a
// `scroll`: Chromium puts an overflowing `<div style="overflow: auto">` that holds nothing
// focusable in the tab order. A wrapper that holds children also hears every bubbling event from
// the tiles inside it, and a control there already carries the lifted listener, so one on the
// wrapper as well would run the reducer twice for a key pressed in it.
const WRAPPED_KIND = {
  check: { wrapper: "label", focused: "input" },
  radio: { wrapper: "label", focused: "input" },
  switch: { wrapper: "label", focused: "input" },
  details: { wrapper: "details", focused: "summary" },
  scroll: { wrapper: "div", focused: "div" },
} as const satisfies Record<string, { wrapper: string; focused: string }>;

type WrappedKind = keyof typeof WRAPPED_KIND;

/**
 * The kinds that take focus, or put an element that does inside theirs, unless `disabled`. A scroll
 * holding one is out of the tab order, and nothing in the app focuses its `<div>`.
 */
export const KEEPS_SCROLL_UNFOCUSED: ReadonlySet<string> = new Set([
  ...FOCUSABLE_ROOT,
  ...Object.entries(WRAPPED_KIND).flatMap(([kind, at]) =>
    at.wrapper === at.focused ? [] : [kind],
  ),
]);

function isWrapped(kind: string): kind is WrappedKind {
  return Object.hasOwn(WRAPPED_KIND, kind);
}

// The focus-dependent events the runtime listens for on the element a renderer returned, and
// whether each bubbles from a wrapped kind's focused element to its wrapper.
const ROOT_LISTENED_BUBBLES = { key: true, focus: false, blur: false } as const;

type RootListened = keyof typeof ROOT_LISTENED_BUBBLES;

function isRootListened(ev: UiEventKind): ev is RootListened {
  return Object.hasOwn(ROOT_LISTENED_BUBBLES, ev);
}

function wrapperHears(ev: RootListened, kind: WrappedKind): boolean {
  if (ROOT_LISTENED_BUBBLES[ev]) return !CHILD_RENDERING_BUILTINS.has(kind);
  const { wrapper, focused } = WRAPPED_KIND[kind];
  return wrapper === focused;
}

function rootListenedTiles(ev: RootListened): ReadonlySet<string> {
  const wrapped = Object.keys(WRAPPED_KIND).filter((k) => isWrapped(k) && wrapperHears(ev, k));
  return new Set([...FOCUSABLE_ROOT, ...wrapped]);
}

/** The kinds that take focus or put an element of their own that does inside theirs. */
export const TAKES_FOCUS: ReadonlySet<string> = new Set([
  ...FOCUSABLE_ROOT,
  ...Object.keys(WRAPPED_KIND),
]);

/** The surfaces that take the focus as they open, whatever they are written with. */
export const SURFACES: ReadonlySet<string> = new Set(["modal", "drawer", "popover"]);

/** Whether the element of a `kind` takes the focus by a `tab-stop` alone, and is what has it then. */
export const isMadeFocusable = (kind: string): boolean =>
  kind === "scroll" || !(TAKES_FOCUS.has(kind) || SURFACES.has(kind));

// An outlet's element holds the tile its route names, which is not one of its written children.
const OUTLET = "route-outlet";

/**
 * How `ev` reaches a handler attached to the element a tile produced: `bubbling` from whatever
 * takes focus inside it, or `at-target`, on that element alone. `undefined` for an event that
 * does not depend on focus.
 */
export function focusReach(ev: UiEventKind): "bubbling" | "at-target" | undefined {
  if (!isRootListened(ev)) return undefined;
  return ROOT_LISTENED_BUBBLES[ev] ? "bubbling" : "at-target";
}

/** Of `kinds`, those that take no focus themselves, sorted. */
function unfocusable(kinds: Iterable<string>): string[] {
  return [...kinds].filter((k) => !TAKES_FOCUS.has(k)).sort();
}

/** Whether something in a tree of `kinds` may take focus: one of them, or the tile an outlet shows. */
export function mayHoldFocus(kinds: ReadonlySet<string>): boolean {
  return kinds.has(OUTLET) || unfocusable(kinds).length < kinds.size;
}

export type WrappedUnreached = {
  readonly kinds: string[];
  readonly wrapper: string;
  readonly focused: string;
  readonly bubbles: boolean;
  readonly handler: string;
};

export function wrappedUnreached(ev: UiEventKind, kinds: Iterable<string>): WrappedUnreached[] {
  const handler = UI_LIFTS.find((l) => l.ev === ev)?.handler;
  if (!isRootListened(ev) || handler === undefined) return [];
  const groups = new Map<string, WrappedUnreached>();
  for (const kind of [...kinds].sort()) {
    if (!isWrapped(kind) || wrapperHears(ev, kind)) continue;
    const { wrapper, focused } = WRAPPED_KIND[kind];
    const at = `${wrapper} ${focused}`;
    const group = groups.get(at) ?? {
      kinds: [],
      wrapper,
      focused,
      bubbles: ROOT_LISTENED_BUBBLES[ev],
      handler,
    };
    group.kinds.push(kind);
    groups.set(at, group);
  }
  return [...groups.values()];
}

// A group whose `ev` bubbles is left out: its wrapper does receive the event,
// so a handler written there runs (`details(onKeyDown=r)`), although no
// selector lifts a listener onto it.
export function wrapperNeverReceives(ev: UiEventKind, kinds: Iterable<string>): WrappedUnreached[] {
  return wrappedUnreached(ev, kinds).filter((g) => !g.bubbles);
}

// Grouped by this exact text into one clause, so the four kinds share the constant.
const LISTENS_FOR_CHANGE = 'listens for "change" instead';

export const UI_LIFTS: ReadonlyArray<UiLift> = [
  {
    ev: "click",
    handler: "onClick",
    tiles: new Set(["button", "check", "switch", "radio"]),
    firesUnheard: { link: "listens for it only to navigate" },
    everyElementFires: true,
  },
  { ev: "submit", handler: "onSubmit", tiles: new Set(["form"]) },
  {
    ev: "change",
    handler: "onChange",
    tiles: new Set(["select", "input", "textarea", "check", "radio", "switch", "slider"]),
  },
  {
    ev: "input",
    handler: "onInput",
    tiles: new Set(["input", "textarea", "editable"]),
    firesUnheard: {
      slider: "listens for it only to write the bind",
      check: LISTENS_FOR_CHANGE,
      radio: LISTENS_FOR_CHANGE,
      switch: LISTENS_FOR_CHANGE,
      select: LISTENS_FOR_CHANGE,
    },
  },
  { ev: "key", handler: "onKeyDown", tiles: rootListenedTiles("key") },
  { ev: "hover", handler: "onMouseEnter", tiles: null },
  { ev: "focus", handler: "onFocus", tiles: rootListenedTiles("focus") },
  { ev: "blur", handler: "onBlur", tiles: rootListenedTiles("blur") },
];

function unheardReason(lift: UiLift, kind: string): string | null {
  if (lift.tiles === null || lift.tiles.has(kind)) return null;
  const record = lift.firesUnheard ?? {};
  const instead = Object.hasOwn(record, kind) ? record[kind] : undefined;
  if (instead !== undefined) return `${instead}, never calling ${lift.handler}`;
  return lift.everyElementFires ? `never calls ${lift.handler}` : null;
}

export function firesUnheardIn(
  ev: UiEventKind,
  kinds: Iterable<string>,
): Array<{ readonly kinds: string[]; readonly reason: string }> {
  const lift = UI_LIFTS.find((l) => l.ev === ev);
  if (lift === undefined) return [];
  const byReason = new Map<string, string[]>();
  for (const kind of [...kinds].sort()) {
    const reason = unheardReason(lift, kind);
    if (reason === null) continue;
    byReason.set(reason, [...(byReason.get(reason) ?? []), kind]);
  }
  return [...byReason].map(([reason, grouped]) => ({ kinds: grouped, reason }));
}

// W0212 and W0213 both give these as their reason, each passing every kind it found, so the two
// say the same of a kind.
export function firesUnheardClauses(ev: UiEventKind, kinds: Iterable<string>): string[] {
  return firesUnheardIn(ev, kinds).map(
    (g) => `${kindsPhrase(g.kinds)} fires "${ev}", and its renderer ${g.reason}`,
  );
}

export function kindsPhrase(kinds: readonly string[]): string {
  const named = kinds.join(" / ");
  return `${/^[aeiou]/.test(named) ? "an" : "a"} ${named}`;
}

export function wrappedClause(ev: UiEventKind, g: WrappedUnreached): string {
  const kinds = kindsPhrase(g.kinds);
  if (!g.bubbles) {
    return (
      `the runtime listens for "${ev}" on ${kinds}'s <${g.wrapper}>, ` +
      `and the "${ev}" its <${g.focused}> fires does not bubble to the <${g.wrapper}>`
    );
  }
  const self = g.wrapper === g.focused;
  const on = self ? `its <${g.wrapper}>` : `the <${g.wrapper}> around its <${g.focused}>`;
  const holding = self ? "inside it" : "in its panel";
  return (
    `${kinds} takes no "${ev}" listener on ${on}, ` +
    `since a control ${holding} takes the subscription instead — ` +
    `write ${g.handler}= on the ${g.kinds.join(" / ")} to hear a "${ev}" on its <${g.focused}>`
  );
}

/** W0213's clauses for the kinds that take no focus: one for the containers, one for the rest. */
export function unfocusableClauses(ev: UiEventKind, kinds: Iterable<string>): string[] {
  const none = unfocusable(kinds);
  const holdsTiles = (k: string) => CHILD_RENDERING_BUILTINS.has(k) || k === OUTLET;
  const containers = none.filter(holdsTiles);
  const leaves = none.filter((k) => !holdsTiles(k));
  const inside = `, and the "${ev}" of a tile inside it does not bubble to it`;
  return [
    ...(containers.length === 0 ? [] : [`${kindsPhrase(containers)} takes no focus${inside}`]),
    ...(leaves.length === 0 ? [] : [`${kindsPhrase(leaves)} takes no focus`]),
  ];
}

/** W0212's clause for a scroll whose content takes focus, which leaves its `<div>` out of the tab order. */
export function unfocusedScrollClause(ev: UiEventKind): string {
  const { wrapper } = WRAPPED_KIND.scroll;
  return (
    `the runtime listens for "${ev}" on a scroll's <${wrapper}>, which is out of the tab order ` +
    `while it holds an element that takes focus, and the "${ev}" fired inside it does not bubble ` +
    `to the <${wrapper}>`
  );
}

/** Derived view for the W0212 typecheck — keyed by ui-kind. */
export const UI_EVENT_TILE_KINDS: Record<string, ReadonlySet<string> | null> = Object.fromEntries(
  UI_LIFTS.map((l) => [l.ev, l.tiles]),
);

export function liftForHandler(handler: string): UiLift | undefined {
  return UI_LIFTS.find((l) => l.handler === handler);
}

/** The handler a tile writes for the ui event `ev`: `onClick` for `click`. */
export function handlerForEvent(ev: string): string | undefined {
  return UI_LIFTS.find((l) => l.ev === ev)?.handler;
}

/** The tile set a `ui.<ev>(Tile)` selector lifts to, looked up by handler name. */
function liftTilesFor(handler: string): ReadonlySet<string> | null {
  return liftForHandler(handler)?.tiles ?? null;
}

export const HANDLER_PROP_TILES: Record<string, ReadonlySet<string> | null> = {
  onClick: liftTilesFor("onClick"),
  onChange: liftTilesFor("onChange"),
  onSubmit: liftTilesFor("onSubmit"),
  onInput: liftTilesFor("onInput"),
  onKeyDown: null,
  onMouseEnter: null,
  onFocus: null,
  onBlur: null,
  onClose: SURFACES,
};

export const HANDLER_NAMES: ReadonlySet<string> = new Set<string>([
  ...UI_LIFTS.map((l) => l.handler),
  "onClose",
]);

export function handlerReducerName(value: Expr | TileExpr): string | null {
  switch (value.kind) {
    case "Ref":
      return value.name;
    case "Variant":
      return value.payload.length === 0 ? value.name : null;
    case "TileCall":
      return value.args.length === 0 && value.props.length === 0 ? value.name : null;
    default:
      return null;
  }
}
