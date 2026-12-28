import { LEAVING } from "./seats.ts";

/** Where focus and the caret were inside a view before a pass that may rebuild its controls. */
export type FocusSnapshot = {
  el: Element;
  bind: string | undefined;
  id: string | undefined;
  path: number[];
  selStart: number | null;
  selEnd: number | null;
  hasSelection: boolean;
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
  const hasSelection = el.tagName === "INPUT" || el.tagName === "TEXTAREA";
  return {
    el,
    bind: el.dataset.kumikiBind ?? undefined,
    id: el.id || undefined,
    path: domPath(el, view),
    selStart: hasSelection ? el.selectionStart : null,
    selEnd: hasSelection ? el.selectionEnd : null,
    hasSelection,
  };
}

/**
 * Refocus the control the snapshot names: by bind, then by id, then the focused element itself while the pass kept it in the view, and only then by its position.
 * The position is the last resort because an element that is not a tile, such as a fieldset's `<legend>`, can come and go in front of the control.
 */
export function restoreFocus(snap: FocusSnapshot, view: HTMLElement): void {
  // A marker can hold a quoted index key (`notes["a"]`), so it is compared as a
  // string rather than spliced into a selector.
  const byBind = snap.bind
    ? [...view.querySelectorAll<HTMLElement>("[data-kumiki-bind]")].filter(
        (e) => e.dataset.kumikiBind === snap.bind,
      )
    : null;
  let found: Element | null =
    byBind?.length === 1
      ? (byBind[0] ?? null)
      : snap.id
        ? view.querySelector(`#${CSS.escape(snap.id)}`)
        : null;
  const kept = view.contains(snap.el) && !snap.el.closest(`[${LEAVING}]`);
  found ??= kept ? snap.el : elementAtPath(snap.path, view);
  if (!found || !holdsFocusState(found)) return;
  const el = found as HTMLElement;
  el.focus();
  if (!snap.hasSelection || snap.selStart === null || snap.selEnd === null) return;
  try {
    (el as HTMLInputElement).setSelectionRange(snap.selStart, snap.selEnd);
  } catch {
    // Some input types reject setSelectionRange; focus has already landed.
  }
}

/** The elements in `parent` but for those of tiles on their way out, and a style served with them. */
const standingIn = (parent: Element): Element[] =>
  [...parent.children].filter((child) => !child.hasAttribute(LEAVING) && child.tagName !== "STYLE");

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

export function elementAtPath(path: number[], root: Element): Element | null {
  let cur: Element | null = root;
  for (const idx of path) {
    if (!cur) return null;
    cur = standingIn(cur)[idx] ?? null;
  }
  return cur;
}
