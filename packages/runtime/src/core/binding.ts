import { pageState } from "./page-state.ts";
import { KumikiPanic } from "./panic.ts";
import {
  _setPathHelper,
  type BindSegment,
  bindLabel,
  bindPathStartsWith,
  type PathSegment,
} from "./path.ts";
import { slotPasses } from "./slot-write.ts";
import type { AppShape, BindReader } from "./types.ts";

type RefusedBind = {
  slot: string;
  path: readonly BindSegment[];
  value: unknown;
  shown: string;
  unread: BindReader["as"] | undefined;
  /** An input method still composes the word, so no message is to speak of it yet. */
  composing: boolean;
};

const refusedBinds = pageState(
  "refusedBinds",
  () => new WeakMap<object, Map<HTMLElement, RefusedBind>>(),
);

/** What a bound control shows: a box's tick, its value, or an editable's text. */
function shownValue(el: HTMLElement): string {
  const inp = el as HTMLInputElement;
  if (inp.type === "checkbox" || inp.type === "radio") return String(inp.checked);
  return "value" in el ? String(inp.value) : (el.textContent ?? "");
}

export function noteBindWrite(
  app: object,
  el: HTMLElement,
  slot: string,
  value: unknown,
  accepted: boolean,
  path: readonly BindSegment[] = [],
  unread?: BindReader["as"],
  composing = false,
): void {
  let byEl = refusedBinds.get(app);
  if (byEl) {
    for (const other of byEl.keys()) if (!other.isConnected) byEl.delete(other);
  }
  if (accepted) {
    byEl?.delete(el);
    return;
  }
  if (!byEl) {
    byEl = new Map();
    refusedBinds.set(app, byEl);
  }
  byEl.set(el, { slot, path, value, shown: shownValue(el), unread, composing });
}

/** Lets the messages speak of the value `el` was refused as it was composed, and says whether it was. */
export function settleComposed(app: object, el: HTMLElement): boolean {
  const refused = refusedBinds.get(app)?.get(el);
  if (!refused?.composing) return false;
  refused.composing = false;
  return true;
}

/** Whether `el` shows a value that its slot refused. */
export const isRefused = (app: object, el: HTMLElement): boolean =>
  refusedBinds.get(app)?.has(el) === true;

/** Where a refused value counts as shown: a view's root, or any set of controls. */
export type BindView = Pick<Node, "contains">;

export function refusedBindShown(
  app: object,
  slot: string,
  view: BindView | undefined,
  held?: unknown,
  at: readonly PathSegment[] = [],
): Pick<RefusedBind, "value" | "unread"> | undefined {
  const byEl = refusedBinds.get(app);
  if (!byEl) return undefined;
  const shown: [HTMLElement, RefusedBind][] = [];
  for (const [el, r] of byEl) {
    if (r.slot !== slot || r.composing) continue;
    if (!el.isConnected || shownValue(el) !== r.shown) {
      byEl.delete(el);
      continue;
    }
    if (view?.contains(el)) shown.push([el, r]);
  }
  shown.sort(([, a], [, b]) => a.path.length - b.path.length);
  const laid = new Set<string>();
  let value = held;
  let unread: BindReader["as"] | undefined;
  for (const [el, r] of shown) {
    const where = JSON.stringify(r.path);
    if (laid.has(where)) continue;
    const over = layAt(value, r);
    if (over === STALE) {
      byEl.delete(el);
      continue;
    }
    laid.add(where);
    value = over;
    // Text another field cannot read is that field's to say, not a sibling's.
    if (bindPathStartsWith(r.path, at)) unread ??= r.unread;
  }
  return laid.size > 0 ? { value, unread } : undefined;
}

/** A place in a slot, the whole of it where `path` is empty. */
export type WrittenPlace = { readonly slot: string; readonly path: readonly PathSegment[] };

/**
 * Forget the refused values that controls show at `places` or inside them, and add the tile of each
 * such control to `behind`: what the slot holds there may be what the tile was last drawn with.
 */
