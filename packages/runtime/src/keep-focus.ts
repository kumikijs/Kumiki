import {
  activeIn,
  type Drawn,
  type DrawnView,
  domPath,
  elementAtPath,
  type GiveFocusBack,
  LEAVING,
} from "./core.ts";
import { nodesOf, sameTileIn, tileNamed, tilesOf } from "./tile-lookup.ts";
import {
  followTyping,
  isTyped,
  stillTyped,
  type TypedIn,
  type Typing,
  tellChange,
  tellWhenLeft,
  untoldIn,
} from "./typed-text.ts";

/** Notes what in `view` has the focus, where its caret is and what is typed in it. */
export function keepFocus(view: HTMLElement): GiveFocusBack | undefined {
  followTyping(view);
  const focus = snapshotFocus(view);
  return focus ? (before, now) => restoreFocus(focus, before, now) : undefined;
}

/** Where focus and the caret were inside a view before a pass that may rebuild what had them. */
type FocusSnapshot = {
  el: HTMLElement;
  /** The elements around the control and itself, from under the view down, and where each stood. */
  around: readonly Element[];
  path: readonly number[];
  selStart: number | null;
  selEnd: number | null;
  hasSelection: boolean;
  value: string;
  untold: Typing | undefined;
};

/** What a user types or chooses in. */
const CONTROL = "input, textarea, select, [contenteditable]";

function snapshotFocus(view: HTMLElement): FocusSnapshot | null {
  const active = activeIn(view);
  if (!active || !view.contains(active)) return null;
  const el = active as HTMLInputElement;
  const hasSelection = isTyped(el);
  return {
    el,
    around: elementsAround(el, view),
    path: domPath(el, view),
    selStart: hasSelection ? el.selectionStart : null,
    selEnd: hasSelection ? el.selectionEnd : null,
    hasSelection,
    value: el.value,
    untold: untoldIn(el),
  };
}

function elementsAround(el: Element, view: Element): Element[] {
  const around: Element[] = [];
  for (let at: Element | null = el; at && at !== view; at = at.parentElement) around.unshift(at);
  return around;
}

/**
 * Puts the focus and the caret back on the control that had them, where a pass moved it or drew it
 * again. A control that is gone leaves them to no other.
 */
function restoreFocus(
  snap: FocusSnapshot,
  before: Drawn,
  now: DrawnView,
): (() => void) | undefined {
  const kept = now.target.contains(snap.el) && !snap.el.closest(`[${LEAVING}]`);
  const el = kept ? snap.el : drawnAgain(snap, before, now);
  if (!el) {
    // One that is on its way out stands in the page still.
    snap.el.blur();
    return undefined;
  }
  const typing = isTyped(el) ? stillTyped(snap, el, before, now) : undefined;
  if (typing && isTyped(el) && el.value !== typing.text) el.value = typing.text;
  // What a pass hides is as gone as what it takes away, until it is shown again.
  if (!isShown(el)) {
    if (activeIn(el) === el) el.blur();
    if (typing) tellWhenLeft(el as TypedIn, typing);
    return undefined;
  }
  const stayed = activeIn(el) === el;
  if (isDisabled(el)) el.blur();
  // The page stays where the user has scrolled it, also where the control is out of sight.
  else if (!stayed) el.focus({ preventScroll: true });
  if (activeIn(el) !== el) return () => putOut(el, typing);
  if (typing && !stayed) tellWhenLeft(el as TypedIn, typing);
  if (snap.hasSelection && snap.selStart !== null && snap.selEnd !== null) {
    const { value, selectionStart, selectionEnd } = el as HTMLInputElement;
    // The patch that gave it another text has found the caret's place in it.
    if (kept && value !== snap.value) return undefined;
    if (selectionStart === snap.selStart && selectionEnd === snap.selEnd) return undefined;
    try {
      (el as HTMLInputElement).setSelectionRange(snap.selStart, snap.selEnd);
    } catch {
      // Some input types reject setSelectionRange; focus has already landed.
    }
  }
  return undefined;
}

/** The element the pass drew for the one that is gone. */
function drawnAgain(snap: FocusSnapshot, before: Drawn, now: DrawnView): HTMLElement | undefined {
  if (!before.tree) return servedAgain(snap, now);
  const { el, around, path } = snap;
  const nodes = nodesOf(before, new Set(around));
  const holder = nodes.at(-1);
  if (!holder) return undefined;
  const elsBefore = new Set(tilesOf(before.tree).map((node) => before.map.get(node)));
  const found = sameTileIn(now.tree, nodes, (node) => !elsBefore.has(now.map.get(node)));
  const tile = found && now.map.get(found);
  if (!tile) return undefined;
  const under = path.slice(around.indexOf(before.map.get(holder) as Element) + 1);
  const inPlace = elementAtPath(under, tile);
  return inPlace?.tagName === el.tagName ? (inPlace as HTMLElement) : controlIn(tile, el);
}

/** The element the first render drew over the one of a served page, which came with no tree. */
function servedAgain({ el, path }: FocusSnapshot, now: DrawnView): HTMLElement | undefined {
  const bind = el.dataset.kumikiBind;
  const id = el.id || el.closest("label")?.id || undefined;
  const inPlace = elementAtPath(path, now.target) as HTMLElement | null;
  if (
    inPlace?.tagName === el.tagName &&
    inPlace.dataset.kumikiBind === bind &&
    inPlace.id === el.id
  ) {
    return inPlace;
  }
  const named = tileNamed(now.tree, id, bind);
  const tile = named && now.map.get(named);
  return tile && controlIn(tile, el);
}

/** What stands in `tile` for `el`, which stood in the tile before it. */
function controlIn(tile: HTMLElement, el: Element): HTMLElement | undefined {
  if (tile.tagName === el.tagName) return tile;
  if (!el.matches(CONTROL)) return undefined;
  return tile.matches(CONTROL) ? tile : (tile.querySelector<HTMLElement>(CONTROL) ?? undefined);
}

const isShown = (el: HTMLElement): boolean => el.checkVisibility?.() ?? true;

const isDisabled = (el: HTMLElement): boolean => el.matches(":disabled, [contenteditable='false']");

/** Tells `el` that its user is not in it any more: the pass disabled it, so no browser will. */
function putOut(el: HTMLElement, typing: Typing | undefined): void {
  if (typing) tellChange(el);
  el.dispatchEvent(new FocusEvent("blur"));
}
