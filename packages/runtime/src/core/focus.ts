import { inOwnChange } from "./own-change.ts";
import { type Drawn, nodesOf, sameTileIn } from "./same-tile.ts";
import { LEAVING } from "./seats.ts";

/** Where focus and the caret were inside a view before a pass that may rebuild its controls. */
export type FocusSnapshot = {
  el: HTMLElement;
  /** What the control is bound to, as its marker says it. */
  bind: string | undefined;
  id: string | undefined;
  /** The controls there were before the pass, this one included. */
  controls: ReadonlySet<Element>;
  /** The elements around the control and itself, from under the view down, and where each stood. */
  around: readonly Element[];
  path: readonly number[];
  selStart: number | null;
  selEnd: number | null;
  hasSelection: boolean;
  /** Whether the pass took the control away with a change its user had yet to leave it for. */
  tookChange: () => boolean;
};

/** The element with the focus in the document or shadow root that holds `node`. */
export function activeIn(node: Node): Element | null {
  const root = node.getRootNode();
  return "activeElement" in root ? (root as Document | ShadowRoot).activeElement : null;
}

const holdsFocusState = (el: Element): boolean =>
  el.tagName === "INPUT" ||
  el.tagName === "TEXTAREA" ||
  el.tagName === "SELECT" ||
  (el as HTMLElement).isContentEditable === true;

export function snapshotFocus(view: HTMLElement): FocusSnapshot | null {
  const active = activeIn(view);
  if (!active || !holdsFocusState(active) || !view.contains(active)) return null;
  const el = active as HTMLInputElement;
  const bind = el.dataset.kumikiBind;
  const id = el.id || undefined;
  const hasSelection = el.tagName === "INPUT" || el.tagName === "TEXTAREA";
  let tookChange = CHANGE_TO_COME.has(el);
  const note = (): void => {
    tookChange = true;
  };
  el.addEventListener("change", note, { capture: true });
  return {
    el,
    bind,
    id,
    controls: new Set(controlsIn(view)),
    around: elementsAround(el, view),
    path: domPath(el, view),
    selStart: hasSelection ? el.selectionStart : null,
    selEnd: hasSelection ? el.selectionEnd : null,
    hasSelection,
    tookChange: () => {
      el.removeEventListener("change", note, { capture: true });
      return tookChange;
    },
  };
}

const controlsIn = (view: Element): HTMLElement[] => [
  ...view.querySelectorAll<HTMLElement>("input, textarea, select, [contenteditable]"),
];

function elementsAround(el: Element, view: Element): Element[] {
  const around: Element[] = [];
  for (let at: Element | null = el; at && at !== view; at = at.parentElement) around.unshift(at);
  return around;
}

/**
 * Puts the focus and the caret back on the control that had them, where a pass moved it or drew it
 * again. A control that is gone leaves them to no other.
 */
export function restoreFocus(
  snap: FocusSnapshot,
  before: Drawn,
  now: Drawn & { readonly target: Element },
): void {
  const tookChange = snap.tookChange();
  const kept = now.target.contains(snap.el) && !snap.el.closest(`[${LEAVING}]`);
  const el = kept ? snap.el : (drawnAgain(snap, before, now) ?? namedAlike(snap, now.target));
  if (!el || !holdsFocusState(el)) {
    // One that is on its way out stands in the page still.
    snap.el.blur();
    return;
  }
  el.focus();
  if (tookChange && !CHANGE_TO_COME.has(el)) changeWhenLeft(el);
  if (!snap.hasSelection || snap.selStart === null || snap.selEnd === null) return;
  const { selectionStart, selectionEnd } = el as HTMLInputElement;
  if (selectionStart === snap.selStart && selectionEnd === snap.selEnd) return;
  try {
    (el as HTMLInputElement).setSelectionRange(snap.selStart, snap.selEnd);
  } catch {
    // Some input types reject setSelectionRange; focus has already landed.
  }
}

/** The control in the element the pass drew for the tile that held it. */
function drawnAgain(
  { el, bind, id, around, path }: FocusSnapshot,
  before: Drawn,
  now: Drawn & { readonly target: Element },
): HTMLElement | undefined {
  let found: Element | null | undefined;
  if (before.tree) {
    const nodes = nodesOf(before, new Set(around));
    const holder = nodes[nodes.length - 1];
    if (!holder) return undefined;
    const under = path.slice(around.indexOf(before.map.get(holder) as Element) + 1);
    const node = sameTileIn(now.tree, nodes);
    const tile = node && now.map.get(node);
    found = tile && elementAtPath(under, tile);
  } else if (bind === undefined && id === undefined) {
    // Served markup, which came with no tree and which the first render draws again as it is.
    found = elementAtPath(path, now.target);
  }
  return found?.tagName === el.tagName ? (found as HTMLElement) : undefined;
}

/** The one control of the same `bind`, or else of the same `id`, that the pass drew. */
function namedAlike({ bind, id, controls }: FocusSnapshot, view: Element): HTMLElement | undefined {
  const drawn = controlsIn(view).filter((el) => !controls.has(el));
  const bound = bind === undefined ? [] : drawn.filter((el) => el.dataset.kumikiBind === bind);
  if (bound.length === 1) return bound[0];
  return id === undefined ? undefined : drawn.find((el) => el.id === id);
}

/** The controls {@link changeWhenLeft} has yet to fire a `change` on. */
const CHANGE_TO_COME = new WeakSet<Element>();

/**
 * Fires on `el` the `change` its user has coming when leaving it. The browser fired it as the pass
 * moved the control or drew it again, and sees no change in it since.
 */
function changeWhenLeft(el: HTMLElement): void {
  CHANGE_TO_COME.add(el);
  const settled = new AbortController();
  const once = { capture: true, signal: settled.signal };
  const settle = (): void => {
    settled.abort();
    CHANGE_TO_COME.delete(el);
  };
  el.addEventListener("change", settle, once);
  const left = (): void => {
    if (inOwnChange()) return;
    settle();
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  el.addEventListener("blur", left, once);
}

/** The elements in `parent` but for those of tiles on their way out. */
const standingIn = (parent: Element): Element[] =>
  [...parent.children].filter((child) => !child.hasAttribute(LEAVING));

export function domPath(el: Element, root: Element): number[] {
  const path: number[] = [];
  let cur: Element | null = el;
  while (cur && cur !== root) {
    const parent: Element | null = cur.parentElement;
    if (!parent) break;
    path.unshift(standingIn(parent).indexOf(cur));
    cur = parent;
  }
  return path;
}

export function elementAtPath(path: readonly number[], root: Element): Element | null {
  let cur: Element | null = root;
  for (const idx of path) {
    if (!cur) return null;
    cur = standingIn(cur)[idx] ?? null;
  }
  return cur;
}