export function overwriteRefused(
  app: object,
  places: readonly WrittenPlace[],
  behind: Set<Element>,
): void {
  const byEl = refusedBinds.get(app);
  for (const [el, r] of byEl ?? []) {
    if (!places.some((at) => at.slot === r.slot && bindPathStartsWith(r.path, at.path))) continue;
    byEl?.delete(el);
    if (shownValue(el) !== r.shown) continue;
    for (const control of [el, ...radiosBeside(el)]) behind.add(tileOf(control));
  }
}

const tileOf = (control: HTMLElement): Element =>
  "kumikiTile" in control.dataset ? control : (control.closest("[data-kumiki-tile]") ?? control);

/** The other radios bound to the place `el` is, of which choosing `el` cleared one. */
function radiosBeside(el: HTMLElement): HTMLInputElement[] {
  if ((el as HTMLInputElement).type !== "radio") return [];
  const page = el.getRootNode() as ParentNode;
  return [...page.querySelectorAll<HTMLInputElement>('input[type="radio"]')].filter(
    (other) => other !== el && other.dataset.kumikiBind === el.dataset.kumikiBind,
  );
}

const STALE: unique symbol = Symbol("stale");

/**
 * `held` with `r`'s value laid at its path, or `STALE` when an index on the path
 * names no element of `held` any more: the List has shrunk since the refusal, and
 * the control reads its index again when it is patched.
 */
function layAt(held: unknown, r: RefusedBind): unknown {
  if (r.path.length === 0) return r.value;
  try {
    return _setPathHelper(held ?? {}, r.path, r.value);
  } catch (e) {
    if (e instanceof KumikiPanic) return STALE;
    throw e;
  }
}

/** A field as it shows, judged: valid, or why not (see `judgeShownField`). */
export type ShownField =
  | { valid: true }
  | { valid: false; unread: BindReader["as"] }
  | { valid: false; unread?: undefined; value: unknown };

export function judgeShownField(
  app: AppShape,
  slot: string,
  view: BindView | undefined,
  at: readonly PathSegment[] = [],
): ShownField {
  const meta = app.slots?.[slot];
  const held = app.live?.[slot] ?? meta?.value;
  const refused = refusedBindShown(app, slot, view, held, at);
  if (refused?.unread) return { valid: false, unread: refused.unread };
  const value = refused ? refused.value : held;
  return slotPasses(meta, value, at) ? { valid: true } : { valid: false, value };
}

const heldSubmits = pageState("heldSubmits", () => new WeakMap<Event, readonly string[]>());

/** Record that a form's gate held `e` back, and what the fields that did it bind. */
export function noteHeldSubmit(e: Event, fields: readonly string[]): void {
  heldSubmits.set(e, fields);
}

export function submitHeldBy(e: Event): readonly string[] | undefined {
  return heldSubmits.get(e);
}

/** The controls a refused bind is remembered against, for `app`. */
export function refusedBindControls(app: object): HTMLElement[] {
  return [...(refusedBinds.get(app)?.keys() ?? [])];
}

/**
 * Drop the refused values whose control is gone or now binds another path, as one
 * bound through an index does once the index moves, and say whether any was dropped.
 * A tile laid out before the control read the refusal before it was patched.
 */
export function forgetMovedRefusals(app: object): boolean {
  const byEl = refusedBinds.get(app);
  let moved = false;
  for (const [el, r] of byEl ?? []) {
    if (el.isConnected && el.dataset.kumikiBind === bindLabel(r.slot, r.path)) continue;
    byEl?.delete(el);
    moved = true;
  }
  return moved;
}

/** Drop the refused values remembered for controls inside `view`, which a full repaint is about to rebuild. */
export function forgetRefusedBindsWithin(app: object, view: Node): void {
  const byEl = refusedBinds.get(app);
  if (!byEl) return;
  for (const el of byEl.keys()) if (view.contains(el)) byEl.delete(el);
}
